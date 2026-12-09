import { Card, Segmented, cn } from "@liberty/ds";
import type { ReactNode } from "react";

/** A quiet tabular count in a pill, beside a heading. */
export function Count({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-wash-2 px-1.5 text-micro font-medium text-ink-3 tabular-nums">{children}</span>;
}

export interface PanelProps {
  readonly title: string;
  readonly count?: number;
  /** At the end of the head row. */
  readonly actions?: ReactNode;
  /** A quiet word after the count. */
  readonly note?: ReactNode;
  /** Leave the body on the canvas instead of in a card: for a list of cards of its own. */
  readonly bare?: boolean;
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * A titled part of a room: the name and its count sit on the canvas, the actions at the end, and the body below in
 * one hairline card. A list runs edge to edge in it; a form or prose brings its own padding.
 */
export function Panel({ title, count, actions, note, bare = false, children, className }: PanelProps) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col gap-2.5", className)}>
      <div className="flex min-h-8 items-center gap-2 ps-0.5">
        <h2 className="shrink-0 text-body-sm font-medium text-ink">{title}</h2>
        {count === undefined ? null : <span className="text-label text-ink-3 tabular-nums">{count}</span>}
        {note ? <span className="min-w-0 truncate text-label text-ink-3 tabular-nums">· {note}</span> : null}
        <span className="flex-1" />
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {bare ? (
        children
      ) : (
        <Card padding="none" clip>
          <div className="flex flex-col">{children}</div>
        </Card>
      )}
    </section>
  );
}

/** One quiet line inside a panel when it has nothing to list yet. */
export function PanelEmpty({ children }: { children: ReactNode }) {
  return <p className="px-4.5 py-5 text-label text-pretty text-ink-3">{children}</p>;
}

export interface ModeOption<M extends string> {
  readonly value: M;
  readonly label: string;
}

/** The room's few modes as one crisp segmented control. */
export function ModeSwitch<M extends string>({ label, modes, value, onChange }: { label: string; modes: readonly ModeOption<M>[]; value: M; onChange: (mode: M) => void }) {
  return (
    <Segmented
      label={label}
      value={value}
      options={modes.map((mode) => ({ value: mode.value, label: mode.label }))}
      onValueChange={(next) => {
        const found = modes.find((mode) => mode.value === next);
        if (found) onChange(found.value);
      }}
    />
  );
}

/** The header's actions hide on a phone, so the mode switch comes down into the body there. */
export function PhoneModes({ children }: { children: ReactNode }) {
  return <div className="hidden px-4 pt-4 max-sheet:flex">{children}</div>;
}
