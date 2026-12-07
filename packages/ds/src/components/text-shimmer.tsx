import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export type TextShimmerSpeed = "calm" | "steady";

const SPEED: Readonly<Record<TextShimmerSpeed, string>> = {
  calm: "animate-shimmer-calm",
  steady: "animate-shimmer-steady",
};

export interface TextShimmerProps extends Omit<ComponentProps<"span">, "children"> {
  /** While true a light crosses the words. False is the same words, still, in the colour around them. */
  active?: boolean;
  /** How fast the light crosses: calm (2.6s) beside a line you are reading, steady (1.7s) for a short wait. */
  speed?: TextShimmerSpeed;
  children: ReactNode;
}

/**
 * Words that say something is happening, with a quiet light crossing them: ink-3 to ink and back, so it is the
 * same calm in daylight and in Lockdown. It is for a short line of text, never a paragraph. The words say the
 * state by themselves: with reduced motion they simply hold still.
 */
export function TextShimmer({ active = true, speed = "calm", className, children, ...props }: TextShimmerProps) {
  return (
    <span data-active={active ? "" : undefined} className={cn(active && ["text-shimmer", SPEED[speed]], className)} {...props}>
      {children}
    </span>
  );
}
