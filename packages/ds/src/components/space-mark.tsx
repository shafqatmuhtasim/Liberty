import type { ComponentProps, CSSProperties } from "react";
import { ICONS } from "../icons/glyphs";
import type { SpaceIconName } from "../icons/glyphs";
import { cn } from "../lib/cn";
import { GlassGlyph } from "./glass-glyph";
import type { GlassGlyphName } from "./glass-glyph";
import type { SpaceName, SpaceOrbSpec } from "./space-orb";

export type SpaceMarkSize = "xs" | "sm" | "md";

/** Tiles are the monogram tokens, 20, 26 and 38px. The glyph is about half the tile: a letter in Inter, or a drawn icon. */
const SIZE: Readonly<Record<SpaceMarkSize, { box: string; round: string; letter: string; icon: number }>> = {
  xs: { box: "size-(--size-monogram-xs)", round: "rounded-tag", letter: "text-badge", icon: 12 },
  sm: { box: "size-(--size-monogram-sm)", round: "rounded-row", letter: "text-control-sm", icon: 15 },
  md: { box: "size-(--size-monogram-md)", round: "rounded-sm", letter: "text-lead", icon: 20 },
};

/** The hue of each built-in space, so a custom tile next to it agrees with the scheme. */
const BUILT_IN_MESH: Readonly<Record<SpaceName, string>> = {
  zitemaker: "mesh-sky",
  minecraft: "mesh-mint",
  startup: "mesh-coral",
  life: "mesh-rose",
};

const BUILT_IN: readonly SpaceName[] = ["zitemaker", "minecraft", "startup", "life"];

const isBuiltIn = (hue: SpaceOrbSpec): hue is SpaceName => typeof hue === "string" && BUILT_IN.includes(hue);

/** The first character of a name, upper-cased, so "zitemaker" and "Zitemaker" both read Z. */
export function spaceInitial(name: string): string {
  const [first] = Array.from(name.trim());
  return first === undefined ? "" : first.toLocaleUpperCase();
}

export interface SpaceMarkProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** The Space's name. Its first letter is the mark unless the owner picked an icon. */
  name: string;
  /** An icon the owner picked instead of the letter or the built-in pictograph. */
  icon?: SpaceIconName;
  /** Colours the tile as a mesh: a built-in space by name (with its own pictograph), or a hue in degrees. Without it the tile is neutral. */
  hue?: SpaceOrbSpec;
  size?: SpaceMarkSize;
  /** The Space you are in. The tile itself does not change (the row around it carries the selection); this only marks it for tests and styling. */
  current?: boolean;
  /** Names the Space for screen readers. Without it the mark is decoration, as it should be beside the name. */
  label?: string;
}

/**
 * A Space's identity as a mesh tile: a built-in space wears its glass pictograph, any other a mesh built from its hue
 * with its first letter, or the icon its owner picked, in near-white. With no hue it is a quiet neutral tile.
 */
export function SpaceMark({ name, icon, hue, size = "md", current = false, label, className, style, ...props }: SpaceMarkProps) {
  const look = SIZE[size];
  const Glyph = icon === undefined ? undefined : ICONS[icon];
  const pictograph = hue !== undefined && icon === undefined && isBuiltIn(hue) ? (hue satisfies GlassGlyphName) : undefined;
  const hueDegrees = typeof hue === "number" ? hue : undefined;
  const mesh = hue === undefined ? undefined : isBuiltIn(hue) ? BUILT_IN_MESH[hue] : "mesh-hued";
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-current={current ? "" : undefined}
      style={hueDegrees === undefined ? style : ({ "--space-hue": hueDegrees, ...style } as CSSProperties)}
      className={cn(
        "relative inline-grid shrink-0 place-items-center leading-none select-none",
        look.box,
        look.round,
        mesh ? `${mesh} text-white` : "material-tile text-ink-2",
        className,
      )}
      {...props}
    >
      {pictograph ? (
        <GlassGlyph name={pictograph} />
      ) : Glyph ? (
        <Glyph size={look.icon} className="relative glass-glyph" />
      ) : (
        <span className={cn("relative glass-glyph", look.letter)}>{spaceInitial(name)}</span>
      )}
    </span>
  );
}
