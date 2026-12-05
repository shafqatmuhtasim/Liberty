import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type BadgeSurface = "canvas" | "surface" | "raised";

/** The ring is the colour of whatever the badge sits on, so it cuts a clean notch out of it. */
const SURFACE: Readonly<Record<BadgeSurface, string>> = {
  canvas: "ring-canvas",
  surface: "ring-surface",
  raised: "ring-raised",
};

export interface BadgeProps extends Omit<ComponentProps<"span">, "children"> {
  count: number;
  /** Counts above this show as "max+". */
  max?: number;
  /** The surface under the badge, so the ring matches it. */
  surface?: BadgeSurface;
}

export function Badge({ count, max = 99, surface = "canvas", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-grid h-4.25 min-w-4.25 place-items-center rounded-full bg-attention px-1 text-micro font-bold tabular-nums text-ink ring-2",
        SURFACE[surface],
        className,
      )}
      {...props}
    >
      {count > max ? `${max}+` : count}
    </span>
  );
}
