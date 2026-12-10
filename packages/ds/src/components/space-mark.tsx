import type { ComponentProps, CSSProperties } from "react";
import { ICONS } from "../icons/glyphs";
import type { SpaceIconName } from "../icons/glyphs";
import { cn } from "../lib/cn";
import type { SpaceName, SpaceOrbSpec } from "./space-orb";

export type SpaceMarkSize = "xs" | "sm" | "md";

/** Tiles are the monogram tokens, 20, 26 and 38px. The glyph is about half the tile: a letter in Inter, or a drawn icon. */
const SIZE: Readonly<Record<SpaceMarkSize, { box: string; round: string; letter: string; icon: number }>> = {
  xs: { box: "size-(--size-monogram-xs)", round: "rounded-2xs", letter: "text-micro", icon: 12 },
  sm: { box: "size-(--size-monogram-sm)", round: "rounded-2xs", letter: "text-label", icon: 15 },
  md: { box: "size-(--size-monogram-md)", round: "rounded-sm", letter: "text-lead", icon: 20 },
};

/** The hue of each built-in space, the hue of its orb tokens, so its tile and its orb agree. */
const SPACE_HUE: Readonly<Record<SpaceName, number>> = { zitemaker: 251, minecraft: 132, startup: 54, life: 324 };

function hueOf(hue: SpaceOrbSpec): number {
  return typeof hue === "number" ? hue : SPACE_HUE[hue];
}

/** The first character of a name, upper-cased, so "zitemaker" and "Zitemaker" both read Z. */
export function spaceInitial(name: string): string {
  const [first] = Array.from(name.trim());
  return first === undefined ? "" : first.toLocaleUpperCase();
}

export interface SpaceMarkProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** The Space's name. Its first letter is the mark unless the owner picked an icon. */
  name: string;
  /** An icon the owner picked instead of the letter. */
  icon?: SpaceIconName;
  /** Tints the tile in the Space's colour: a built-in space by name, or a hue in degrees. Without it the tile is neutral. */
  hue?: SpaceOrbSpec;
  size?: SpaceMarkSize;
  /** The Space you are in: the bevelled charcoal tile with a pale glyph. */
  current?: boolean;
  /** Names the Space for screen readers. Without it the mark is decoration, as it should be beside the name. */
  label?: string;
}

/**
 * A Space's identity: the first letter of its name, or an icon its owner picked, set in a soft squircle tile.
 * The tile takes a pale tint of the Space's hue with ink of the same hue; the Space you are in is charcoal.
 */
export function SpaceMark({ name, icon, hue, size = "md", current = false, label, className, style, ...props }: SpaceMarkProps) {
  const look = SIZE[size];
  const tinted = !current && hue !== undefined;
  const Glyph = icon === undefined ? undefined : ICONS[icon];
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-current={current ? "" : undefined}
      style={hue === undefined ? style : ({ "--space-hue": hueOf(hue), ...style } as CSSProperties)}
      className={cn(
        "relative inline-grid shrink-0 place-items-center leading-none font-strong select-none",
        look.box,
        look.round,
        current ? "material-charcoal" : tinted ? "space-hued space-tile" : "material-tile text-ink-2",
        className,
      )}
      {...props}
    >
      {Glyph ? <Glyph size={look.icon} className="relative" /> : <span className={cn("relative", look.letter)}>{spaceInitial(name)}</span>}
    </span>
  );
}
