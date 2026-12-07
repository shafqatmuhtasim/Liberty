import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type DotVariant = "attention" | "accent" | "positive" | "live";

const VARIANT: Readonly<Record<DotVariant, string>> = {
  attention: "size-1.75 bg-attention",
  accent: "size-1.75 bg-accent",
  positive: "size-1.75 bg-positive",
  live: "relative size-2 bg-live after:absolute after:inset-0 after:rounded-full after:bg-live after:content-[''] after:live-ping",
};

export interface DotProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** attention: needs you (terracotta). accent: now or selected. positive: done (emerald). live: something is running, with a slow ping. */
  variant?: DotVariant;
  /** Names the dot for screen readers. Without it the dot is decoration. */
  label?: string;
  /** A soft ring of the accent round it: the mark of a mirror card. */
  halo?: boolean;
}

export function Dot({ variant = "accent", label, halo = false, className, ...props }: DotProps) {
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={cn("inline-block shrink-0 rounded-full", VARIANT[variant], halo && "shadow-halo", className)}
      {...props}
    />
  );
}
