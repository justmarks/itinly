import request from "supertest";
import type express from "express";
import type { Trip, TripUserCalendarSync } from "@itinly/shared";
import { createApp } from "../../src/app";
import { InMemoryStorage } from "../../src/services/storage";
import {
  inferSyncProvider,
  withCalendarSyncLock,
} from "../../src/services/calendar-auto-sync";

jest.mock("../../src/services/google-calendar", () => ({
  ...jest.requireActual("../../src/services/google-calendar"),
  syncTripToCalendar: jest.fn(),
  syncSegmentToCalendar: jest.fn(),
  unsyncTripFromCalendar: jest.fn(),
}));

import {
  syncSegmentToCalendar,
  syncTripToCalendar,
  unsyncTripFromCalendar,
} from "../../src/services/google-calendar";

const mockSyncTrip = jest.mocked(syncTripToCalendar);
const mockSyncSegment = jest.mocked(syncSegmentToCalendar);
const mockUnsync = jest.mocked(unsyncTripFromCalendar);

const USER = "memory-anon";
const CALENDAR = "me@example.com";

let storage: InMemoryStorage;
let app: express.Express;
let tripId: string;
let segId: string;

async function addSegment(title: string, date = "2026-06-10"): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/trips/${tripId}/segments`)
    .send({ date, type: "activity", title, startTime: "10:00" });
  expect(res.status).toBe(201);
  return res.body.id;
}

async function plantSync(segmentEventMap: Record<string, string>) {
  await storage.saveTripUserCalendarSync({
    id: "sync-1",
    tripId,
    userId: USER,
    calendarId: CALENDAR,
    segmentEventMap,
    createdAt: "2026-05-15T00:00:00.000Z",
    updatedAt: "2026-05-15T00:00:00.000Z",
  });
}

/** The GET queues behind the background push, so it sees the result. */
async function eventMap(): Promise<Record<string, string> | undefined> {
  const res = await request(app).get(`/api/v1/trips/${tripId}/calendar/sync`);
  return res.body?.segmentEventMap;
}

/** Event ids that the connector was asked to delete. */
function deletedEventIds(): (string | undefined)[] {
  return mockUnsync.mock.calls.flatMap(([, trip]) =>
    trip.days.flatMap((d) => d.segments.map((s) => s.calendarEventId)),
  );
}

beforeEach(async () => {
  storage = new InMemoryStorage();
  app = await createApp({ mode: "memory", storage });
  const res = await request(app)
    .post("/api/v1/trips")
    .send({ title: "Trip", startDate: "2026-06-10", endDate: "2026-06-12" });
  tripId = res.body.id;
  for (const date of ["2026-06-10", "2026-06-11", "2026-06-12"]) {
    await request(app)
      .put(`/api/v1/trips/${tripId}/days/${date}`)
      .send({ city: "Paris" });
  }
  segId = await addSegment("Louvre");

  jest.resetAllMocks();
  let n = 0;
  mockSyncSegment.mockImplementation(async (_token, _trip, _day, segment) =>
    segment.calendarEventId
      ? { created: 0, updated: 1, failed: 0, eventId: segment.calendarEventId }
      : { created: 1, updated: 0, failed: 0, eventId: `new-${++n}` },
  );
  mockUnsync.mockResolvedValue({ removed: 1, failed: 0 });
});

describe("edits to a synced trip", () => {
  it("does nothing when the user hasn't synced the trip", async () => {
    const other = await addSegment("Orsay");
    await request(app).delete(`/api/v1/trips/${tripId}/segments/${other}`);
    expect(await eventMap()).toBeUndefined();
    expect(mockSyncSegment).not.toHaveBeenCalled();
    expect(mockUnsync).not.toHaveBeenCalled();
  });

  it("updates the existing event when a segment is edited", async () => {
    await plantSync({ [segId]: "ev-1" });
    await request(app)
      .put(`/api/v1/trips/${tripId}/segments/${segId}`)
      .send({ startTime: "14:00", date: "2026-06-11" });
    expect(await eventMap()).toEqual({ [segId]: "ev-1" });

    expect(mockSyncSegment).toHaveBeenCalledTimes(1);
    const [, , day, segment, calendarId] = mockSyncSegment.mock.calls[0];
    expect(day.date).toBe("2026-06-11");
    expect(segment).toMatchObject({
      startTime: "14:00",
      calendarEventId: "ev-1",
    });
    expect(calendarId).toBe(CALENDAR);
  });

  it("creates events for segments added back to back without losing ids", async () => {
    await plantSync({ [segId]: "ev-1" });
    const a = await addSegment("Orsay");
    const b = await addSegment("Eiffel Tower");
    const map = await eventMap();
    expect(Object.keys(map!).sort()).toEqual([segId, a, b].sort());
    expect(new Set(Object.values(map!)).size).toBe(3);
    // The matcher sees which events are already taken.
    const tripArg: Trip = mockSyncSegment.mock.calls[0][1];
    expect(
      tripArg.days[0].segments.find((s) => s.id === segId)?.calendarEventId,
    ).toBe("ev-1");
  });

  it("removes the event when a segment is deleted", async () => {
    const other = await addSegment("Orsay");
    await plantSync({ [segId]: "ev-1", [other]: "ev-2" });
    await request(app).delete(`/api/v1/trips/${tripId}/segments/${other}`);
    expect(await eventMap()).toEqual({ [segId]: "ev-1" });
    expect(deletedEventIds()).toEqual(["ev-2"]);
  });

  it("keeps the id after a failed delete and retries on refresh", async () => {
    await plantSync({ [segId]: "ev-1" });
    mockUnsync.mockResolvedValueOnce({ removed: 0, failed: 1 });
    await request(app).delete(`/api/v1/trips/${tripId}/segments/${segId}`);
    expect(await eventMap()).toEqual({ [segId]: "ev-1" });

    mockSyncTrip.mockResolvedValueOnce({
      created: 0,
      updated: 0,
      failed: 0,
      calendarId: CALENDAR,
      eventMap: {},
    });
    await request(app).post(`/api/v1/trips/${tripId}/calendar/sync`);
    expect(await eventMap()).toEqual({});
    expect(deletedEventIds()).toEqual(["ev-1", "ev-1"]);
  });

  it("removes events for days cut off when the trip is shortened", async () => {
    const last = await addSegment("Versailles", "2026-06-12");
    await plantSync({ [segId]: "ev-1", [last]: "ev-2" });
    await request(app)
      .put(`/api/v1/trips/${tripId}`)
      .send({ endDate: "2026-06-11" });
    expect(await eventMap()).toEqual({ [segId]: "ev-1" });
    expect(deletedEventIds()).toEqual(["ev-2"]);
  });

  it("pushes a day's events again when its city changes", async () => {
    await plantSync({ [segId]: "ev-1" });
    await request(app)
      .put(`/api/v1/trips/${tripId}/days/2026-06-10`)
      .send({ city: "Tokyo" });
    await eventMap();
    expect(mockSyncSegment).toHaveBeenCalledTimes(1);
    expect(mockSyncSegment.mock.calls[0][2].city).toBe("Tokyo");
  });

  it("still saves the edit when the calendar call throws", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await plantSync({ [segId]: "ev-1" });
    mockSyncSegment.mockRejectedValueOnce(new Error("boom"));
    const res = await request(app)
      .put(`/api/v1/trips/${tripId}/segments/${segId}`)
      .send({ startTime: "15:00" });
    expect(res.status).toBe(200);
    expect(await eventMap()).toEqual({ [segId]: "ev-1" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("boom"));
    warn.mockRestore();
  });
});

describe("full refresh", () => {
  it("keeps the event id of a segment that failed to sync", async () => {
    await plantSync({ [segId]: "ev-1" });
    mockSyncTrip.mockResolvedValueOnce({
      created: 0,
      updated: 0,
      failed: 1,
      calendarId: CALENDAR,
      eventMap: {},
    });
    await request(app).post(`/api/v1/trips/${tripId}/calendar/sync`);
    expect(await eventMap()).toEqual({ [segId]: "ev-1" });
    expect(mockUnsync).not.toHaveBeenCalled();
  });
});

describe("inferSyncProvider", () => {
  const graphId = `AAMkAGI2${"xYz0".repeat(30)}=`;
  const row = (calendarId: string, eventId?: string): TripUserCalendarSync => ({
    id: "s",
    tripId: "t",
    userId: "u",
    calendarId,
    segmentEventMap: eventId ? { seg: eventId } : {},
    createdAt: "",
    updatedAt: "",
  });

  it.each([
    ["me@example.com", undefined, "google"],
    ["abc@group.calendar.google.com", "ev", "google"],
    [graphId, undefined, "microsoft"],
    ["primary", "k3v9s0q2u1abcdefghijklmnop", "google"],
    ["primary", graphId, "microsoft"],
    ["primary", undefined, undefined],
  ])("%s / %s -> %s", (calendarId, eventId, expected) => {
    expect(inferSyncProvider(row(calendarId, eventId))).toBe(expected);
  });
});

describe("withCalendarSyncLock", () => {
  it("runs jobs for one trip and user in order, past failures", async () => {
    const order: string[] = [];
    const slow = withCalendarSyncLock("t", "u", async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push("slow");
      throw new Error("x");
    });
    const fast = withCalendarSyncLock("t", "u", async () => {
      order.push("fast");
    });
    await expect(slow).rejects.toThrow("x");
    await fast;
    expect(order).toEqual(["slow", "fast"]);
  });
});
