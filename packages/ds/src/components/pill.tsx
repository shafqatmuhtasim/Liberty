import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export type PillVariant = "glass" | "solid" | "plain" | "lock";

const VARIANT: Readonly<Record<PillVariant, string>> = {
  glass: "bg-glass text-ink shadow-glass backdrop-blur-glass",
  solid: "bg-raised text-ink shadow-raised hover-fine:[&:is(button,a)]:shadow-lifted",
  plain: "text-ink-2 hover-fine:[&:is(button,a)]:bg-wash hover-fine:[&:is(button,a)]:text-ink",
  lock: "bg-lock-chip text-ink-inverse shadow-floating",
};

export interface PillProps extends Omit<ComponentProps<"button">, "type"> {
  /** glass: translucent white over scenery. solid: a white raised pill. plain: no surface. lock: the dark chip that says you are locked in. */
  variant?: PillVariant;
  /** A 24px round cell on the left, concentric with the pill's end: Liber's avatar, an icon, a Ring, a Dot. */
  leading?: ReactNode;
  /** Content after the label, such as a Counter or an IconButton. Takes less end padding. */
  trailing?: ReactNode;
  /** span for a label, button for something that can be pressed. */
  as?: "span" | "button";
  /** Render the child (a link) with the pill's look instead. */
  asChild?: boolean;
}

/** 36px pill for the banner's top bar. When it is a button or a link it presses like one. */
export function Pill({ variant = "solid", leading, trailing, as = "span", asChild = false, className, children, ...props }: PillProps) {
  const Comp = asChild ? Slot.Root : as;
  return (
    <Comp
      {...(as === "button" && !asChild ? { type: "button" } : {})}
      className={cn(
        "inline-flex h-9 items-center gap-2.25 rounded-full text-label font-medium whitespace-nowrap",
        "transition-[scale,background-color,box-shadow,color] duration-press ease-out",
        "[&:is(button,a)]:press:scale-96",
        leading ? "ps-1.5" : "ps-3.5",
        trailing ? "pe-1" : "pe-3.5",
        VARIANT[variant],
        className,
      )}
      {...props}
    >
      {leading ? <span className="inline-grid size-6 shrink-0 place-items-center">{leading}</span> : null}
      <Slot.Slottable>{children}</Slot.Slottable>
      {trailing}
    </Comp>
  );
}
