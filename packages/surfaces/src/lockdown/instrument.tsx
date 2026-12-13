import { Counter, cn } from "@liberty/ds";
import type { ReactNode } from "react";
import { clock } from "../shell/time";

export type ClockTone = "live" | "dialled";

/**
 * The clock, Inter set light and large with tabular figures, its seconds a shade quieter: the hours and minutes are
 * what you are waiting for. Dialled is the time you are about to lock, shown before the breaker is thrown.
 */
export function BigClock({ seconds, label, tone }: { seconds: number; label: string; tone: ClockTone }) {
  const value = clock(seconds);
  return (
    <div className={cn("flex transition-opacity duration-hover ease-out", tone === "dialled" ? "text-ink-3" : "text-ink")}>
      <Counter size="xl" label={label} value={value.slice(0, -3)} />
      <Counter size="xl" tone="quiet" value={value.slice(-3)} aria-hidden="true" />
    </div>
  );
}

/** A small status dot: a dim well when off, a solid ember point when on. Only its opacity moves. */
export function Lamp({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className="relative inline-block size-1.75 shrink-0 rounded-full bg-track">
      <span className={cn("absolute inset-0 rounded-full bg-accent transition-opacity duration-hover ease-out", on ? "opacity-100" : "opacity-0")} />
    </span>
  );
}

/** An unboxed sheet section on Lockdown's obsidian ground. */
export function Panel({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={cn("flex min-w-0 flex-col", className)}>
      {children}
    </section>
  );
}

/** The head of a panel: its name, a quiet line under it, a bottom hairline, and anything that belongs at the end. */
export function PanelHead({ title, line, trailing }: { title: string; line?: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-b border-line pb-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-subhead text-ink">{title}</h2>
        {line ? <p className="mt-0.5 text-label text-ink-3">{line}</p> : null}
      </div>
      {trailing ? <div className="flex shrink-0 items-center gap-2">{trailing}</div> : null}
    </div>
  );
}

/** A small soft tag for one fact, such as Strict. */
export function Chip({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) {
  return (
    <span className={cn("inline-flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-tag bg-sunken px-2 text-caption", quiet ? "text-ink-3" : "text-ink-2")}>
      {children}
    </span>
  );
}

/** A section name over its content, with a hairline rule underneath: the one rhythm every Lockdown page keeps. */
export function Section({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col gap-3", className)}>
      <div className="flex min-h-7 items-baseline justify-between gap-3 border-b border-line pb-2">
        <h2 className="text-caption text-ink-3">{title}</h2>
        {aside ? <span className="text-caption text-ink-3 tabular-nums">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}
