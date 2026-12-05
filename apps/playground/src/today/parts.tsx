import { cn } from "@liberty/ds";
import type { ComponentProps, ReactNode } from "react";

/** The head of a section: its name, and at the end a note or an action. */
export function SectionHead({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-2.5 flex min-h-7 items-center justify-between gap-3", className)}>
      <h2 className="text-body-sm font-strong">{title}</h2>
      {children}
    </div>
  );
}

/** The small grey title of a panel. */
export function PanelTitle(props: ComponentProps<"h2">) {
  return <h2 className="mb-2.5 text-label font-medium text-ink-3" {...props} />;
}
