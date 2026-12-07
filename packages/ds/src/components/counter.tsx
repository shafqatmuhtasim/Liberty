import { useState } from "react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type CounterSize = "md" | "lg" | "xl";
export type CounterTone = "default" | "quiet";

/** md is a 13px figure in a row. lg is a 20px figure on its own line. xl is Lockdown's clock: 136px, set light, tight, in the same Inter. */
const SIZE: Readonly<Record<CounterSize, string>> = {
  md: "text-counter font-medium",
  lg: "text-subtitle font-medium",
  xl: "text-counter-xl font-extralight max-sheet:text-counter-phone",
};

export interface CounterProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** What is shown, such as "12:04" or "3". Characters that change tick in. */
  value: string;
  size?: CounterSize;
  /** quiet is a shade softer, for the seconds of a clock whose hours and minutes are what you wait for. */
  tone?: CounterTone;
  /** Names the counter for screen readers. Without it, the value is read. */
  label?: string;
}

/** Positions whose character differs between two strings. */
function changedAt(before: string, after: string): ReadonlySet<number> {
  const out = new Set<number>();
  for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) out.add(i);
  return out;
}

/**
 * A live number in Inter with tabular figures, so a tick never moves its neighbours. A character that changes
 * drops in 2px and fades up; the rest stay still.
 */
export function Counter({ value, size = "md", tone = "default", label, className, ...props }: CounterProps) {
  const [shown, setShown] = useState(value);
  const [ticking, setTicking] = useState<ReadonlySet<number>>(new Set());
  if (shown !== value) {
    setShown(value);
    setTicking(changedAt(shown, value));
  }
  return (
    <span
      role="timer"
      aria-label={label ?? value}
      className={cn("inline-flex whitespace-pre font-sans tabular-nums", SIZE[size], tone === "quiet" && "text-ink-3", className)}
      {...props}
    >
      {[...value].map((char, index) => (
        <span
          // Position plus character: a changed character remounts and replays its tick.
          key={`${index}:${char}`}
          aria-hidden="true"
          className={cn("inline-block", ticking.has(index) && "animate-tick")}
        >
          {char}
        </span>
      ))}
    </span>
  );
}
