import { computeOngoingStays } from "../src/utils/ongoing-stays";
import type { Segment, TripDay } from "../src/types/trip";

function seg(overrides: Partial<Segment>): Segment {
  return {
    id: "s1",
    type: "hotel",
    title: "Hotel",
    source: "manual",
    needsReview: false,
    sortOrder: 0,
    ...overrides,
  };
}

/** Feb 14–20, 2027, with segments placed on the given dates. */
function trip(byDate: Record<string, Segment[]>): { days: TripDay[] } {
  return {
    days: [14, 15, 16, 17, 18, 19, 20].map((d) => {
      const date = `2027-02-${d}`;
      return { date, dayOfWeek: "", city: "", segments: byDate[date] ?? [] };
    }),
  };
}

const summarize = (t: { days: TripDay[] }) =>
  Object.fromEntries(
    Object.entries(computeOngoingStays(t)).map(([date, stays]) => [
      date,
      stays.map((s) => `${s.segment.id}:${s.kind}:${s.nightIndex}/${s.totalNights}`),
    ]),
  );

describe("computeOngoingStays", () => {
  it("covers every later night of a hotel stay plus the check-out day", () => {
    expect(
      summarize(trip({ "2027-02-14": [seg({ endDate: "2027-02-17" })] })),
    ).toEqual({
      "2027-02-15": ["s1:night:2/3"],
      "2027-02-16": ["s1:night:3/3"],
      "2027-02-17": ["s1:checkout:4/3"],
    });
  });

  it("shows only the check-out day for a one-night stay", () => {
    expect(
      summarize(trip({ "2027-02-17": [seg({ endDate: "2027-02-18" })] })),
    ).toEqual({ "2027-02-18": ["s1:checkout:2/1"] });
  });

  it("omits the end day for car rentals and cruises", () => {
    for (const type of ["car_rental", "cruise"] as const) {
      expect(
        summarize(trip({ "2027-02-14": [seg({ type, endDate: "2027-02-16" })] })),
      ).toEqual({ "2027-02-15": ["s1:night:2/2"] });
    }
  });

  it("ignores missing or same-day end dates and single-day types", () => {
    expect(
      summarize(
        trip({
          "2027-02-14": [
            seg({}),
            seg({ endDate: "2027-02-14" }),
            seg({ type: "flight", endDate: "2027-02-16" }),
          ],
        }),
      ),
    ).toEqual({});
  });

  it("stops at the last trip day when the stay runs past it", () => {
    expect(
      summarize(trip({ "2027-02-19": [seg({ endDate: "2027-03-01" })] })),
    ).toEqual({ "2027-02-20": ["s1:night:2/10"] });
  });
});
