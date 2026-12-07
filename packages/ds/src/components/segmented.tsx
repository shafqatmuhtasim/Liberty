import { ToggleGroup } from "radix-ui";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn";

export type SegmentedVariant = "sunken" | "glass";

const VARIANT: Readonly<Record<SegmentedVariant, string>> = {
  sunken: "material-well",
  glass: "bg-glass shadow-well backdrop-blur-glass",
};

export interface SegmentedOption {
  value: string;
  label: ReactNode;
  /** Required when `label` is not text. */
  ariaLabel?: string;
  /** Data attributes pass through to the option, such as data-force in a specimen. */
  [attribute: `data-${string}`]: string | undefined;
}

export interface SegmentedProps {
  /** Names the group, for example "Energy today". */
  label: string;
  options: readonly SegmentedOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  variant?: SegmentedVariant;
  className?: string;
}

/**
 * One choice from a few, as a single object: a crisp white pill thumb sits in a recessed well and slides under
 * the label rather than each option lighting up. Columns are as wide as the widest label, so the thumb is always
 * one column and the label never changes weight. The thumb is a `translate` transition on the strong ease-out,
 * so choosing again mid-slide retargets from where it is. Arrow keys move focus and the choice with it, as in a
 * radio group. Track, thumb and options are all pills, with 4px between track and thumb: concentric.
 */
export function Segmented({ label, options, value, defaultValue, onValueChange, variant = "sunken", className }: SegmentedProps) {
  const first = options[0]?.value ?? "";
  const [inner, setInner] = useState(defaultValue ?? first);
  const current = value ?? inner;
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === current),
  );
  const geometry = { "--seg-count": options.length, "--seg-index": index } as CSSProperties;
  const choose = (next: string) => {
    if (next === current) return;
    setInner(next);
    onValueChange?.(next);
  };
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={current}
      onValueChange={(next) => {
        if (next) choose(next);
      }}
      style={geometry}
      className={cn("relative inline-grid w-max max-w-full auto-cols-fr grid-flow-col rounded-full p-1", VARIANT[variant], className)}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-y-1 start-1 w-[calc((100%-var(--spacing)*2)/var(--seg-count))] rounded-full material-thumb",
          "translate-x-[calc(var(--seg-index)*100%)] transition-[translate] duration-thumb ease-detent",
        )}
      />
      {options.map(({ value: optionValue, label: optionLabel, ariaLabel, ...data }) => (
        <ToggleGroup.Item
          key={optionValue}
          value={optionValue}
          onFocus={() => choose(optionValue)}
          {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
          {...data}
          className={cn(
            "relative h-8 rounded-full px-3.5 text-label font-medium whitespace-nowrap text-ink-2",
            "transition-[color] duration-press ease-out",
            "hover-fine:text-ink data-[state=on]:text-ink",
          )}
        >
          {optionLabel}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
