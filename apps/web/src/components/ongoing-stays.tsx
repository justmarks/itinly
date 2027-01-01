"use client";

import type { OngoingStay, Segment } from "@itinly/shared";
import { SEGMENT_CONFIG, fmt12h } from "@/components/mobile/mobile-segment-config";
import { cn } from "@/lib/utils";

function stayText({ segment, kind, nightIndex, totalNights }: OngoingStay): {
  verb: string;
  name: string;
  detail: string;
} {
  if (kind === "checkout") {
    return {
      verb: "Check out of",
      name: segment.venueName || segment.title,
      detail: fmt12h(segment.endTime) ?? "Check-out",
    };
  }
  const detail = `Night ${nightIndex} of ${totalNights}`;
  switch (segment.type) {
    case "car_rental":
      return { verb: "Still renting", name: segment.title, detail };
    case "cruise":
      return { verb: "Still on", name: segment.shipName || segment.title, detail };
    default:
      return { verb: "Still at", name: segment.venueName || segment.title, detail };
  }
}

/**
 * Slim rows for multi-night stays that started on an earlier day, so a day
 * in the middle (or on the last morning) of a booking shows where the user
 * is staying. Shared by the desktop itinerary and both mobile day lists.
 * Pass `onSelect` to make each row open the segment's details.
 */
export function OngoingStays({
  stays,
  onSelect,
  className,
}: {
  stays?: readonly OngoingStay[];
  onSelect?: (segment: Segment) => void;
  className?: string;
}): React.JSX.Element | null {
  if (!stays || stays.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {stays.map((stay) => {
        const { segment } = stay;
        const config = SEGMENT_CONFIG[segment.type] ?? SEGMENT_CONFIG.activity;
        const Icon = config.icon;
        const { verb, name, detail } = stayText(stay);
        const rowClass =
          "flex w-full items-center gap-2 rounded-md border border-l-4 bg-muted/30 px-3 py-1.5 text-left text-xs text-muted-foreground";
        const rowStyle = { borderLeftColor: config.rail };
        const body = (
          <>
            <span
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
              style={{ backgroundColor: config.bg, color: config.fg }}
            >
              <Icon className="h-3 w-3" />
            </span>
            <span className="min-w-0 flex-1 truncate">
              {verb} <span className="font-medium text-foreground">{name}</span>
            </span>
            <span className="shrink-0 text-[10px] uppercase tracking-wider">
              {detail}
            </span>
          </>
        );
        return onSelect ? (
          <button
            key={segment.id}
            type="button"
            onClick={() => onSelect(segment)}
            className={cn(rowClass, "min-h-11 active:bg-muted/60")}
            style={rowStyle}
          >
            {body}
          </button>
        ) : (
          <div
            key={segment.id}
            className={rowClass}
            style={rowStyle}
            title={`${verb} ${name}`}
          >
            {body}
          </div>
        );
      })}
    </div>
  );
}
