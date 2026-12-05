import type { ReactNode } from "react";

interface DocSectionProps {
  title: string;
  /** One short line, muted. */
  description?: string;
  children?: ReactNode;
}

/** A page section: a full-width hairline, 48px of air, an h2 and a short muted line, then the content. */
export function DocSection({ title, description, children }: DocSectionProps) {
  return (
    <section aria-label={title} className="flex flex-col gap-8 border-t border-line px-4 py-12 sm:px-12">
      <div className="flex flex-col gap-2">
        <h2 className="text-heading font-bold text-ink">{title}</h2>
        {description ? <p className="max-w-xl text-body-lg text-ink-3">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A small label over a group of specimens. */
export function Subhead({ children }: { children: ReactNode }) {
  return <h3 className="text-body font-bold text-ink">{children}</h3>;
}

/** An inline chip for a token or class name: small Geist on a soft fill. */
export function Chip({ children }: { children: ReactNode }) {
  return <code className="inline-block rounded-2xs bg-wash px-1.5 py-0.5 font-sans text-label font-medium text-ink-2 tabular-nums">{children}</code>;
}
