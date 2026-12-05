import { Card } from "@liberty/ds";
import type { ReactNode } from "react";
import { PanelTitle } from "./parts";

/** A panel: a small grey title over its content. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card padding="none">
      <section className="p-4">
        <PanelTitle>{title}</PanelTitle>
        {children}
      </section>
    </Card>
  );
}

/** Lines with a quiet second line each: decisions, loops. */
export function Facts({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map(([title, note]) => (
        <li key={title} className="py-2">
          <p className="text-body-sm">{title}</p>
          <p className="mt-0.5 text-label text-ink-3">{note}</p>
        </li>
      ))}
    </ul>
  );
}

/** The people of a space, each with an initial. */
export function People({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map(([name, note]) => (
        <li key={name} className="flex gap-2.75 py-2">
          <span aria-hidden="true" className="grid size-7.5 shrink-0 place-items-center rounded-full bg-sunken text-label font-bold">
            {name.slice(0, 1)}
          </span>
          <div>
            <p className="text-body-sm">{name}</p>
            <p className="mt-0.5 text-label text-ink-3">{note}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
