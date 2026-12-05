import { IconContext } from "@phosphor-icons/react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type MonogramSize = "xs" | "sm" | "md";

/** Sizes are tokens: 20, 26 and 38px. The two small tiles take a 6px corner, the 38px tile 13px and a glow when current. */
const SIZE: Readonly<Record<MonogramSize, { box: string; glyph: string; icon: number; current: string }>> = {
  xs: { box: "size-(--size-mono-xs) rounded-2xs", glyph: "text-micro", icon: 12, current: "" },
  sm: { box: "size-(--size-mono-sm) rounded-2xs", glyph: "text-caption", icon: 15, current: "" },
  md: { box: "size-(--size-mono-md) rounded-md", glyph: "text-body", icon: 20, current: "shadow-primary" },
};

export interface MonogramProps extends ComponentProps<"span"> {
  size?: MonogramSize;
  /** The place you are in: solid cobalt with a white glyph. The others are a pale tint with a cobalt glyph. */
  current?: boolean;
}

/**
 * A tile that stands for a space: the first letter of its name, or an icon the owner picked.
 * Children are the glyph, a letter or a Phosphor icon, which takes the tile's size. A tile is
 * decoration, so it is hidden from screen readers: say the name in text beside it.
 */
export function Monogram({ size = "md", current = false, className, children, ...props }: MonogramProps) {
  const { box, glyph, icon, current: lift } = SIZE[size];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center font-bold select-none",
        "transition-[background-color,color] duration-hover ease-out",
        box,
        glyph,
        current
          ? cn("bg-accent text-ink-inverse", lift)
          : "bg-accent-soft text-accent group-hover/rail:bg-accent-soft-hover group-aria-pressed/rail:bg-accent-soft-hover",
        className,
      )}
      {...props}
    >
      <IconContext.Provider value={{ size: icon, weight: "regular" }}>{children}</IconContext.Provider>
    </span>
  );
}
