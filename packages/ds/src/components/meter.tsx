import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn";

export type MeterSize = "sm" | "md";

const SIZE: Readonly<Record<MeterSize, string>> = {
  sm: "h-4",
  md: "h-5",
};

export interface MeterLabels {
  /** Under the first cell, such as "09:41". */
  start?: ReactNode;
  /** Under the needle, such as "Now 10:15". Needs `now`. */
  now?: ReactNode;
  /** Under the last cell, such as "12:30". */
  end?: ReactNode;
}

export interface MeterProps extends Omit<ComponentProps<"div">, "children" | "role" | "aria-label" | "aria-valuemin" | "aria-valuemax" | "aria-valuenow"> {
  /** Names the meter for screen readers, for example "Last night's sleep". */
  label: string;
  /** How much is lit, 0 to 100. A cell lit in part shows how far into it the value is. */
  value: number;
  /** How many cells. 24 for a night's sleep at 20 minutes a cell, 56 for a session tape at 3 minutes a cell. */
  segments?: number;
  /** Where the needle stands, 0 to 100. Without it there is no needle. */
  now?: number;
  size?: MeterSize;
  /** What the value means in words, for screen readers: "5 hours 50 minutes of 8". */
  valueText?: string;
  /** Times or amounts under the cells. */
  labels?: MeterLabels;
}

/**
 * A recessed well holding a row of cells, each lit cell terracotta with a fine dot screen printed over it (in
 * Lockdown, lit ember). Used for sleep, deep focus and the Lockdown session tape. When the value changes the cells
 * fade up one after the next, a few milliseconds apart, so a fill reads as a sweep with weight; nothing is
 * resized. The optional needle marks where you are now. Data is never animated beyond that: the figure is shown,
 * and a screen reader gets it as a meter.
 */
export function Meter({ label, value, segments = 24, now, size = "md", valueText, labels, className, style, ...props }: MeterProps) {
  const clamped = Math.min(100, Math.max(0, value));
  const exact = (clamped / 100) * segments;
  const whole = Math.floor(exact);
  const part = exact - whole;
  const marker = now === undefined ? null : Math.min(100, Math.max(0, now)) / 100;
  return (
    <div className={cn("min-w-0", className)} style={style} {...props}>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        {...(valueText ? { "aria-valuetext": valueText } : {})}
        className="relative rounded-md material-well p-(--size-well-pad)"
      >
        <div className={cn("flex gap-0.5", SIZE[size])}>
          {Array.from({ length: segments }, (_, i) => {
            const cell = { "--i": i, ...(i === whole && part > 0.02 ? { "--p": `${Math.round(part * 100)}%` } : {}) } as CSSProperties;
            return (
              <i
                key={i}
                aria-hidden="true"
                style={cell}
                className="meter-cell"
                {...(i < whole ? { "data-on": "" } : i === whole && part > 0.02 ? { "data-part": "" } : {})}
              />
            );
          })}
        </div>
        {marker === null ? null : (
          <span
            aria-hidden="true"
            style={{ "--now": marker } as CSSProperties}
            className="meter-needle pointer-events-none absolute -top-1.5 -bottom-1.5 w-0.5 rounded-full start-[calc(var(--size-well-pad)+(100%-2*var(--size-well-pad))*var(--now)-1px)]"
          />
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(180deg,var(--color-well-sheen),transparent_40%)]"
        />
      </div>
      {labels ? (
        <div
          style={marker === null ? undefined : ({ "--now": marker } as CSSProperties)}
          className="relative mt-2 h-4.5 text-caption text-ink-3 tabular-nums"
        >
          <span className="absolute start-0">{labels.start}</span>
          {labels.now !== undefined && marker !== null ? (
            <span className="absolute -translate-x-1/2 font-medium text-ink start-[max(var(--meter-now-min),calc(var(--size-well-pad)+(100%-2*var(--size-well-pad))*var(--now)))]">
              {labels.now}
            </span>
          ) : null}
          <span className="absolute end-0">{labels.end}</span>
        </div>
      ) : null}
    </div>
  );
}
