import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { cn } from "../lib/cn";

export type JewelTone = "blue" | "violet" | "pink" | "teal" | "amber" | "terra" | "emerald" | "red";
export type JewelTileSize = "xs" | "sm" | "md";

const TONE_CLASS: Readonly<Record<JewelTone, string>> = {
  blue: "jewel-blue",
  violet: "jewel-violet",
  pink: "jewel-pink",
  teal: "jewel-teal",
  amber: "jewel-amber",
  terra: "jewel-terra",
  emerald: "jewel-emerald",
  red: "jewel-red",
};

const SIZE: Readonly<Record<JewelTileSize, { readonly box: string; readonly radius: string; readonly icon: number }>> = {
  xs: { box: "size-5", radius: "rounded-tag", icon: 12 },
  sm: { box: "size-6", radius: "rounded-row", icon: 14 },
  md: { box: "size-7", radius: "rounded-row", icon: 16 },
};

export interface JewelTileProps extends Omit<ComponentProps<"span">, "children"> {
  /** One of the eight semantic jewel gradients. Ignored when `hue` is set. */
  tone?: JewelTone;
  /** Custom OKLCH hue in degrees (for user-created Spaces with arbitrary hues). */
  hue?: number;
  /** xs = 20px (sidebar rows), sm = 24px (compact headers/deliverables), md = 28px (cards/section headers). */
  size?: JewelTileSize;
  /** squircle for identity tiles; circle for Ref 3 command & mention menu orbs. */
  shape?: "squircle" | "circle";
  /** Crisp icon or letter rendered in white inside the jewel tile. */
  children: ReactNode;
}

/**
 * A small, jewel-like rounded gradient identity tile holding a crisp white filled icon or initial.
 * Used for Spaces, Liber operator tools, and file-type deliverable badges; dims cleanly in Lockdown.
 */
export function JewelTile({ tone = "blue", hue, size = "xs", shape = "squircle", className, style, children, ...props }: JewelTileProps) {
  const look = SIZE[size];
  const customStyle = hue === undefined ? style : ({ "--space-hue": String(hue), ...style } as CSSProperties);
  return (
    <span
      style={customStyle}
      className={cn(
        "inline-grid shrink-0 place-items-center text-white select-none",
        look.box,
        shape === "circle" ? "rounded-full" : look.radius,
        hue === undefined ? TONE_CLASS[tone] : "jewel-hued",
        className,
      )}
      {...props}
    >
      <IconScale size={look.icon}>{children}</IconScale>
    </span>
  );
}
