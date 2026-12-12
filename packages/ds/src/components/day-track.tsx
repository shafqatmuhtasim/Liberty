import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";
import { Card } from "./card";

export type DayTrackTone = "blue" | "terra" | "violet" | "pink";

export interface DayTrackEvent {
  readonly id: string;
  readonly title: string;
  readonly timeLabel: string;
  readonly startPct: number;
  readonly widthPct: number;
  readonly lane: number;
  readonly tone: DayTrackTone;
}

export interface DayTrackProps extends Omit<ComponentProps<"div">, "children"> {
  /** Free time summary shown in the header, such as "7h 45m free". */
  freeLabel: string;
  /** Trailing day label, such as "Saturday". */
  dayLabel: string;
  events: readonly DayTrackEvent[];
  laneCount?: number;
  /** Current time position across the track (0 to 100), or null when hidden. */
  nowPct?: number | null;
  hours?: readonly string[];
  onEvent?: (id: string) => void;
  emptyText?: string;
}

const DEFAULT_HOURS = ["08:00", "11:00", "14:00", "17:00", "20:00"] as const;

const TONE: Readonly<Record<DayTrackTone, string>> = {
  blue: "bg-tone-blue-bg text-tone-blue-fg",
  terra: "bg-tone-terra-bg text-tone-terra-fg",
  violet: "bg-tone-violet-bg text-tone-violet-fg",
  pink: "bg-tone-pink-bg text-tone-pink-fg",
};

/** Clamps horizontal percentages and lane index to valid track bounds. */
export function normalizeDayTrackEvent(event: DayTrackEvent): DayTrackEvent {
  const start = Number.isFinite(event.startPct) ? Math.max(0, Math.min(98, event.startPct)) : 0;
  const rawWidth = Number.isFinite(event.widthPct) ? event.widthPct : 0;
  const width = Math.max(2, Math.min(100 - start, rawWidth));
  const lane = Number.isFinite(event.lane) ? Math.max(0, Math.trunc(event.lane)) : 0;
  return { ...event, startPct: start, widthPct: width, lane };
}

/** Computes the total lane count needed so overlapping events never collide. */
export function resolveDayTrackLanes(events: readonly DayTrackEvent[], laneCount?: number): number {
  let needed = laneCount && Number.isFinite(laneCount) ? Math.max(1, Math.trunc(laneCount)) : 1;
  for (const event of events) {
    const lane = Number.isFinite(event.lane) ? Math.max(0, Math.trunc(event.lane)) : 0;
    needed = Math.max(needed, lane + 1);
  }
  return needed;
}

function splitFreeLabel(freeLabel: string): { readonly lead: string; readonly suffix: string | null } {
  if (freeLabel.endsWith(" free")) {
    return { lead: freeLabel.slice(0, -5), suffix: "free" };
  }
  return { lead: freeLabel, suffix: null };
}

/**
 * Horizontal 08:00–20:00 schedule track card with 12 hourly hairlines, overlap-safe multi-lane event
 * pills using accessible semantic pastel tones, a live `now` indicator, and tabular hour marks.
 */
export function DayTrack({
  freeLabel,
  dayLabel,
  events,
  laneCount,
  nowPct = null,
  hours = DEFAULT_HOURS,
  onEvent,
  emptyText = "Nothing scheduled",
  className,
  ...props
}: DayTrackProps) {
  const lanes = resolveDayTrackLanes(events, laneCount);
  const free = splitFreeLabel(freeLabel);
  const showNow = typeof nowPct === "number" && Number.isFinite(nowPct) && nowPct >= 0 && nowPct <= 100;

  return (
    <Card variant="raised" padding="none" className={className} {...props}>
      <div className="px-4.5 pt-4 pb-3.5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-ink-3">
          <span className="text-heading text-ink tabular-nums">{free.lead}</span>
          {free.suffix ? <span className="text-body-sm">{free.suffix}</span> : null}
          <span className="ms-auto text-body-sm">{dayLabel}</span>
        </div>

        <div
          role="group"
          aria-label={`${dayLabel} schedule`}
          style={{ "--lanes": lanes } as CSSProperties}
          className="relative mt-4 overflow-hidden rounded-control day-track-grid day-track-lanes"
        >
          {events.length === 0 ? (
            <p className="grid h-full place-items-center px-3 text-caption text-ink-3">{emptyText}</p>
          ) : (
            events.map((raw) => {
              const event = normalizeDayTrackEvent(raw);
              const placement = {
                "--lane": event.lane,
                "--start": event.startPct,
                "--width": event.widthPct,
              } as CSSProperties;
              const classes = cn(
                "day-track-event absolute flex flex-col justify-center overflow-hidden rounded-row px-2 py-1 text-start shadow-hairline",
                TONE[event.tone],
                onEvent && "detent hover-fine:brightness-95",
              );
              const accessibleName = `${event.title}, ${event.timeLabel}`;
              const body = (
                <>
                  <span className="block truncate text-control-sm leading-tight">{event.title}</span>
                  <span className="block truncate text-caption leading-tight tabular-nums">{event.timeLabel}</span>
                </>
              );
              if (onEvent) {
                return (
                  <button
                    key={event.id}
                    type="button"
                    aria-label={accessibleName}
                    title={accessibleName}
                    style={placement}
                    onClick={() => {
                      onEvent(event.id);
                    }}
                    className={classes}
                  >
                    {body}
                  </button>
                );
              }
              return (
                <div key={event.id} aria-label={accessibleName} title={accessibleName} style={placement} className={classes}>
                  {body}
                </div>
              );
            })
          )}

          {showNow ? (
            <span
              aria-hidden="true"
              style={{ "--now": nowPct } as CSSProperties}
              className="day-track-now pointer-events-none absolute inset-y-0 w-0.5 rounded-full bg-accent"
            />
          ) : null}
        </div>

        <div aria-hidden="true" className="mt-1.5 flex justify-between text-caption text-ink-3 tabular-nums">
          {hours.map((hour) => (
            <span key={hour}>{hour}</span>
          ))}
        </div>
      </div>
    </Card>
  );
}
