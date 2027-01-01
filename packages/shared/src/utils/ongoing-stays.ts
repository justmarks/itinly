import type { Segment, SegmentType, TripDay } from "../types/trip";

/** Segment types whose start day..`endDate` range spans multiple days. */
const MULTI_NIGHT_TYPES: ReadonlySet<SegmentType> = new Set<SegmentType>([
  "hotel",
  "car_rental",
  "cruise",
]);

export interface OngoingStay {
  segment: Segment;
  /** `night`: still booked tonight. `checkout`: a hotel's check-out day. */
  kind: "night" | "checkout";
  /** 1-based; the start day (which shows the full card) is 1. */
  nightIndex: number;
  totalNights: number;
}

/**
 * Multi-night segments (hotel / car rental / cruise) are stored only on
 * their start day. This returns a `{ [date]: stays }` lookup for the later
 * trip days they cover, so each day can show where the traveller is staying.
 *
 * The start day is left out because it already renders the full card. Hotels
 * also get a `checkout` entry on their `endDate`.
 */
export function computeOngoingStays(trip: {
  days: readonly TripDay[];
}): Record<string, OngoingStay[]> {
  const toMs = (date: string) => new Date(date + "T00:00:00Z").getTime();
  const out: Record<string, OngoingStay[]> = {};

  for (const startDay of trip.days) {
    for (const segment of startDay.segments) {
      const { endDate } = segment;
      if (!MULTI_NIGHT_TYPES.has(segment.type) || !endDate) continue;
      const nightsSince = (date: string) =>
        Math.round((toMs(date) - toMs(startDay.date)) / 86_400_000);

      for (const { date } of trip.days) {
        if (date <= startDay.date || date > endDate) continue;
        if (date === endDate && segment.type !== "hotel") continue;
        (out[date] ||= []).push({
          segment,
          kind: date === endDate ? "checkout" : "night",
          nightIndex: nightsSince(date) + 1,
          totalNights: nightsSince(endDate),
        });
      }
    }
  }
  return out;
}
