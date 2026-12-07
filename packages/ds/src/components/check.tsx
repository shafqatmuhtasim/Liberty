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
 * A cupped check, 22px: a shallow recessed cup with a 3:1 ring. Ticking fills it with charcoal (the same
 * material as the primary pill) and the tick materialises from a quarter of its size and out of focus on a
 * spring that never overshoots; it leaves faster than it arrives. Done is muted, never struck through, by the
 * row around it. A pseudo-element grows the hit area to 42px.
 */
export function Check({ label, checked, defaultChecked, className, ...props }: CheckProps) {
  return (
    <Checkbox.Root
      aria-label={label}
      {...(checked === undefined ? {} : { checked })}
      {...(defaultChecked === undefined ? {} : { defaultChecked })}
      className={cn(
        "group relative inline-grid size-5.5 shrink-0 place-items-center rounded-full material-cup",
        "detent-small after:absolute after:-inset-2.5 after:content-['']",
        "hover-fine:shadow-check-hover",
        "disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-0 rounded-full material-done opacity-0",
          "transition-opacity duration-press ease-out",
          "group-data-[state=checked]:opacity-100 group-data-[state=checked]:duration-check group-data-[state=checked]:ease-settle",
        )}
      />
      <CheckIcon
        size={12}
        weight="bold"
        aria-hidden="true"
        className={cn(
          "relative tick-materialise text-primary-fg",
          "group-data-[state=checked]:scale-100 group-data-[state=checked]:opacity-100 group-data-[state=checked]:blur-none",
          "group-data-[state=checked]:duration-check group-data-[state=checked]:ease-settle",
        )}
      />
    </Checkbox.Root>
  );
}
