import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type FieldVariant = "default" | "lock";

const VARIANT: Readonly<Record<FieldVariant, string>> = {
  default:
    "h-9.5 rounded-full bg-raised px-4 text-body text-ink shadow-field hover-fine:shadow-field-hover data-[force=hover]:shadow-field-hover",
  lock: "h-(--size-lock-field) rounded-full bg-lock-wash px-5 text-center text-body-lg text-lock-ink shadow-lock-field placeholder:text-lock-ink-3",
};

export interface FieldProps extends Omit<ComponentProps<"input">, "aria-label"> {
  /** What the field is for. Spoken by screen readers; a field has no visible label of its own. */
  label: string;
  /** default: a white field with a 3:1 ring. lock: a pale field on Lockdown's dark ground. */
  variant?: FieldVariant;
}

/** A single-line text field. The focus ring is the global one, so it never goes unseen. */
export function Field({ label, variant = "default", type = "text", className, ...props }: FieldProps) {
  return (
    <input
      type={type}
      aria-label={label}
      className={cn(
        "min-w-0 transition-[box-shadow] duration-hover ease-out disabled:opacity-42",
        VARIANT[variant],
        className,
      )}
      {...props}
    />
  );
}
