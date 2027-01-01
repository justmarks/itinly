/**
 * Keeps an already-synced trip's calendar events in step with edits.
 *
 * Runs on the server, after the edit is saved and without holding up
 * the response. It only touches the calendar of the user who made the
 * edit, and only when that user has synced the trip; everyone else's
 * events catch up on their next refresh.
 */

import type { Request } from "express";
import {
  generateId,
  type Segment,
  type Trip,
  type TripUserCalendarSync,
} from "@itinly/shared";
import type { ConnectorResolvers } from "../connectors/resolve";
import type { CalendarConnector } from "../connectors/calendar-connector";
import type { ConnectionProvider } from "./connections-store";
import type { StorageProvider, StorageResolver } from "./storage";
import { resolveTripTimezones } from "../utils/timezone-lookup";

/**
 * Memory-mode (test / dev) userId used when no auth middleware has
 * set `req.userId`. The whole memory store is single-user by
 * construction, so a stable constant is enough to scope per-user
 * sync rows without forcing every test to set a header.
 */
export const MEMORY_MODE_USER_ID = "memory-anon";

const queues = new Map<string, Promise<unknown>>();

/**
 * Runs calendar work for one (trip, user) pair strictly in call order.
 * Each job reads the sync row, calls the provider, then writes the row
 * back, so overlapping jobs would lose event ids (and later duplicate
 * those events). In-process only, which matches our single server.
 */
export function withCalendarSyncLock<T>(
  tripId: string,
  userId: string,
  job: () => Promise<T>,
): Promise<T> {
  const key = `${tripId}::${userId}`;
  const run = (queues.get(key) ?? Promise.resolve()).then(job, job);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return run;
}

/**
 * Which provider a sync row belongs to. The row doesn't record it, and
 * the resolver's Microsoft-first default would push a Google-synced
 * trip into Outlook for users who linked both. Google calendar ids are
 * email-shaped; Graph ids never contain "@". The shared "primary"
 * alias falls back to the event ids, where Graph's are long and
 * mixed-case and Google's are lowercase.
 */
export function inferSyncProvider(
  sync: TripUserCalendarSync,
): ConnectionProvider | undefined {
  if (sync.calendarId.includes("@")) return "google";
  if (sync.calendarId !== "primary") return "microsoft";
  const eventId = Object.values(sync.segmentEventMap)[0];
  if (!eventId) return undefined;
  return eventId.length > 60 && /[A-Z]/.test(eventId) ? "microsoft" : "google";
}

/**
 * Overlay the requester's sync state (their per-user event map +
 * calendarId) onto a fresh copy of the trip so the connectors see the
 * requester's event ids. Without a row, any ids are stripped so we
 * never try to update events that aren't on their calendar.
 */
export function applyUserSyncToTrip(
  trip: Trip,
  sync: TripUserCalendarSync | null,
): Trip {
  const clone = structuredClone(trip);
  for (const day of clone.days) {
    for (const seg of day.segments) {
      const eventId = sync?.segmentEventMap[seg.id];
      if (eventId) seg.calendarEventId = eventId;
      else delete seg.calendarEventId;
    }
  }
  if (sync) clone.calendarId = sync.calendarId;
  else delete clone.calendarId;
  return clone;
}

/**
 * Builds the next sync-state row from the prior row (or null) plus
 * the result of the sync call. `id` + `createdAt` are preserved
 * when a row already exists so the same record updates in place;
 * `updatedAt` always advances.
 */
export function buildNextSyncState(
  prior: TripUserCalendarSync | null,
  tripId: string,
  userId: string,
  calendarId: string,
  eventMap: Record<string, string>,
): TripUserCalendarSync {
  const now = new Date().toISOString();
  return {
    id: prior?.id ?? generateId(),
    tripId,
    userId,
    calendarId,
    segmentEventMap: eventMap,
    createdAt: prior?.createdAt ?? now,
    updatedAt: now,
  };
}

/**
 * Deletes the events of segments that are no longer on the trip and
 * returns the event map without them. An entry whose delete failed
 * stays in the map so the next push or refresh tries again. Events with
 * other guests are left on the calendar (the connectors enforce that).
 */
export async function removeOrphanedEvents(
  connector: CalendarConnector,
  trip: Trip,
  sync: TripUserCalendarSync,
  userEmail?: string,
): Promise<Record<string, string>> {
  const live = new Set(trip.days.flatMap((d) => d.segments.map((s) => s.id)));
  const entries = Object.entries(sync.segmentEventMap);
  const remaining = Object.fromEntries(entries.filter(([id]) => live.has(id)));
  const inUse = new Set(Object.values(remaining));
  for (const [segmentId, eventId] of entries) {
    if (live.has(segmentId) || inUse.has(eventId)) continue;
    // `unsyncTrip` only reads the event id and title, so a stub stands
    // in for the segment that no longer exists.
    const stub: Segment = {
      id: segmentId,
      type: "activity",
      title: `removed segment ${segmentId}`,
      source: "manual",
      needsReview: false,
      sortOrder: 0,
      calendarEventId: eventId,
    };
    const result = await connector.unsyncTrip(
      {
        ...trip,
        days: [
          { date: trip.startDate, dayOfWeek: "", city: "", segments: [stub] },
        ],
      },
      sync.calendarId,
      userEmail,
    );
    if (result.failed > 0) remaining[segmentId] = eventId;
  }
  return remaining;
}

export interface CalendarAutoSync {
  /**
   * Push the given segments to the editor's calendar, and delete the
   * events of any segment that has left the trip. Call it after the
   * trip is saved. Never rejects.
   */
  tripEdited(
    req: Request,
    tripStorage: StorageProvider,
    tripId: string,
    changedSegmentIds: string[],
  ): Promise<void>;
}

export function createCalendarAutoSync(deps: {
  getStorage: StorageResolver;
  resolvers: ConnectorResolvers;
}): CalendarAutoSync {
  async function push(
    req: Request,
    tripStorage: StorageProvider,
    tripId: string,
    userId: string,
    changedSegmentIds: string[],
  ): Promise<void> {
    const userStorage = deps.getStorage(req);
    const sync = await userStorage.getTripUserCalendarSync(tripId, userId);
    if (!sync) return;

    // Re-read rather than use the caller's copy: an earlier job may have
    // held the queue while newer edits were saved.
    const saved = await tripStorage.getTrip(tripId);
    if (!saved) return;

    const resolved = await deps.resolvers.resolveCalendarConnector(
      req,
      inferSyncProvider(sync),
    );
    if (!resolved) {
      console.warn(
        `[calendar-auto-sync trip:${tripId}] calendar no longer connected; edit not pushed`,
      );
      return;
    }

    const trip = applyUserSyncToTrip(saved, sync);
    const eventMap = await removeOrphanedEvents(
      resolved.connector,
      trip,
      sync,
      req.userEmail,
    );

    if (changedSegmentIds.length > 0) await resolveTripTimezones(trip);
    for (const day of trip.days) {
      for (const segment of day.segments) {
        if (!changedSegmentIds.includes(segment.id)) continue;
        const result = await resolved.connector.syncSegment(
          trip,
          day,
          segment,
          sync.calendarId,
          req.userEmail,
        );
        if (result.eventId) {
          eventMap[segment.id] = result.eventId;
          segment.calendarEventId = result.eventId;
        }
      }
    }

    const before = sync.segmentEventMap;
    const unchanged =
      Object.keys(before).length === Object.keys(eventMap).length &&
      Object.entries(eventMap).every(([id, ev]) => before[id] === ev);
    if (unchanged) return;
    await userStorage.saveTripUserCalendarSync(
      buildNextSyncState(sync, tripId, userId, sync.calendarId, eventMap),
    );
  }

  return {
    async tripEdited(req, tripStorage, tripId, changedSegmentIds) {
      const userId = req.userId ?? MEMORY_MODE_USER_ID;
      try {
        await withCalendarSyncLock(tripId, userId, () =>
          push(req, tripStorage, tripId, userId, changedSegmentIds),
        );
      } catch (err) {
        console.warn(
          `[calendar-auto-sync trip:${tripId}] push failed: ${
            err instanceof Error ? err.message : "unknown error"
          }`,
        );
      }
    },
  };
}
