import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type KbdVariant = "default" | "inverse";

const VARIANT: Readonly<Record<KbdVariant, string>> = {
  default: "material-key text-ink-2",
  inverse: "bg-toast-wash text-toast-ink-2",
};

export interface KbdProps extends ComponentProps<"kbd"> {
  /** inverse sits on the dark tooltip. */
  variant?: KbdVariant;
}

/** A key cap in Inter with tabular figures, like every other piece of text. */
export function Kbd({ variant = "default", className, ...props }: KbdProps) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-2xs px-1.5 font-sans text-micro font-medium tabular-nums",
        VARIANT[variant],
        className,
      )}
      {...props}
    />
  );
}
