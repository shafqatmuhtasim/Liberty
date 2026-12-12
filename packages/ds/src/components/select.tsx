import { ChevronsUpDownIcon } from "../icons/glyphs";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type SelectSize = "sm" | "md";

const SIZE: Readonly<Record<SelectSize, { readonly box: string; readonly caret: string; readonly px: number }>> = {
  sm: { box: "h-8 rounded-control ps-2.5 pe-8 text-control-sm", caret: "end-2.5", px: 14 },
  md: { box: "h-8 rounded-control ps-3 pe-9 text-control", caret: "end-3", px: 16 },
};

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<ComponentProps<"select">, "children" | "aria-label" | "value" | "defaultValue" | "onChange" | "size" | "multiple"> {
  /** What is being chosen. Spoken as the name; a select, like a field, has no visible label of its own. */
  label: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options: readonly SelectOption[];
  /** Both md and sm align flush at 32px (`h-8`) with 6px corners; sm uses tighter horizontal padding and 13px text. */
  size?: SelectSize;
}

/**
 * One choice from a list, as the platform's own select dressed in the field's material: the same recessed 3:1
 * hairline that firms on hover and takes the soft halo on focus, Inter at the field's size, and a quiet up-down
 * caret where the system arrow was. The menu itself stays native, so it is fast, searchable by typing and right on
 * every device, and it turns dark with Lockdown.
 */
export function Select({ label, value, defaultValue, onValueChange, options, size = "md", className, disabled, ...props }: SelectProps) {
  const look = SIZE[size];
  return (
    <span className={cn("relative inline-flex min-w-0", disabled && "opacity-50", className)}>
      <select
        aria-label={label}
        {...(value === undefined ? {} : { value })}
        {...(defaultValue === undefined ? {} : { defaultValue })}
        disabled={disabled}
        onChange={(event) => {
          onValueChange?.(event.target.value);
        }}
        className={cn(
          "w-full min-w-0 cursor-pointer appearance-none truncate bg-sunken font-sans text-ink shadow-field outline-none",
          "transition-[box-shadow,background-color] duration-hover ease-out",
          "hover-fine:shadow-field-hover focus:bg-raised focus:shadow-field-focus focus-visible:outline-none data-[force=hover]:shadow-field-hover data-[force=focus]:bg-raised data-[force=focus]:shadow-field-focus data-[force=focus]:outline-none",
          "disabled:cursor-default",
          look.box,
        )}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronsUpDownIcon size={look.px} className={cn("pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-3", look.caret)} />
    </span>
  );
}
