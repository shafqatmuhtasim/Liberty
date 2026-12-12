import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type BadgeSurface = "rail" | "canvas" | "surface" | "raised";
export type BadgeTone = "ink" | "danger";

/** The ring is the colour of whatever the badge sits on, so it cuts a clean notch out of it. */
const SURFACE: Readonly<Record<BadgeSurface, string>> = {
  rail: "ring-rail",
  canvas: "ring-canvas",
  surface: "ring-surface",
  raised: "ring-raised",
};

const TONE: Readonly<Record<BadgeTone, string>> = {
  ink: "bg-ink text-ink-inverse",
  danger: "bg-danger text-white",
};

export interface BadgeProps extends Omit<ComponentProps<"span">, "children"> {
  count: number;
  /** Counts above this show as "max+". */
  max?: number;
  /** The surface under the badge, so the ring matches it. */
  surface?: BadgeSurface;
  /** ink for neutral counts; danger for urgent inbox counts that ask for attention. */
  tone?: BadgeTone;
}

/** A count in a small charcoal or urgent red pill with Inter figures, ringed in the surface under it. */
export function Badge({ count, max = 99, surface = "canvas", tone = "ink", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-grid h-4.5 min-w-4.5 place-items-center rounded-full px-1 text-micro tabular-nums ring-2",
        TONE[tone],
        SURFACE[surface],
        className,
      )}
      {...props}
    >
      {count > max ? `${max}+` : count}
    </span>
  );
}
