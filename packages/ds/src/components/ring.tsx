import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";

export type RingSize = "sm" | "md" | "lg";
export type RingVariant = "conic" | "arc";

const SIZE: Readonly<Record<RingSize, string>> = {
  sm: "size-4",
  md: "size-5.5",
  lg: "size-8",
};

const ARC_SIZE: Readonly<Record<RingSize, string>> = {
  sm: "size-4",
  md: "size-5",
  lg: "size-8",
};

const ARC_CIRCUMFERENCE = 2 * Math.PI * 8;

export interface RingProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** 0 to 100. Changes animate. */
  value: number;
  size?: RingSize;
  /** conic: hollow conic ring in ink (default). arc: compact SVG accent arc on a neutral track (20px at md). */
  variant?: RingVariant;
  /** Names the progress for screen readers. Without it the ring is decoration. */
  label?: string;
}

/** A conic progress ring (or compact SVG accent arc ring) so it sits cleanly on any surface. */
export function Ring({ value, size = "md", variant = "conic", label, className, style, ...props }: RingProps) {
  const clamped = Math.min(100, Math.max(0, value));
  const a11y = label
    ? { role: "progressbar" as const, "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": clamped }
    : { "aria-hidden": true as const };

  if (variant === "arc") {
    return (
      <span {...a11y} style={style} className={cn("inline-grid shrink-0 place-items-center", ARC_SIZE[size], className)} {...props}>
        <svg viewBox="0 0 20 20" aria-hidden="true" className="size-full -rotate-90">
          <circle cx="10" cy="10" r="8" fill="none" strokeWidth={3} className="stroke-sunken-active" />
          {clamped > 0 ? (
            <circle
              cx="10"
              cy="10"
              r="8"
              fill="none"
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray={ARC_CIRCUMFERENCE}
              strokeDashoffset={ARC_CIRCUMFERENCE * (1 - clamped / 100)}
              className="stroke-accent transition-[stroke-dashoffset] duration-ring ease-out"
            />
          ) : null}
        </svg>
      </span>
    );
  }

  return (
    <span
      {...a11y}
      style={{ ...style, "--ring-value": clamped } as CSSProperties}
      className={cn("inline-block shrink-0 rounded-full text-ink progress-ring", SIZE[size], className)}
      {...props}
    />
  );
}
