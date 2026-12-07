import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type FieldVariant = "default" | "lock";

const VARIANT: Readonly<Record<FieldVariant, string>> = {
  default:
    "h-9.5 rounded-sm bg-raised px-3.5 text-body text-ink shadow-field caret-accent hover-fine:shadow-field-hover data-[force=hover]:shadow-field-hover",
  lock: "h-(--size-lock-field) rounded-sm bg-lock-night px-4 text-body text-lock-ink shadow-lock-field caret-accent placeholder:text-lock-ink-3",
};

export interface FieldProps extends Omit<ComponentProps<"input">, "aria-label"> {
  /** What the field is for. Spoken by screen readers; a field has no visible label of its own. */
  label: string;
  /** default: a white field, recessed, with a 3:1 outline. lock: the dark well on Lockdown's ground that you type your confession into. */
  variant?: FieldVariant;
}

/** A single-line text field. The focus ring is the global one, so it never goes unseen. */
export function Field({ label, variant = "default", type = "text", className, ...props }: FieldProps) {
  return (
    <input
      type={type}
      aria-label={label}
      className={cn(
        "min-w-0 transition-[box-shadow] duration-hover ease-out disabled:opacity-50",
        VARIANT[variant],
        className,
      )}
      {...props}
    />
  );
}
