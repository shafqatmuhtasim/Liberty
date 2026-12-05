import { cn } from "@liberty/ds";
import type { ReactNode } from "react";
import { DocSection } from "../shell/doc-section";
import { Example } from "../shell/example";
import { PropsTable } from "../shell/props-table";
import type { PropRow } from "../shell/props-table";

export type { PropRow };

/**
 * One section of a component page: a heading and a line, then the demos. With `code`, the demos
 * sit in a bordered preview box with that code beneath it; without, they are laid out as given.
 */
export function Section({ title, note, code, children }: { title: string; note?: string; code?: string; children: ReactNode }) {
  return (
    <DocSection title={title} {...(note ? { description: note } : {})}>
      {code ? <Example code={code}>{children}</Example> : children}
    </DocSection>
  );
}

export type StageTone = "raised" | "surface" | "sunken" | "canvas" | "lockdown" | "bleed";

const TONE: Readonly<Record<StageTone, string>> = {
  raised: "bg-raised p-6 sm:p-8",
  surface: "bg-surface p-6 sm:p-8",
  sunken: "bg-sunken p-6 sm:p-8",
  canvas: "bg-canvas p-6 sm:p-8",
  lockdown: "bg-lock-floor p-6 sm:p-8",
  bleed: "bg-raised",
};

/** The area one demo sits in. Lockdown is the dark context of the light and quiet buttons. */
export function Stage({ tone = "raised", children }: { tone?: StageTone; children: ReactNode }) {
  return (
    <div {...(tone === "lockdown" ? { "data-mode": "lockdown" } : {})} className={cn("overflow-x-auto", TONE[tone])}>
      {children}
    </div>
  );
}

/** A demo and the name of the state it shows, set under it. */
export function Specimen({ label, children, dark }: { label: string; children: ReactNode; dark?: boolean }) {
  return (
    <figure className="flex flex-col items-start gap-3">
      <div className="flex min-h-11 items-center">{children}</div>
      <figcaption className={cn("text-caption", dark ? "text-lock-ink-3" : "text-ink-3")}>{label}</figcaption>
    </figure>
  );
}

export function SpecimenRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-start gap-x-10 gap-y-6">{children}</div>;
}

/** The props of a component, in a table. */
export function Props({ rows }: { rows: readonly PropRow[] }) {
  return <PropsTable rows={rows} />;
}

/** A grid of states with column headings, for a component with a variant per row. */
export function StateTable({
  states,
  rows,
  dark,
  caption,
}: {
  states: readonly string[];
  rows: readonly { name: string; cells: readonly ReactNode[] }[];
  dark?: boolean;
  caption: string;
}) {
  const head = dark ? "text-lock-ink-3" : "text-ink-3";
  return (
    <table className="w-fit border-separate border-spacing-y-3 text-start">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col" className={cn("w-24 pb-1 text-start text-caption font-medium", head)}>
            <span className="sr-only">Variant</span>
          </th>
          {states.map((state) => (
            <th key={state} scope="col" className={cn("pb-1 text-start text-caption font-medium", head)}>
              {state}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <th scope="row" className={cn("pe-4 text-start text-caption font-medium", head)}>
              {row.name}
            </th>
            {row.cells.map((cell, index) => (
              <td key={states[index]} className="pe-10">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A demo that fills its column, with the name of the state it shows under it. `end` lines the name up with a demo that sits at the end, such as your own bubble. */
export function Cell({ label, children, align = "start" }: { label: string; children: ReactNode; align?: "start" | "end" }) {
  return (
    <figure className={cn("flex min-w-0 flex-col gap-3", align === "end" && "items-end")}>
      {children}
      <figcaption className="text-caption text-ink-3">{label}</figcaption>
    </figure>
  );
}
