import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export type PillVariant = "glass" | "solid" | "plain" | "lock";

const VARIANT: Readonly<Record<PillVariant, string>> = {
  glass: "bg-glass text-ink-2 shadow-glass backdrop-blur-glass",
  solid: "bg-raised text-ink shadow-raised",
  plain: "text-ink-2 hover-fine:[&:is(button,a)]:bg-wash hover-fine:[&:is(button,a)]:text-ink",
  lock: "bg-lock-chip text-lock-ink shadow-floating",
};

export interface PillProps extends Omit<ComponentProps<"button">, "type"> {
  /** glass: translucent white over scenery. solid: a white raised pill. plain: no surface. lock: the dark chip that says you are locked in. */
  variant?: PillVariant;
  /** A 20px round cell on the left, concentric with the pill's end: a Space orb, an icon, a Ring, a live Dot. */
  leading?: ReactNode;
  /** Content after the label, such as a Counter or an IconButton. Takes less end padding. */
  trailing?: ReactNode;
  /** span for a label, button for something that can be pressed. */
  as?: "span" | "button";
  /** Render the child (a link) with the pill's look instead. */
  asChild?: boolean;
}

/** 32px pill for the banner's top bar. When it is a button or a link it presses like one. */
export function Pill({ variant = "solid", leading, trailing, as = "span", asChild = false, className, children, ...props }: PillProps) {
  const Comp = asChild ? Slot.Root : as;
  return (
    <Comp
      {...(as === "button" && !asChild ? { type: "button" } : {})}
      className={cn(
        "inline-flex h-8 items-center gap-2 rounded-full text-label font-medium whitespace-nowrap",
        "[&:is(button,a)]:detent",
        leading ? "ps-1.5" : "ps-3.5",
        trailing ? "pe-1" : "pe-3.5",
        VARIANT[variant],
        className,
      )}
      {...props}
    >
      {leading ? <span className="inline-grid size-5 shrink-0 place-items-center">{leading}</span> : null}
      <Slot.Slottable>{children}</Slot.Slottable>
      {trailing}
    </Comp>
  );
}
