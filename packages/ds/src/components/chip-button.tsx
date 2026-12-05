import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type ChipButtonProps = ComponentProps<"button">;

/** A 32px quick reply: a pale cobalt pill that deepens on hover and shrinks when pressed. */
export function ChipButton({ type = "button", className, ...props }: ChipButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-8 items-center rounded-full bg-accent-soft px-3.5 text-label font-medium whitespace-nowrap text-accent",
        "transition-[scale,background-color,opacity] duration-press ease-out",
        "hover-fine:bg-accent-soft-hover press:scale-96 disabled:opacity-42",
        className,
      )}
      {...props}
    />
  );
}
