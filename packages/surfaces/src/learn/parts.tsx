import { Card, cn } from "@liberty/ds";
import type { ReactNode } from "react";

/** A quiet tabular count in a pill, beside a heading. */
export function Count({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-wash-2 px-1.5 text-micro font-medium text-ink-3 tabular-nums">{children}</span>;
}

export interface PanelProps {
  readonly title: string;
  readonly icon?: ReactNode;
  readonly count?: number;
  /** At the end of the head row. */
  readonly actions?: ReactNode;
  /** A quiet line under the head. */
  readonly note?: ReactNode;
  readonly level?: "h2" | "h3";
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * A raised card with a head row on a hairline: an icon, the name, a count and its actions. The body is the
 * caller's: a list runs edge to edge, a form or prose brings its own padding.
 */
export function Panel({ title, icon, count, actions, note, level = "h2", children, className }: PanelProps) {
  const Heading = level;
  return (
    <section aria-label={title} className={cn("min-w-0", className)}>
      <Card padding="none" clip className="h-full">
        <div className="flex h-full flex-col">
          <div className="flex min-h-12 items-center gap-2.5 border-b border-line py-2 ps-4.5 pe-2.5">
            {icon ? (
              <span aria-hidden="true" className="inline-grid shrink-0 text-ink-3">
                {icon}
              </span>
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <Heading className="truncate text-body-sm font-medium text-ink">{title}</Heading>
                {count === undefined ? null : <Count>{count}</Count>}
              </div>
              {note ? <p className="truncate text-caption text-ink-3">{note}</p> : null}
            </div>
            {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
          </div>
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </div>
      </Card>
    </section>
  );
}

/** One quiet line inside a panel when it has nothing to list yet. */
export function PanelEmpty({ children }: { children: ReactNode }) {
  return <p className="px-4.5 py-6 text-label text-pretty text-ink-3">{children}</p>;
}
