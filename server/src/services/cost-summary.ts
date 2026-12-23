import { convertToUsd, type CostSummaryItem, type Trip } from "@itinly/shared";

export interface TripCostSummary {
  items: Array<CostSummaryItem & { city?: string; amountUsd?: number }>;
  totalsByCurrency: Record<string, number>;
  totalUsd?: number;
}

/** Per-segment costs plus totals. Shared by the REST API and the MCP connector. */
export function summarizeCosts(trip: Trip): TripCostSummary {
    const items: TripCostSummary["items"] = [];

    for (const day of trip.days) {
      for (const seg of day.segments) {
        // A cost with amount 0 exists only to carry a free-form Details note
        // (a segment can have details without a price). Those aren't real
        // costs — skip them so the Costs tab doesn't list "$0.00" lines.
        if (seg.cost && seg.cost.amount > 0) {
          const amountUsd = convertToUsd(seg.cost.amount, seg.cost.currency);
          // Prefer the segment's own city; fall back to the trip day's city
          // so the cost table can render "City: Activity" entries.
          const city = seg.city?.trim() || day.city?.trim() || undefined;
          items.push({
            category: seg.type,
            description: seg.title,
            city,
            amount: seg.cost.amount,
            currency: seg.cost.currency,
            amountUsd,
            details: seg.cost.details,
            segmentId: seg.id,
          });
        }
      }
    }

    const totalsByCurrency: Record<string, number> = {};
    let totalUsd = 0;
    let anyUsd = false;
    for (const item of items) {
      totalsByCurrency[item.currency] =
        (totalsByCurrency[item.currency] ?? 0) + item.amount;
      if (item.amountUsd !== undefined) {
        totalUsd += item.amountUsd;
        anyUsd = true;
      }
    }

    return {
      items,
      totalsByCurrency,
      ...(anyUsd ? { totalUsd } : {}),
    };
}
