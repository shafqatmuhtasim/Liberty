import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";

export type RingSize = "sm" | "md" | "lg";

const SIZE: Readonly<Record<RingSize, string>> = {
  sm: "size-4",
  md: "size-5.5",
  lg: "size-8",
};

export interface RingProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** 0 to 100. Changes animate. */
  value: number;
  size?: RingSize;
  /** Names the progress for screen readers. Without it the ring is decoration. */
  label?: string;
}

/** A conic progress ring with a see-through hole, so it sits on any surface. */
export function Ring({ value, size = "md", label, className, style, ...props }: RingProps) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <span
      {...(label
        ? { role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": clamped }
        : { "aria-hidden": true })}
      style={{ ...style, "--ring-value": clamped } as CSSProperties}
      className={cn("inline-block shrink-0 rounded-full text-ink progress-ring", SIZE[size], className)}
      {...props}
    />
  );
}
