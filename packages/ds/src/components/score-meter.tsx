import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type ScoreBand = "high" | "mid" | "low" | "empty";

export interface ScoreMeterProps extends Omit<ComponentProps<"span">, "children"> {
  /** Numeric score 0–100, or null when unmeasured. */
  value: number | null;
  /** Number of meter blocks (default 6). */
  segments?: number;
  /** Screen-reader name for the meter. */
  label?: string;
  /** Text displayed when value is null (default "—"). */
  emptyLabel?: string;
}

const BAND_FILL: Readonly<Record<ScoreBand, string>> = {
  high: "bg-score-high",
  mid: "bg-score-mid",
  low: "bg-score-low",
  empty: "bg-score-empty",
};

/** Normalizes a score value (0..100 or null) into clamped integer score, lit count, and semantic color band. */
export function normalizeScoreMeter(
  value: number | null,
  segments = 6,
): { readonly score: number | null; readonly lit: number; readonly band: ScoreBand } {
  const count = Math.max(1, Math.trunc(segments));
  if (value === null || !Number.isFinite(value)) {
    return { score: null, lit: 0, band: "empty" };
  }
  const score = Math.round(Math.max(0, Math.min(100, value)));
  const lit = Math.round((score / 100) * count);
  const band: ScoreBand = score >= 80 ? "high" : score >= 60 ? "mid" : "low";
  return { score, lit, band };
}

/**
 * Compact numeric + segmented score indicator using WCAG-verified green (>=80), blue (>=60),
 * amber (<60), and neutral unmeasured states.
 */
export function ScoreMeter({ value, segments = 6, label, emptyLabel = "—", className, ...props }: ScoreMeterProps) {
  const count = Math.max(1, Math.trunc(segments));
  const { score, lit, band } = normalizeScoreMeter(value, count);
  const aria = label
    ? {
        role: "meter" as const,
        "aria-label": label,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        ...(score === null ? {} : { "aria-valuenow": score }),
        "aria-valuetext": score === null ? emptyLabel : `${String(score)} out of 100`,
      }
    : undefined;

  return (
    <span {...aria} className={cn("inline-flex items-center gap-2.5 tabular-nums", className)} {...props}>
      <span className={cn("min-w-5 text-body-sm", score === null ? "text-ink-3" : "text-ink")}>{score === null ? emptyLabel : score}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-0.75">
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className={cn("size-2.75 rounded-score", index < lit ? BAND_FILL[band] : BAND_FILL.empty)} />
        ))}
      </span>
    </span>
  );
}
