import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type FieldVariant = "default" | "lock";

const VARIANT: Readonly<Record<FieldVariant, string>> = {
  default:
    "h-9 rounded-control bg-sunken px-3 text-body-sm pointer-coarse:text-body-lg text-ink shadow-field caret-accent hover-fine:shadow-field-hover focus:bg-raised focus:shadow-field-focus data-[force=hover]:shadow-field-hover data-[force=focus]:bg-raised data-[force=focus]:shadow-field-focus",
  lock: "h-(--size-lock-field) rounded-control bg-lock-night px-4 text-body pointer-coarse:text-body-lg text-lock-ink shadow-lock-field caret-accent placeholder:text-lock-ink-3 focus:shadow-lock-field-focus data-[force=focus]:shadow-lock-field-focus",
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
        "min-w-0 outline-none transition-[box-shadow,background-color] duration-hover ease-out focus-visible:outline-none data-[force=focus]:outline-none disabled:opacity-50",
        VARIANT[variant],
        className,
      )}
      {...props}
    />
  );
}
