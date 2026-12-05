import { IconContext } from "@phosphor-icons/react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export interface IconButtonProps extends Omit<ComponentProps<"button">, "children" | "aria-label" | "aria-pressed"> {
  /** What the button does. Spoken by screen readers; there is no visible text. */
  label: string;
  /** A Phosphor icon. Regular weight at rest; pass the fill weight when `pressed`. */
  icon: ReactNode;
  /** A toggle that is on. Sets aria-pressed and the held look. */
  pressed?: boolean;
}

/** 34px square. A pseudo-element grows the hit area to 40px without changing the layout. */
export function IconButton({ label, icon, pressed, type = "button", className, ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        "relative inline-grid size-8.5 shrink-0 place-items-center rounded-full text-ink-3",
        "transition-[scale,background-color,color,opacity] duration-press ease-out",
        "after:absolute after:-inset-0.75 after:content-['']",
        "hover-fine:bg-wash hover-fine:text-ink press:scale-96",
        "aria-pressed:bg-accent-soft aria-pressed:text-accent",
        "disabled:opacity-42",
        className,
      )}
      {...props}
    >
      <IconContext.Provider value={{ size: 18, weight: "regular" }}>{icon}</IconContext.Provider>
    </button>
  );
}
