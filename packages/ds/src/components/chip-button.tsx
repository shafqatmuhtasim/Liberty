import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type ChipButtonVariant = "soft" | "line" | "quiet";

export interface ChipButtonProps extends ComponentProps<"button"> {
  /**
   * soft is the quiet top-lit pill of a quick reply. line is a bare 1px hairline pill straight on the ground that
   * turns white under the pointer: a follow-up, a choice Liber offers. quiet is a flat grey fill with no edge: the ways to begin in an empty chat.
   */
  variant?: ChipButtonVariant;
  /** Fill the column and let the words wrap, reading from the start edge: a follow-up row. */
  block?: boolean;
}

const VARIANT: Readonly<Record<ChipButtonVariant, string>> = {
  soft: "material-soft veil",
  line: "text-ink-2 shadow-hairline hover-fine:bg-raised hover-fine:text-ink aria-pressed:bg-raised",
  quiet: "bg-sunken text-ink-2 hover-fine:bg-sunken-active hover-fine:text-ink",
};

/**
 * A 32px quick reply or a follow-up. Soft darkens a touch on hover; line whitens. Both squeeze when pressed, a
 * full-width row a touch less, and each fades its own fill in place. With aria-pressed it is the chosen one: an ink
 * ring, no tick.
 */
export function ChipButton({ variant = "soft", block = false, type = "button", className, ...props }: ChipButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "relative items-center text-control-sm",
        block
          ? "flex min-h-9 w-full justify-start rounded-sm px-3.5 py-2 text-start detent-card"
          : "inline-flex h-8 rounded-full px-3.5 whitespace-nowrap detent",
        VARIANT[variant],
        "aria-pressed:text-ink aria-pressed:shadow-selected disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
