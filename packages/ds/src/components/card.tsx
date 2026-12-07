import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type CardVariant = "raised" | "floating" | "inset" | "well";
export type CardPadding = "none" | "sm" | "md" | "lg";

/**
 * Concentric corners: a raised card is 16. An inset well is 22, which is 16 plus the 6px of padding that
 * holds a raised card inside it, so the gap looks even all the way round. Structure is a 1px hairline first
 * and a whisper of lift second; a floating card lifts higher (the sleep card over a picture); a recessed instrument well (`well`) is cupped, with a lit lip below it.
 */
const VARIANT: Readonly<Record<CardVariant, string>> = {
  raised: "rounded-lg bg-raised shadow-raised",
  floating: "rounded-lg bg-raised shadow-floating",
  inset: "rounded-2xl bg-sunken shadow-hairline",
  well: "rounded-2xl material-well",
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
  /** Clip what is inside to the corners: a row with its own ground, or a footer that runs edge to edge. */
  clip?: boolean;
}

export function Card({ variant = "raised", padding = "md", asChild = false, clip = false, className, ...props }: CardProps) {
  const Comp = asChild ? Slot.Root : "div";
  return <Comp className={cn("min-w-0", VARIANT[variant], PADDING[padding], clip && "overflow-hidden", className)} {...props} />;
}
