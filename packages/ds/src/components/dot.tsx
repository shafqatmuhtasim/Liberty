import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type DotVariant = "attention" | "accent" | "positive" | "live";

const VARIANT: Readonly<Record<DotVariant, string>> = {
  attention: "bg-attention",
  accent: "bg-accent",
  positive: "bg-positive",
  live: "bg-accent shadow-halo",
};

export interface DotProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** attention: needs you. accent: now or selected. positive: done. live: something is running. */
  variant?: DotVariant;
  /** Names the dot for screen readers. Without it the dot is decoration. */
  label?: string;
}

export function Dot({ variant = "accent", label, className, ...props }: DotProps) {
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={cn("inline-block size-1.75 shrink-0 rounded-full", VARIANT[variant], className)}
      {...props}
    />
  );
}
