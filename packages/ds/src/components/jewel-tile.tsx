import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { cn } from "../lib/cn";
import { GlassGlyph } from "./glass-glyph";
import type { GlassGlyphName } from "./glass-glyph";

export type JewelTone = "blue" | "violet" | "pink" | "teal" | "amber" | "terra" | "emerald" | "red";
export type JewelTileSize = "xs" | "sm" | "md";

/** Each tone is one mesh: a base and three glows of neighbouring hues (see the mesh-* utilities). */
const TONE_CLASS: Readonly<Record<JewelTone, string>> = {
  blue: "mesh-sky",
  violet: "mesh-iris",
  pink: "mesh-rose",
  teal: "mesh-teal",
  amber: "mesh-sun",
  terra: "mesh-coral",
  emerald: "mesh-mint",
  red: "mesh-red",
};

/** The mesh each pictograph sits on, unless a tone is given. */
const GLYPH_TONE: Readonly<Record<GlassGlyphName, JewelTone>> = {
  activity: "terra",
  library: "blue",
  responsibilities: "emerald",
  automations: "amber",
  skills: "violet",
  life: "pink",
  minecraft: "emerald",
  startup: "terra",
  zitemaker: "blue",
};

const SIZE: Readonly<Record<JewelTileSize, { readonly box: string; readonly radius: string; readonly icon: number }>> = {
  xs: { box: "size-5", radius: "rounded-tag", icon: 12 },
  sm: { box: "size-6", radius: "rounded-row", icon: 14 },
  md: { box: "size-7", radius: "rounded-row", icon: 16 },
};

export interface JewelTileProps extends Omit<ComponentProps<"span">, "children"> {
  /** The mesh: one of eight colour families. Ignored when `hue` is set; with a `glyph` it defaults to that pictograph's own. */
  tone?: JewelTone;
  /** Custom OKLCH hue in degrees (for user-created Spaces with arbitrary hues): the mesh is built from it. */
  hue?: number;
  /** xs = 20px (sidebar rows), sm = 24px (compact headers), md = 28px. */
  size?: JewelTileSize;
  /** squircle for identity tiles; circle for command and mention menu orbs. */
  shape?: "squircle" | "circle";
  /** A translucent glass pictograph that fills the tile: Liber's five tools and the four built-in spaces. */
  glyph?: GlassGlyphName;
  /** Any other icon or letter, set in near-white. Ignored when `glyph` is given. */
  children?: ReactNode;
}

/**
 * A small mesh identity tile: three or four soft glows of neighbouring hues over a base, a light inner edge and no dark
 * border, holding a translucent glass pictograph (`glyph`) or a near-white icon or letter (`children`). One list per
 * screen wears them (the sidebar's Spaces, Liber's tools), never rows, headers or cards. Deep and muted in Lockdown.
 */
export function JewelTile({ tone, hue, size = "xs", shape = "squircle", glyph, className, style, children, ...props }: JewelTileProps) {
  const look = SIZE[size];
  const customStyle = hue === undefined ? style : ({ "--space-hue": String(hue), ...style } as CSSProperties);
  const mesh = hue === undefined ? TONE_CLASS[tone ?? (glyph ? GLYPH_TONE[glyph] : "blue")] : "mesh-hued";
  return (
    <span
      style={customStyle}
      className={cn("inline-grid shrink-0 place-items-center text-white select-none", look.box, shape === "circle" ? "rounded-full" : look.radius, mesh, className)}
      {...props}
    >
      {glyph ? <GlassGlyph name={glyph} /> : <IconScale size={look.icon}>{children}</IconScale>}
    </span>
  );
}
