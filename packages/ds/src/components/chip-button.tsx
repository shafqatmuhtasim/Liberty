import type { ComponentProps, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { cn } from "../lib/cn";

export type ChipButtonVariant = "soft" | "line" | "quiet" | "follow-up";

export interface ChipButtonProps extends ComponentProps<"button"> {
  /**
   * soft is the quiet top-lit pill of a quick reply. line is a bare 1px hairline pill straight on the ground that
   * turns white under the pointer: a follow-up, a choice Liber offers. quiet is a flat grey fill with no edge: the ways to begin in an empty chat.
   * follow-up is a bare hairline pill on the canvas paired with a leading reply arrow icon.
   */
  variant?: ChipButtonVariant;
  /** Optional leading icon (intended for conversational follow-up suggestions via ReplyArrowIcon). */
  icon?: ReactNode;
  /** Fill the column and let the words wrap, reading from the start edge: a follow-up row. */
  block?: boolean;
}

const VARIANT: Readonly<Record<ChipButtonVariant, string>> = {
  soft: "material-soft veil",
  line: "text-ink-2 shadow-hairline hover-fine:bg-raised hover-fine:text-ink aria-pressed:bg-raised",
  quiet: "bg-sunken text-ink-2 hover-fine:bg-sunken-active hover-fine:text-ink",
  "follow-up": "bg-raised text-ink-2 shadow-control hover-fine:bg-rail hover-fine:text-ink aria-pressed:bg-raised",
};

/**
 * A 32px quick reply or a follow-up. Soft darkens a touch on hover; line whitens; follow-up pairs a reply arrow on a
 * quiet hairline pill. Both squeeze when pressed, a full-width row a touch less, and each fades its own fill in place.
 * With aria-pressed it is the chosen one: an ink ring, no tick.
 */
export function ChipButton({ variant = "soft", icon, block = false, type = "button", className, children, ...props }: ChipButtonProps) {
  const followUp = variant === "follow-up";
  return (
    <button
      type={type}
      className={cn(
        "relative items-center text-control-sm",
        block
          ? "flex min-h-9 w-full justify-start gap-2 rounded-sm px-3.5 py-2 text-start detent-card"
          : followUp
            ? "inline-flex min-h-8.5 gap-2.25 rounded-full py-1.25 ps-2.75 pe-3.5 text-start detent"
            : "inline-flex h-8 gap-1.5 rounded-full px-3.5 whitespace-nowrap detent",
        VARIANT[variant],
        "aria-pressed:text-ink aria-pressed:shadow-selected disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {icon ? (
        <IconScale size={16}>
          <span aria-hidden="true" className="inline-flex shrink-0 text-ink-3">
            {icon}
          </span>
        </IconScale>
      ) : null}
      {children}
    </button>
  );
}
