import { CheckIcon } from "@phosphor-icons/react";
import { Checkbox } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export interface CheckProps
  extends Omit<ComponentProps<typeof Checkbox.Root>, "children" | "aria-label" | "asChild" | "checked" | "defaultChecked"> {
  /** What ticking it means, for example "Mark done: Call the dentist". */
  label: string;
  checked?: boolean;
  defaultChecked?: boolean;
}

/**
 * A round check, 22px. The ring is a 1.75px outline that passes 3:1, the fill is cobalt, and the white
 * tick comes in from a quarter of its size and out of focus on a spring that never overshoots.
 * It leaves faster than it arrives. A pseudo-element grows the hit area to 42px.
 */
export function Check({ label, checked, defaultChecked, className, ...props }: CheckProps) {
  return (
    <Checkbox.Root
      aria-label={label}
      {...(checked === undefined ? {} : { checked })}
      {...(defaultChecked === undefined ? {} : { defaultChecked })}
      className={cn(
        "group relative inline-grid size-5.5 shrink-0 place-items-center rounded-full bg-transparent shadow-check",
        "transition-[scale,background-color,box-shadow,opacity] duration-hover ease-out",
        "after:absolute after:-inset-2.5 after:content-['']",
        "hover-fine:shadow-check-hover press:scale-88",
        "data-[state=checked]:bg-accent data-[state=checked]:shadow-check-on",
        "hover-fine:data-[state=checked]:bg-accent-hover",
        "disabled:opacity-42",
        className,
      )}
      {...props}
    >
      <CheckIcon
        size={12}
        weight="bold"
        aria-hidden="true"
        className={cn(
          "scale-25 text-ink-inverse opacity-0 blur-tick",
          "transition-[scale,opacity,filter] duration-press ease-out",
          "group-data-[state=checked]:scale-100 group-data-[state=checked]:opacity-100 group-data-[state=checked]:blur-none",
          "group-data-[state=checked]:duration-check group-data-[state=checked]:ease-settle",
        )}
      />
    </Checkbox.Root>
  );
}
