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
    <div className={cn("mt-3 flex transition-opacity duration-hover ease-out", tone === "dialled" ? "text-ink-3" : "text-ink")}>
      <Counter size="xl" label={label} value={value.slice(0, -3)} />
      <Counter size="xl" tone="quiet" value={value.slice(-3)} aria-hidden="true" />
    </div>
  );
}

/** A small indicator lamp: dark glass when off, ember with its own glow when on. Only its opacity moves. */
export function Lamp({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className="relative inline-block size-1.75 shrink-0 rounded-full bg-led-off shadow-led-off">
      <span
        className={cn(
          "absolute inset-0 rounded-full bg-led-on shadow-led-on transition-opacity duration-hover ease-out",
          on ? "opacity-100" : "opacity-0",
        )}
      />
    </span>
  );
}

/** A pane of smoked glass on the night ridge: the material every Lockdown instrument sits in. */
export function Panel({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={cn("min-w-0 overflow-hidden rounded-xl bg-glass-strong shadow-floating backdrop-blur-veil", className)}>
      {children}
    </section>
  );
}

/** The head of a panel: its name, a quiet line under it, and anything that belongs at the end. */
export function PanelHead({ title, line, trailing }: { title: string; line?: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 pt-4.5 pb-1">
      <div className="min-w-0 flex-1">
        <h2 className="text-body font-medium text-ink">{title}</h2>
        {line ? <p className="mt-0.5 text-label text-ink-3">{line}</p> : null}
      </div>
      {trailing ? <div className="flex shrink-0 items-center gap-2">{trailing}</div> : null}
    </div>
  );
}

/** A small hairline chip for a site, an app or an exception. */
export function Chip({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) {
  return (
    <span className={cn("inline-flex h-6.5 max-w-full min-w-0 items-center gap-1.5 rounded-full px-2.5 text-caption shadow-hairline", quiet ? "text-ink-3" : "bg-wash text-ink-2")}>
      {children}
    </span>
  );
}
