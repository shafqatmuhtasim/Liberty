import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type ChipButtonProps = ComponentProps<"button">;

/** A 32px quick reply: a quiet hairline pill that darkens a touch on hover and squeezes when pressed. */
export function ChipButton({ type = "button", className, ...props }: ChipButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "relative inline-flex h-8 items-center rounded-full px-3.5 text-label font-medium whitespace-nowrap material-soft veil detent",
        "disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
