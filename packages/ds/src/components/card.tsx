import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type CardVariant = "raised" | "inset";
export type CardPadding = "none" | "sm" | "md" | "lg";

/**
 * Concentric corners: a raised card is 20. An inset well is 26, which is 20 plus the 6px of
 * padding that holds a raised card inside it, so the gap looks even all the way round.
 */
const VARIANT: Readonly<Record<CardVariant, string>> = {
  raised: "rounded-xl bg-raised shadow-raised",
  inset: "rounded-2xl bg-sunken",
};

const PADDING: Readonly<Record<CardPadding, string>> = {
  none: "p-0",
  sm: "p-1.5",
  md: "p-4",
  lg: "p-6",
};

export interface CardProps extends ComponentProps<"div"> {
  variant?: CardVariant;
  /** sm (6px) is the gap of a well that holds raised cards. */
  padding?: CardPadding;
  asChild?: boolean;
}

export function Card({ variant = "raised", padding = "md", asChild = false, className, ...props }: CardProps) {
  const Comp = asChild ? Slot.Root : "div";
  return <Comp className={cn("min-w-0", VARIANT[variant], PADDING[padding], className)} {...props} />;
}
