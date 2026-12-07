import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export type TimelineState = "past" | "now" | "future";
export type TimelineSurface = "surface" | "raised" | "sunken";

/** The hollow marker is filled with the surface it sits on, so the rail line stops at its edge. */
const SURFACE: Readonly<Record<TimelineSurface, string>> = {
  surface: "[--marker-fill:var(--color-surface)]",
  raised: "[--marker-fill:var(--color-raised)]",
  sunken: "[--marker-fill:var(--color-sunken)]",
};

export interface TimelineProps extends Omit<ComponentProps<"ol">, "children"> {
  /** Names the list, for example "Your day". */
  label: string;
  /** The surface under the list, so hollow markers match it. */
  surface?: TimelineSurface;
  children: ReactNode;
}

export function Timeline({ label, surface = "surface", className, children, ...props }: TimelineProps) {
  return (
    <ol aria-label={label} className={cn("flex flex-col", SURFACE[surface], className)} {...props}>
      {children}
    </ol>
  );
}

export interface TimelineItemProps extends Omit<ComponentProps<"li">, "title"> {
  /** "09:30". Inter with tabular figures, so a column of times lines up. */
  time: string;
  title: ReactNode;
  /** Quiet text at the end of the row. */
  note?: ReactNode;
  /** Before the title, such as a Monogram or a SpaceOrb. */
  leading?: ReactNode;
  /** past dims, now is the terracotta row, future is the default. */
  state?: TimelineState;
}

/**
 * One row: time, marker on the rail, title and note. The rail runs through every marker, starts
 * at the first and stops at the last. The "now" row is the terracotta one: its marker is lit and its time medium.
 */
export function TimelineItem({ time, title, note, leading, state = "future", className, ...props }: TimelineItemProps) {
  const now = state === "now";
  return (
    <li
      aria-current={now ? "time" : undefined}
      data-state={state}
      className={cn("group flex gap-2.5", now ? "min-h-6.5" : "min-h-9.5", className)}
      {...props}
    >
      <span
        className={cn(
          "w-10.5 shrink-0 pt-0.5 text-caption tabular-nums",
          now ? "font-medium text-accent-text" : "text-ink-3",
        )}
      >
        {time}
      </span>
      <span aria-hidden="true" className="relative w-3 shrink-0">
        <span className="absolute inset-y-0 start-1.25 w-px bg-line-2 group-first:top-2.25 group-last:bottom-auto group-last:h-2.25" />
        <span
          className={cn(
            "absolute start-0.5 top-1.5 size-1.75 rounded-full",
            now ? "bg-accent shadow-halo" : "bg-(--marker-fill) shadow-marker",
          )}
        />
      </span>
      <span className="flex min-w-0 flex-1 items-start justify-between gap-2.5 pb-3.5">
        <span
          className={cn(
            "flex items-center gap-1.75",
            now ? "text-caption font-medium text-accent-text" : "text-body-sm",
            state === "past" && "text-ink-3",
          )}
        >
          {leading}
          {title}
        </span>
        {note ? <span className="pt-0.5 text-end text-caption text-ink-3 tabular-nums">{note}</span> : null}
      </span>
    </li>
  );
}
