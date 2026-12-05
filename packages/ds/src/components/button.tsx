import { IconContext } from "@phosphor-icons/react";
import { Slot } from "radix-ui";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { cn } from "../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "light" | "quiet";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "xl";

const VARIANT: Readonly<Record<ButtonVariant, string>> = {
  primary: "bg-accent text-ink-inverse shadow-primary hover-fine:bg-accent-hover",
  secondary: "bg-accent-soft text-accent hover-fine:bg-accent-soft-hover",
  ghost: "text-ink-2 hover-fine:bg-wash hover-fine:text-ink",
  danger: "bg-danger text-ink-inverse hover-fine:bg-danger-hover",
  light: "bg-lock-button text-lock-floor hover-fine:bg-lock-button-hover",
  quiet: "text-lock-ink-3 hover-fine:bg-lock-wash hover-fine:text-lock-ink",
};

/**
 * Every button is a pill. Height and type step together: 28, 32, 38 (the default), 44 and 56px. The icon side
 * (`withIcon`) takes 2px less padding: a glyph has air inside its box, so the edge looks even.
 */
const SIZE: Readonly<Record<ButtonSize, { box: string; plain: string; withIcon: string }>> = {
  xs: { box: "h-7 rounded-full text-label", plain: "px-3", withIcon: "ps-2.5 pe-3" },
  sm: { box: "h-8 rounded-full text-label", plain: "px-3.5", withIcon: "ps-3 pe-3.5" },
  md: { box: "h-9.5 rounded-full text-body-sm", plain: "px-4", withIcon: "ps-3.5 pe-4" },
  lg: { box: "h-11 rounded-full text-body", plain: "px-5", withIcon: "ps-4.5 pe-5" },
  xl: { box: "h-14 rounded-full text-body-lg", plain: "px-7", withIcon: "ps-6 pe-7" },
};

const ICON_PX: Readonly<Record<ButtonSize, number>> = { xs: 14, sm: 15, md: 16, lg: 17, xl: 20 };

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** A Phosphor icon (regular weight sits beside 400 to 500 text). Currentcolor, sized by `size`. */
  icon?: ReactNode;
  /** Keeps the width, hides the label behind three blinking dots and ignores clicks. Not for `asChild`. */
  loading?: boolean;
  /** Turns the press shrink off, for a button that sits inside something already moving. */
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
    <IconContext.Provider value={{ size: ICON_PX[size], weight: "regular" }}>
      <span className="inline-flex shrink-0" aria-hidden="true">
        {icon}
      </span>
    </IconContext.Provider>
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
        "relative inline-flex shrink-0 items-center justify-center gap-1.75 font-medium whitespace-nowrap select-none",
        "transition-[scale,background-color,box-shadow,color,opacity] duration-press ease-out",
        "disabled:opacity-42",
        dimensions.box,
        icon ? dimensions.withIcon : dimensions.plain,
        VARIANT[variant],
        !isStatic && "press:scale-96",
        className,
      )}
      {...props}
    >
      {asChild ? iconCell : null}
      {asChild ? <Slot.Slottable>{children}</Slot.Slottable> : null}
      {asChild ? null : (
        <span className={cn("inline-flex items-center justify-center gap-[inherit]", loading && "opacity-0")}>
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
