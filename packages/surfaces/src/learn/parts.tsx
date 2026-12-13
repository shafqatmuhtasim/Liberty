import { cn } from "@liberty/ds";
import { Children, isValidElement } from "react";
import type { ReactNode } from "react";

/** A quiet tabular count in a pill, beside a heading. */
export function Count({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-tag bg-sunken px-1.5 text-micro text-ink-3 tabular-nums">{children}</span>;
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
 * A titled part of a room: the caption and its count sit over a hairline rule, with actions at the end and the body
 * flush underneath. A panel with nothing to list drops the extra spacing and says so in one quiet line.
 */
export function Panel({ title, count, actions, note, bare = false, children, className }: PanelProps) {
  const only = Children.toArray(children);
  const lone = only.length === 1 ? only[0] : null;
  const empty = isValidElement<{ children: ReactNode }>(lone) && lone.type === PanelEmpty ? lone.props.children : null;
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col", className)}>
      <div className="flex min-h-7 items-center gap-2 border-b border-line pb-2">
        <h2 className="shrink-0 text-caption text-ink-3">{title}</h2>
        {count === undefined ? null : <span className="text-caption text-ink-3 tabular-nums">{count}</span>}
        {note ? <span className="min-w-0 truncate text-caption text-ink-3 tabular-nums">· {note}</span> : null}
        <span className="flex-1" />
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {empty !== null ? (
        <p className="py-3 text-body-sm text-pretty text-ink-3">{empty}</p>
      ) : bare ? (
        children
      ) : (
        <div className="flex flex-col">{children}</div>
      )}
    </section>
  );
}

/** One quiet line inside a panel when it has nothing to list yet. */
export function PanelEmpty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-body-sm text-pretty text-ink-3">{children}</p>;
}
