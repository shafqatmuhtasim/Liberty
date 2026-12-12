import type { ComponentProps, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { cn } from "../lib/cn";

export type Tone = "neutral" | "blue" | "violet" | "pink" | "teal" | "amber" | "terra" | "emerald" | "red";
export type ToneTagSize = "xs" | "sm";

const TONE: Readonly<Record<Tone, string>> = {
  neutral: "bg-sunken text-ink-2",
  blue: "bg-tone-blue-bg text-tone-blue-fg",
  violet: "bg-tone-violet-bg text-tone-violet-fg",
  pink: "bg-tone-pink-bg text-tone-pink-fg",
  teal: "bg-tone-teal-bg text-tone-teal-fg",
  amber: "bg-tone-amber-bg text-tone-amber-fg",
  terra: "bg-tone-terra-bg text-tone-terra-fg",
  emerald: "bg-tone-emerald-bg text-tone-emerald-fg",
  red: "bg-tone-red-bg text-tone-red-fg",
};

const SIZE: Readonly<Record<ToneTagSize, { readonly box: string; readonly icon: number }>> = {
  xs: { box: "h-5 gap-1 px-1.5 text-micro", icon: 11 },
  sm: { box: "h-6 gap-1.5 px-2 text-badge", icon: 13 },
};

export interface ToneTagProps extends ComponentProps<"span"> {
  /** Semantic pastel tone. Neutral is soft sunken grey; hues map to meaning across the app. */
  tone?: Tone;
  size?: ToneTagSize;
  /** Optional leading icon sized automatically to fit the tag. */
  icon?: ReactNode;
  /** Shows a quiet status dot in the tag's own foreground ink. */
  dot?: boolean;
}

/**
 * A crisp 5px semantic pastel tag (24px default height) for categories, statuses, skills, connectors, and inline tokens.
 * Re-binds automatically to muted dark hues in Lockdown while keeping WCAG AA and APCA contrast.
 */
export function ToneTag({ tone = "neutral", size = "sm", icon, dot = false, className, children, ...props }: ToneTagProps) {
  const look = SIZE[size];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-tag whitespace-nowrap tabular-nums",
        TONE[tone],
        look.box,
        className,
      )}
      {...props}
    >
      {dot ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" /> : null}
      {icon ? (
        <IconScale size={look.icon}>
          <span aria-hidden="true" className="inline-flex shrink-0">
            {icon}
          </span>
        </IconScale>
      ) : null}
      <span>{children}</span>
    </span>
  );
}
