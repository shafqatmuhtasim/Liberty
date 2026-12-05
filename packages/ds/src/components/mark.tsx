import type { ComponentProps } from "react";
import { cn } from "../lib/cn";
import faceted from "../assets/brand/liberty-mark-faceted.svg";

export type MarkBrand = "liberty" | "liber";

interface Shape {
  /** The name a screen reader hears when the mark is labelled. */
  name: string;
  viewBox: string;
  /** The polygons of assets/brand/<brand>-mark-mono.svg, drawn in currentColor. */
  polygons: readonly string[];
}

const SHAPES: Readonly<Record<MarkBrand, Shape>> = {
  liberty: {
    name: "Liberty",
    viewBox: "140 104 790 790",
    polygons: [
      "196,784 196,346 314,222 346,392 212,774",
      "226,780 392,348 518,144 548,344 246,788",
      "260,796 584,354 856,156 774,434 278,808",
      "292,818 754,514 878,530 748,830 292,830",
    ],
  },
  liber: {
    name: "Liber",
    viewBox: "62 62 900 900",
    polygons: [
      "512,90 563.58,390.49 758.01,274.43 626.97,465.55 904,512 633.51,563.58 738.46,746.5 558.45,626.97 512,916 461.49,633.95 273,751 397.44,559.45 126,512 389.61,462.55 280.37,288.32 463.55,397.86",
    ],
  },
};

export type MarkTone = "inherit" | "accent" | "ink" | "muted";

const TONE: Readonly<Record<MarkTone, string>> = {
  inherit: "",
  accent: "text-accent",
  ink: "text-ink",
  muted: "text-ink-3",
};

type MarkVariant =
  | { brand: "liber"; faceted?: never }
  | {
      brand: "liberty";
      /** The faceted mark, in its own colours: the app mark at the top of the rail. Never on a black tile. */
      faceted?: boolean;
    };

export type MarkProps = Omit<ComponentProps<"svg">, "children" | "role" | "aria-label" | "aria-hidden" | "viewBox"> &
  MarkVariant & {
    /** Names the mark for screen readers. Without it the mark is decoration. */
    label?: string;
    /** The colour of the flat mark: its text's by default, or cobalt, ink or the muted ink. */
    tone?: MarkTone;
  };

/**
 * A brand mark. The default is the flat mono mark in currentColor, so it takes the colour of the
 * text it sits in: cobalt on a white circle for Liber, ink beside a wordmark for Liberty.
 * `faceted` is Liberty's lit, many-planed mark and carries its own colours.
 */
export function Mark({ brand, faceted: lit = false, label, tone = "inherit", className, ...props }: MarkProps) {
  const shape = SHAPES[brand];
  const named = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  if (brand === "liberty" && lit) {
    return <img src={faceted} alt={label ?? ""} className={cn("block size-full object-contain", className)} />;
  }
  return (
    <svg viewBox={shape.viewBox} fill="currentColor" {...named} className={cn("block size-full", TONE[tone], className)} {...props}>
      {shape.polygons.map((points) => (
        <polygon key={points} points={points} />
      ))}
    </svg>
  );
}
