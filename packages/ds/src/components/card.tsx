import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type CardVariant = "raised" | "floating" | "inset" | "well";
export type CardPadding = "none" | "sm" | "md" | "lg";

/**
 * Crisp, concentric corners: a raised card is 8. An inset well is 14, which is 8 plus the 6px of padding that
 * holds a raised card inside it, so the gap looks even all the way round. Structure is a 1px hairline and a 1px
 * contact drop, never a cloud; a floating card adds one short drop (the sleep card over a picture); a recessed
 * instrument well (`well`) is cupped, with a lit lip below it. Reach for a card only when one unit of related data
 * earns lift: a list is plain rows on the canvas.
 */
const VARIANT: Readonly<Record<CardVariant, string>> = {
  raised: "rounded-xs bg-raised shadow-raised",
  floating: "rounded-xs bg-raised shadow-floating",
  inset: "rounded-md bg-sunken shadow-hairline",
  well: "rounded-md material-well",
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
