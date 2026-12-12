import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";
import { Card } from "./card";

export type StatBarsDetailTone = "neutral" | "positive" | "danger";

export interface StatBarItem {
  readonly key: string;
  readonly label: string;
  /** Observed percentage (0 to 100), or null when missing / unobserved. */
  readonly value: number | null;
  readonly active?: boolean;
}

export interface StatBarsProps extends Omit<ComponentProps<"div">, "children"> {
  /** Metric title shown above the headline figure. */
  label: string;
  /** Headline figure rendered in 24px tabular Inter. */
  value: string;
  /** Inline unit or delta shown beside the headline figure. */
  detail?: string;
  detailTone?: StatBarsDetailTone;
  bars: readonly StatBarItem[];
  /** Play the one-shot 420ms scaleY entrance on mount when true. */
  animate?: boolean;
  /** Spoken accessible description of the chart for screen readers. */
  summary: string;
}

const DETAIL_TONE: Readonly<Record<StatBarsDetailTone, string>> = {
  neutral: "text-ink-3",
  positive: "text-positive-text",
  danger: "text-danger-text",
};

/** Normalizes a bar item into height percentage (20..100) and visual state. */
export function normalizeStatBar(bar: StatBarItem): { readonly heightPct: number; readonly state: "on" | "off" | "empty" } {
  if (bar.value === null || !Number.isFinite(bar.value)) {
    return { heightPct: 20, state: "empty" };
  }
  const clamped = Math.max(0, Math.min(100, bar.value));
  if (clamped <= 0) {
    return { heightPct: 20, state: "off" };
  }
  const heightPct = Math.max(20, Math.round(clamped));
  return { heightPct, state: bar.active === false ? "off" : "on" };
}

/**
 * Compact stat card with a quiet label, 24px tabular headline figure, optional semantic delta, and
 * proportional vertical bar row distinguishing missing (`null`) or off days from observed values.
 */
export function StatBars({
  label,
  value,
  detail,
  detailTone = "neutral",
  bars,
  animate = false,
  summary,
  className,
  ...props
}: StatBarsProps) {
  return (
    <Card variant="raised" padding="none" className={className} {...props}>
      <div className="px-4.5 pt-4 pb-4.5">
        <p className="text-body-sm text-ink-3">{label}</p>
        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-heading text-ink tabular-nums">
          <span>{value}</span>
          {detail ? <span className={cn("text-body-sm tracking-normal", DETAIL_TONE[detailTone])}>{detail}</span> : null}
        </p>
        <div role="img" aria-label={summary} className="mt-4.5 flex h-13 items-end justify-between gap-1">
          {bars.map((bar, index) => {
            const { heightPct, state } = normalizeStatBar(bar);
            const style = { "--i": index, "--bar-h": `${String(heightPct)}%` } as CSSProperties;
            return (
              <span
                key={bar.key}
                title={bar.label}
                aria-hidden="true"
                data-state={state}
                style={style}
                className={cn(
                  "max-w-5 flex-1 rounded-tag stat-bar-fill",
                  animate && "bar-grow",
                  state === "on" ? "bg-accent" : state === "empty" ? "bg-bar-empty opacity-65" : "bg-bar-empty",
                )}
              />
            );
          })}
        </div>
      </div>
    </Card>
  );
}
