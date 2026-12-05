import { Chip } from "./doc-section";

export interface PropRow {
  name: string;
  type: string;
  description: string;
}

/** Name, type and description in three columns from 640px up, stacked below. Hairlines between rows. */
export function PropsTable({ rows }: { rows: readonly PropRow[] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div aria-hidden="true" className="grid grid-cols-12 gap-4 border-b border-line bg-surface px-5 py-3 text-label font-medium text-ink-3 max-sm:hidden">
        <span className="col-span-3">Prop</span>
        <span className="col-span-4">Type</span>
        <span className="col-span-5">Description</span>
      </div>
      <dl className="flex flex-col divide-y divide-line">
        {rows.map((row) => (
          <div key={row.name} className="grid grid-cols-12 gap-x-4 gap-y-1.5 px-5 py-4">
            <dt className="col-span-12 sm:col-span-3">
              <Chip>{row.name}</Chip>
            </dt>
            <dd className="col-span-12 text-label text-ink-2 tabular-nums sm:col-span-4">{row.type}</dd>
            <dd className="col-span-12 text-label text-ink-3 sm:col-span-5">{row.description}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
