import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";

/** The four spaces Liberty starts with. */
export type SpaceName = "zitemaker" | "minecraft" | "startup" | "life";

/** A built-in space by name, or any other space as a hue in degrees (0 to 360). */
export type SpaceOrbSpec = SpaceName | number;

export type SpaceOrbSize = "xs" | "sm" | "md" | "lg" | "fill";

/** Sizes are tokens: 11, 14, 18 and 28px. fill takes the size of its parent, for a monogram. */
const SIZE: Readonly<Record<SpaceOrbSize, string>> = {
  xs: "size-(--size-orb-xs)",
  sm: "size-(--size-orb-sm)",
  md: "size-(--size-orb-md)",
  lg: "size-(--size-orb-lg)",
  fill: "size-full",
};

/** The two stops of a built-in space are tokens; any other hue is worked out from the space-hued utility. */
export function orbStyle(space: SpaceOrbSpec): CSSProperties {
  if (typeof space === "number") return { "--space-hue": space } as CSSProperties;
  return { "--orb-1": `var(--color-orb-${space}-1)`, "--orb-2": `var(--color-orb-${space}-2)` } as CSSProperties;
}

export interface SpaceOrbProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** zitemaker, minecraft, startup or life, or a hue in degrees for a space of your own. */
  space: SpaceOrbSpec;
  size?: SpaceOrbSize;
  /** The space you are in: the orb lights up with a soft halo of its own colour. */
  lit?: boolean;
  /** A space that is held back (in Lockdown, one you are not working in): the colour drains and the orb dims. */
  dim?: boolean;
  /** Names the space for screen readers. Without it the orb is decoration, as it should be beside the space's name. */
  label?: string;
}

/**
 * An organic orb for a space: a light and a deep stop of one hue, a specular highlight high left, a pool of
 * depth low right and a rim of light low left, so it reads as a small luminous sphere rather than a flat dot.
 * A built-in space uses its token colours; a number is a hue and the orb is built from that hue alone.
 */
export function SpaceOrb({ space, size = "sm", lit = false, dim = false, label, className, style, ...props }: SpaceOrbProps) {
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-lit={lit ? "" : undefined}
      data-dim={dim ? "" : undefined}
      style={{ ...orbStyle(space), ...style }}
      className={cn(
        "inline-block shrink-0 rounded-full space-orb space-hued",
        "transition-[filter] duration-swell ease-out",
        "data-dim:brightness-70 data-dim:saturate-30",
        SIZE[size],
        className,
      )}
      {...props}
    />
  );
}
