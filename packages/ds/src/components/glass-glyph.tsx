import { useId } from "react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

/** The five tools of Liber's workspace and the four spaces Liberty starts with. */
export type GlassGlyphName =
  | "activity"
  | "library"
  | "responsibilities"
  | "automations"
  | "skills"
  | "life"
  | "minecraft"
  | "startup"
  | "zitemaker";

export const GLASS_GLYPH_NAMES: readonly GlassGlyphName[] = [
  "activity",
  "library",
  "responsibilities",
  "automations",
  "skills",
  "life",
  "minecraft",
  "startup",
  "zitemaker",
];

/**
 * The pictographs, drawn on a 20 grid as overlapping shapes at different opacities, never one flat silhouette. They are
 * painted with a white gradient (full at the top left, about 62% at the bottom right) so the mesh shows through them.
 */
const SHAPES: Readonly<Record<GlassGlyphName, ReactNode>> = {
  activity: (
    <>
      <rect x="4.6" y="9.4" width="3.2" height="6" rx="1.6" opacity=".7" />
      <rect x="8.4" y="4.6" width="3.2" height="10.8" rx="1.6" />
      <rect x="12.2" y="7.4" width="3.2" height="8" rx="1.6" opacity=".82" />
    </>
  ),
  library: (
    <>
      <rect x="7.2" y="4.2" width="8" height="9.4" rx="2.2" opacity=".55" />
      <rect x="4.8" y="6.4" width="8" height="9.4" rx="2.2" opacity=".92" />
    </>
  ),
  responsibilities: (
    <>
      <circle cx="10" cy="10" r="5.9" opacity=".42" />
      <circle cx="10" cy="10" r="2.9" />
    </>
  ),
  automations: (
    <>
      <circle cx="7.4" cy="10" r="3.7" opacity=".9" />
      <circle cx="12.6" cy="10" r="3.7" opacity=".6" />
    </>
  ),
  skills: (
    <>
      <path d="M9 4.2c.5 3.3 1.6 4.4 4.9 4.9-3.3.5-4.4 1.6-4.9 4.9-.5-3.3-1.6-4.4-4.9-4.9C7.4 8.6 8.5 7.5 9 4.2Z" />
      <path d="M14 11.7c.25 1.5.75 2 2.25 2.25-1.5.25-2 .75-2.25 2.25-.25-1.5-.75-2-2.25-2.25 1.5-.25 2-.75 2.25-2.25Z" opacity=".75" />
    </>
  ),
  life: <path d="M10 15.4c-3.6-2.3-5.6-4.3-5.6-6.7a2.9 2.9 0 0 1 5.6-1.05 2.9 2.9 0 0 1 5.6 1.05c0 2.4-2 4.4-5.6 6.7Z" />,
  minecraft: (
    <>
      <path d="M10 4.2 15 7 10 9.8 5 7Z" />
      <path d="M4.7 7.9 9.6 10.6v5.2L4.7 13Z" opacity=".8" />
      <path d="M15.3 7.9 10.4 10.6v5.2L15.3 13Z" opacity=".55" />
    </>
  ),
  startup: (
    <>
      <path d="M15.8 4.2 4 8.8l4.9 2.3Z" />
      <path d="M15.8 4.2 11.2 16 8.9 11.1Z" opacity=".6" />
    </>
  ),
  zitemaker: (
    <>
      <rect x="4.4" y="5.2" width="11.2" height="9.6" rx="2.4" opacity=".5" />
      <rect x="4.4" y="5.2" width="11.2" height="3.4" rx="1.7" />
      <rect x="6.2" y="10" width="4" height="3" rx="1" opacity=".95" />
    </>
  ),
};

export interface GlassGlyphProps extends Omit<ComponentProps<"svg">, "children" | "viewBox" | "fill"> {
  name: GlassGlyphName;
}

/**
 * A translucent glass pictograph for a mesh tile: a white gradient fill fading to about 62%, overlapping shapes at
 * different opacities and a tiny drop shadow, so the mesh behind glows through it. It fills the tile; the tile
 * (JewelTile or SpaceMark) is what sizes it. Decoration beside a name, so hidden from screen readers.
 */
export function GlassGlyph({ name, className, ...props }: GlassGlyphProps) {
  const id = `glass-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" data-glyph={name} className={cn("size-full text-white glass-glyph", className)} {...props}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.6" y2="1">
          <stop stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.62" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`}>{SHAPES[name]}</g>
    </svg>
  );
}
