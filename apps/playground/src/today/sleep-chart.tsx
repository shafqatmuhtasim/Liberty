import { cn } from "@liberty/ds";
import type { CSSProperties } from "react";
import { NIGHTS } from "./room-data";

const SCALE = 8;
/** Hours slept below this are drawn pink: a short night. */
const SHORT = 6.5;
/** A bar is this share of the column, so the tallest night leaves room for its number. */
const FILL = 68;

/** Hours slept over seven nights. Wednesday has no data, so it stays a gap and does not pretend to be zero. */
export function SleepChart() {
  return (
    <figure aria-label="Sleep over seven nights, hours">
      <div className="grid h-(--size-bar) grid-cols-7 gap-2">
        {NIGHTS.map(([day, hours]) => (
          <div key={day} className="flex min-w-0 flex-col items-center justify-end gap-1">
            <span className="text-micro text-ink-3 tabular-nums">{hours ?? ""}</span>
            {hours === null ? (
              <span title="No data" className="h-11 w-full max-w-6.5 rounded-2xs bg-wash" />
            ) : (
              <span
                style={{ "--h": `${(hours / SCALE) * FILL}%` } as CSSProperties}
                className={cn("h-(--h) w-full max-w-6.5 rounded-2xs", hours < SHORT ? "bg-attention" : "bg-mark")}
              />
            )}
            <span className="text-micro text-ink-3">{day}</span>
          </div>
        ))}
      </div>
      <figcaption className="mt-2.5 text-caption text-ink-3">Hours slept. Wednesday has no data, so it stays a gap.</figcaption>
    </figure>
  );
}
