import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type BadgeSurface = "rail" | "canvas" | "surface" | "raised";
export type BadgeTone = "ink" | "danger" | "alert";
export type BadgeShape = "pill" | "square";

/** The ring is the colour of whatever the badge sits on, so it cuts a clean notch out of it. */
const SURFACE: Readonly<Record<BadgeSurface, string>> = {
  rail: "ring-rail",
  canvas: "ring-canvas",
  surface: "ring-surface",
  raised: "ring-raised",
};

const TONE: Readonly<Record<BadgeTone, string>> = {
  ink: "bg-primary-mid text-primary-fg",
  danger: "bg-danger text-white",
  alert: "bg-alert text-white",
};

export interface BadgeProps extends Omit<ComponentProps<"span">, "children"> {
  count: number;
  /** Counts above this show as "max+". */
  max?: number;
  /** The surface under the badge, so the ring matches it. */
  surface?: BadgeSurface;
  /** ink for neutral counts, such as unread (the blue accent, pale in Lockdown); danger for urgent inbox counts that ask for attention. */
  tone?: BadgeTone;
  /** pill is round and ringed in the surface under it; square (5px corners, no ring) sits inline beside a label. */
  shape?: BadgeShape;
}

/** A count in a small blue or urgent red pill with Inter figures, ringed in the surface under it. */
export function Badge({ count, max = 99, surface = "canvas", tone = "ink", shape = "pill", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-grid h-4.5 min-w-4.5 place-items-center px-1 text-badge tabular-nums",
        shape === "square" ? "rounded-tag" : cn("rounded-full ring-2", SURFACE[surface]),
        TONE[tone],
        className,
      )}
      {...props}
    >
      {count > max ? `${max}+` : count}
    </span>
  );
}
