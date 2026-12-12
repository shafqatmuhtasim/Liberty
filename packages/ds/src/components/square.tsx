import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type SquareTone = "done" | "skipped" | "slipped" | "none";

const TONE: Readonly<Record<SquareTone, string>> = {
  done: "bg-accent",
  skipped: "bg-track",
  slipped: "bg-attention/30",
  none: "bg-sunken-active",
};

const BASE = "size-4 shrink-0 rounded-tag transition-[background-color] duration-hover ease-out";

export interface SquareProps extends Omit<ComponentProps<"button">, "children" | "type"> {
  /** What the day holds: done is the accent, skipped a darker grey, slipped a warm tint, none a quiet grey. */
  tone: SquareTone;
  /** Pass it to make the square a button; without it the square is only a mark. A button needs `aria-label`. */
  onClick?: ComponentProps<"button">["onClick"];
  /** today has an accent outline while it is not done: the one you can press now. past is only the mark. */
  variant?: "past" | "today";
}

/**
 * One day as a 16px square, for a week of days in a row. A mark by default; with `onClick` it is a button whose press
 * area is wider than the square, with `aria-pressed` for done.
 */
export function Square({ tone, onClick, variant = "past", className, ...props }: SquareProps) {
  if (!onClick) return <span aria-hidden="true" className={cn(BASE, TONE[tone], className)} />;
  const ground = variant === "today" && tone !== "done" ? cn("inset-ring-1 inset-ring-accent", tone === "none" ? "bg-raised" : TONE[tone]) : TONE[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(BASE, "relative detent-small after:absolute after:-inset-1.5 after:content-['']", ground, className)}
      {...props}
    />
  );
}
