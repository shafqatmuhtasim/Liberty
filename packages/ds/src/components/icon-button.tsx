import { IconScale } from "../icons/glyph";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export interface IconButtonProps extends Omit<ComponentProps<"button">, "children" | "aria-label" | "aria-pressed"> {
  /** What the button does. Spoken by screen readers; there is no visible text. */
  label: string;
  /** A drawn icon (SearchIcon, SidebarIcon…), sized 18px here. Pass `filled` when `pressed` if it has a solid twin. */
  icon: ReactNode;
  /** A toggle that is on. Sets aria-pressed and the held look. */
  pressed?: boolean;
  /** round by default; square takes the 6px control corner, for a key that sits in a crisp rectangle such as the composer. */
  shape?: "round" | "square";
}

/** 34px, round or square. A pseudo-element grows the hit area to 40px without changing the layout. */
export function IconButton({ label, icon, pressed, shape = "round", type = "button", className, ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        "relative inline-grid size-8.5 shrink-0 place-items-center text-ink-3 detent-small",
        shape === "square" ? "rounded-2xs" : "rounded-full",
        "after:absolute after:-inset-0.75 after:content-['']",
        "hover-fine:bg-wash hover-fine:text-ink",
        "aria-pressed:bg-wash-2 aria-pressed:text-ink",
        "disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <IconScale size={18}>{icon}</IconScale>
    </button>
  );
}
