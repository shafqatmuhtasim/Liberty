import { Card } from "@liberty/ds";
import type { ReactNode } from "react";

/** The pieces the operator pages share: the page's measure, a titled section, a grouped list and a quiet well. */

/** One readable column inside the room's pane. The pane already names the page, so no page repeats a title. */
export function Page({ children }: { readonly children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-8 px-6 py-6 max-sheet:px-4">{children}</div>;
}

export interface SectionProps {
  readonly title: string;
  readonly description: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}

/** A titled part of a page. In a narrow pane its actions drop under the description instead of squeezing it. */
export function Section({ title, description, actions, children }: SectionProps) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-64 flex-1">
          <h2 className="text-lead text-ink">{title}</h2>
          <p className="mt-0.5 text-label text-pretty text-ink-3">{description}</p>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** Rows that belong together: one card, a hairline between rows. */
export function Rows({ label, id, children }: { readonly label?: string; readonly id?: string; readonly children: ReactNode }) {
  return (
    <Card padding="none" clip>
      <ul {...(label ? { "aria-label": label } : {})} {...(id ? { id } : {})} className="divide-y divide-line">
        {children}
      </ul>
    </Card>
  );
}

/** One quiet line where a list would be: nothing yet, or what is still loading. */
export function Well({ children }: { readonly children: ReactNode }) {
  return (
    <Card variant="inset">
      <p className="text-label text-ink-2">{children}</p>
    </Card>
  );
}
