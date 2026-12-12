import { IconScale } from "../icons/glyph";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn";

export type EntityLinkVariant = "editor" | "link" | "unavailable";

export interface EntityLinkProps extends Omit<HTMLAttributes<HTMLElement>, "children" | "onClick"> {
  /** Leading Space tile, file icon, or Hugeicon rendered optically aligned at 17px. */
  icon?: ReactNode;
  /** Visible entity name. */
  label: string;
  /** link: interactive button that sharpens underline on hover; editor: inline chip inside editor; unavailable: muted non-interactive text. */
  variant?: EntityLinkVariant;
  /** Runs when an interactive `"link"` entity is clicked. */
  onActivate?: () => void;
}

/**
 * Inline entity reference aligned optically with 15px body text: a crisp leading tile or icon paired with a
 * subtly underlined label that sharpens on fine-pointer hover when interactive.
 */
export function EntityLink({ icon, label, variant = "link", onActivate, className, ...props }: EntityLinkProps) {
  const unavailable = variant === "unavailable";
  const shared = cn(
    "inline-flex h-6 max-w-full items-center gap-1.5 px-0.5 align-bottom text-body leading-6 whitespace-nowrap",
    unavailable ? "text-ink-3" : "text-ink",
    className,
  );
  const content = (
    <>
      {icon ? (
        <IconScale size={17}>
          <span aria-hidden="true" className={cn("inline-flex shrink-0 items-center justify-center", unavailable ? "text-ink-3" : "text-accent")}>
            {icon}
          </span>
        </IconScale>
      ) : null}
      <span className={cn("truncate", unavailable ? "leading-tight text-ink-3" : "entity-link-label")}>{label}</span>
    </>
  );

  if (variant === "link") {
    return (
      <button
        type="button"
        onClick={onActivate}
        className={cn(
          shared,
          "relative rounded-2xs text-start detent-card pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2 pointer-coarse:after:content-['']",
        )}
        {...props}
      >
        {content}
      </button>
    );
  }

  return (
    <span className={shared} {...props}>
      {content}
    </span>
  );
}
