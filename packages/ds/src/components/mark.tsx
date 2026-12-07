import { Fragment } from "react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type MarkBrand = "liberty" | "liber";

/**
 * Logo B1, the tight woven bloom. One petal drawn once, turned about the centre of a 64 unit square:
 * six of them 60 degrees apart are Liberty, three of them 120 degrees apart are Liber. Liber's petal sits a
 * little further out so three of them still read as one bloom at 12px. The geometry is inline on purpose,
 * so the mark has no file to load and never flashes in.
 */
const PETAL = {
  liberty: "M27.6 23.0 C24.8 14.8 29.8 6.4 39.2 6.8 C44.2 13.8 41.2 22.8 33.4 25.0 C30.6 25.8 28.4 25.0 27.6 23.0 Z",
  liber: "M27.4 26.2 C23.6 17.4 29.6 8.2 40.2 9.4 C45.4 16.8 41.4 26.2 33.2 27.8 C30.2 28.4 28.4 27.8 27.4 26.2 Z",
} as const;

const TURNS: Readonly<Record<MarkBrand, readonly number[]>> = {
  liberty: [0, 60, 120, 180, 240, 300],
  liber: [0, 120, 240],
};

export type MarkTone = "inherit" | "accent" | "ink" | "muted";

const TONE: Readonly<Record<MarkTone, string>> = {
  inherit: "",
  accent: "text-accent",
  ink: "text-ink",
  muted: "text-ink-3",
};

/** Each of Liber's petals, a third of a cycle after the one before. */
const BLOOM = ["animate-petal-1", "animate-petal-2", "animate-petal-3"] as const;

interface MarkLook {
  /** Names the mark for screen readers. Without it the mark is decoration. */
  label?: string;
  /** The colour of the mark: its text's by default, or the accent, ink or the muted ink. */
  tone?: MarkTone;
}

type StillMarkProps = Omit<ComponentProps<"svg">, "children" | "role" | "aria-label" | "aria-hidden" | "viewBox"> &
  MarkLook & {
    /** liberty: six petals, the app and the wordmark's mark. liber: three petals, the companion. */
    brand: MarkBrand;
    motion?: "still";
  };

type BloomMarkProps = Omit<ComponentProps<"span">, "children" | "role" | "aria-label" | "aria-hidden"> &
  MarkLook & {
    brand: "liber";
    /** bloom: Liber is working. Its three petals swell and brighten in turn. */
    motion: "bloom";
  };

export type MarkProps = StillMarkProps | BloomMarkProps;

function naming(label: string | undefined) {
  return label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
}

function petal(brand: MarkBrand, turn: number) {
  return <path d={PETAL[brand]} transform={`rotate(${turn} 32 32)`} />;
}

/**
 * A brand mark, drawn in currentColor so it takes the colour of the text it sits in. In bloom each petal is a
 * layer of its own, so its swell and its light are a scale and an opacity the compositor can run, about the
 * middle of the mark. With reduced motion the three rest, whole and still.
 */
export function Mark(props: MarkProps) {
  if (props.motion === "bloom") {
    const { brand, label, tone = "inherit", motion, className, ...rest } = props;
    return (
      <span data-motion-mark={motion} {...naming(label)} className={cn("relative block aspect-square w-full", TONE[tone], className)} {...rest}>
        {TURNS[brand].map((turn, index) => (
          <svg key={turn} viewBox="0 0 64 64" fill="currentColor" aria-hidden="true" className={cn("absolute inset-0 size-full", BLOOM[index])}>
            {petal(brand, turn)}
          </svg>
        ))}
      </span>
    );
  }
  const { brand, label, tone = "inherit", motion: _still, className, ...rest } = props;
  return (
    <svg viewBox="0 0 64 64" fill="currentColor" {...naming(label)} className={cn("block size-full", TONE[tone], className)} {...rest}>
      {label ? <title>{label}</title> : null}
      {TURNS[brand].map((turn) => (
        <Fragment key={turn}>{petal(brand, turn)}</Fragment>
      ))}
    </svg>
  );
}
