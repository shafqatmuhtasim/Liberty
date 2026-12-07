import { IconContext } from "@phosphor-icons/react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";
import { SpaceOrb } from "./space-orb";
import type { SpaceOrbSpec } from "./space-orb";

export type MonogramSize = "xs" | "sm" | "md";

/** Sizes are tokens: 20, 26 and 38px. The two small tiles take a 6px corner, the 38px tile 12px. */
const SIZE: Readonly<Record<MonogramSize, { box: string; round: string; glyph: string; icon: number }>> = {
  xs: { box: "size-(--size-monogram-xs)", round: "rounded-2xs", glyph: "text-micro", icon: 12 },
  sm: { box: "size-(--size-monogram-sm)", round: "rounded-2xs", glyph: "text-caption", icon: 15 },
  md: { box: "size-(--size-monogram-md)", round: "rounded-sm", glyph: "text-body", icon: 20 },
};

export interface MonogramProps extends ComponentProps<"span"> {
  size?: MonogramSize;
  /** The place you are in: charcoal with a pale glyph, or a lit orb. The others are a quiet tile with an ink glyph. */
  current?: boolean;
  /** A space as a luminous orb instead of a lettered tile: a built-in space by name, or a hue in degrees. Children are ignored. */
  orb?: SpaceOrbSpec;
}

/**
 * A tile that stands for a space: the first letter of its name, an icon the owner picked, or the space's own
 * orb. Children are the glyph, a letter or a Phosphor icon, which takes the tile's size. A tile is
 * decoration, so it is hidden from screen readers: say the name in text beside it.
 */
export function Monogram({ size = "md", current = false, orb, className, children, ...props }: MonogramProps) {
  const { box, round, glyph, icon } = SIZE[size];
  if (orb !== undefined) {
    return (
      <span aria-hidden="true" className={cn("inline-grid shrink-0 place-items-center select-none", box, className)} {...props}>
        <span className="block size-full scale-90">
          <SpaceOrb space={orb} size="fill" lit={current} />
        </span>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-grid shrink-0 place-items-center font-medium select-none",
        box,
        round,
        glyph,
        current
          ? "material-charcoal"
          : "material-tile text-ink-2 after:absolute after:inset-0 after:rounded-[inherit] after:bg-wash after:opacity-0 after:transition-opacity after:duration-hover after:content-[''] group-hover/rail:after:opacity-100 group-aria-pressed/rail:after:opacity-100",
        className,
      )}
      {...props}
    >
      <IconContext.Provider value={{ size: icon, weight: "regular" }}>{children}</IconContext.Provider>
    </span>
  );
}
