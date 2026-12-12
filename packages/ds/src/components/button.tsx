import { IconScale } from "../icons/glyph";
import { Slot } from "radix-ui";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { cn } from "../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "light" | "quiet" | "plain" | "raised" | "text";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "xl";

/**
 * primary is the one blue action that says "do this next": a flat accent pill (a pale one in Lockdown).
 * secondary is a quiet hairline pill. ghost has no surface. danger is
 * only for the last confirm of something that cannot be taken back. light and quiet are the pale pill and the quiet
 * text for Lockdown's dark ground. plain is ink-coloured text that greys on hover, for a menu trigger that is a name.
 * raised is a white pill for a photograph or any ground that is not the page. text is quiet grey words with no surface that
 * darken when reached for, for the end of a heading or a row.
 */
const VARIANT: Readonly<Record<ButtonVariant, string>> = {
  primary: "material-charcoal veil detent",
  secondary: "material-soft veil detent",
  ghost: "text-ink-2 hover-fine:bg-wash hover-fine:text-ink detent",
  danger: "relative bg-danger text-white shadow-danger veil detent [--veil:var(--color-primary-veil)]",
  light: "relative bg-lock-button text-lock-floor shadow-primary veil detent [--veil:var(--color-wash)]",
  plain: "text-ink hover-fine:bg-rail-hover detent",
  raised: "bg-raised text-ink hover-fine:bg-rail-hover detent",
  text: "text-ink-3 hover-fine:text-ink detent",
  quiet: "text-lock-ink-3 hover-fine:bg-lock-wash hover-fine:text-lock-ink detent",
};

/**
 * Crisp 6px rounded-rectangle controls (`rounded-control`) with 32px (`h-8`) default sm/md height.
 * The icon side (`withIcon`) takes 2px less padding: a glyph has air inside its box, so the edge looks even.
 */
const SIZE: Readonly<Record<ButtonSize, { box: string; plain: string; withIcon: string }>> = {
  xs: { box: "h-7 rounded-control text-control-sm", plain: "px-2.5", withIcon: "ps-2 pe-2.5" },
  sm: { box: "h-8 rounded-control text-control-sm", plain: "px-2.5", withIcon: "ps-2 pe-2.5" },
  md: { box: "h-8 rounded-control text-control", plain: "px-3", withIcon: "ps-2.5 pe-3" },
  lg: { box: "h-10 rounded-control text-subhead", plain: "px-4", withIcon: "ps-3.5 pe-4" },
  xl: { box: "h-12 rounded-card text-lead", plain: "px-5.5", withIcon: "ps-4.5 pe-5.5" },
};

const ICON_PX: Readonly<Record<ButtonSize, number>> = { xs: 14, sm: 15, md: 16, lg: 17, xl: 20 };

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** A drawn icon (stroke 1.75 sits beside Medium text). Currentcolor, sized by `size`. */
  icon?: ReactNode;
  /** Keeps the width, hides the label behind three blinking dots and ignores clicks. Not for `asChild`. */
  loading?: boolean;
  /** Turns the press squeeze and the hover fade off, for a button that sits inside something already moving. */
  static?: boolean;
  /** Render the child (a link, a router link) with the button's look instead of a button. */
  asChild?: boolean;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  loading = false,
  static: isStatic = false,
  asChild = false,
  type = "button",
  disabled = false,
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  const dimensions = SIZE[size];
  const iconCell = icon ? (
    <IconScale size={ICON_PX[size]}>
      <span className="inline-flex shrink-0" aria-hidden="true">
        {icon}
      </span>
    </IconScale>
  ) : null;
  const guard = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <Comp
      {...(asChild ? {} : { type, disabled })}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={guard}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center gap-1.75 whitespace-nowrap select-none",
        "disabled:opacity-50",
        dimensions.box,
        icon ? dimensions.withIcon : dimensions.plain,
        isStatic ? VARIANT[variant].replace(/\b(detent|veil)\b/g, "").trim() : VARIANT[variant],
        className,
      )}
      {...props}
    >
      {asChild ? iconCell : null}
      {asChild ? <Slot.Slottable>{children}</Slot.Slottable> : null}
      {asChild ? null : (
        <span className={cn("relative inline-flex items-center justify-center gap-[inherit]", loading && "opacity-0")}>
          {iconCell}
          {children}
        </span>
      )}
      {loading && !asChild ? (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1" aria-hidden="true">
          <span className="size-1 animate-dot-1 rounded-full bg-current" />
          <span className="size-1 animate-dot-2 rounded-full bg-current" />
          <span className="size-1 animate-dot-3 rounded-full bg-current" />
        </span>
      ) : null}
    </Comp>
  );
}
