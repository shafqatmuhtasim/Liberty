import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";

export interface SwatchProps extends Omit<ComponentProps<"button">, "children" | "aria-label" | "style" | "type"> {
  /** A colour token without its prefix, such as "ink-2" or "accent-soft". */
  token: string;
  /** What pressing it does and what it is, for example "Copy ink, #0a1a5c". */
  label: string;
}

/**
 * A rectangular chip of one colour token, pressable. Colours with some transparency are laid
 * over white, so a hairline or a wash is still visible.
 */
export function Swatch({ token, label, className, ...props }: SwatchProps) {
  const fill = { backgroundColor: `var(--color-${token})` } satisfies CSSProperties;
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "relative block h-20 w-full rounded-sm bg-raised",
        "transition-[scale] duration-press ease-out press:scale-98",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        style={fill}
        className="absolute inset-0 rounded-[inherit] shadow-edge transition-[box-shadow] duration-hover ease-out hover-fine:shadow-field-hover"
      />
    </button>
  );
}
