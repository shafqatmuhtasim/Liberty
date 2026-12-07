import { cn } from "@liberty/ds";
import type { ComponentProps, ReactNode } from "react";

/** The head of a section: its name, and at the end a note or an action. */
export function SectionHead({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-0.5 mb-2.5 flex min-h-7 items-baseline justify-between gap-3", className)}>
      <h2 className="text-body font-medium tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

/** The count at the end of a section head, in the ink that reads over a picture. */
export function Tally({ children }: { children: ReactNode }) {
  return <span className="text-label font-medium text-ink-art tabular-nums">{children}</span>;
}

/** The small grey title of a panel. */
export function PanelTitle(props: ComponentProps<"h2">) {
  return <h2 className="mb-2.5 text-label font-medium text-ink-3" {...props} />;
}

/** A small tag on a line of meta, such as where a thing came back from. */
export function Tag({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex h-5.5 items-center gap-1.25 rounded-full bg-sunken px-2 text-caption font-medium text-ink-2 shadow-hairline">
      {icon ? (
        <span aria-hidden="true" className="inline-grid">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}

/** A small dot between two things on a line. */
export function Sep() {
  return <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-ink-4" />;
}
