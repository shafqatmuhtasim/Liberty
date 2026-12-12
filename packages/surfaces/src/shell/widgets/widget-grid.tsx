import { Button, Card, cn } from "@liberty/ds";
import type { ReactNode } from "react";

export type WidgetGridVariant = "habits" | "metrics" | "files";

const GRID_COLUMNS: Readonly<Record<WidgetGridVariant, string>> = {
  habits: "grid grid-cols-3 gap-3 @max-widget-three:grid-cols-1",
  metrics: "grid grid-cols-2 gap-3 @max-widget-two:grid-cols-1",
  files: "grid grid-cols-2 gap-3 @max-widget-two:grid-cols-1",
};

export interface WidgetGridProps {
  readonly variant: WidgetGridVariant;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * Container-query responsive widget grid matching Liber v4:
 * 3 columns above 520px for habits, 2 columns above 400px for metrics/files, collapsing to 1 column narrower.
 */
export function WidgetGrid({ variant, className, children }: WidgetGridProps) {
  return (
    <div className={cn("arrive @container", className)}>
      <div className={GRID_COLUMNS[variant]}>{children}</div>
    </div>
  );
}

export interface WidgetCardProps {
  readonly title: string;
  readonly lead?: ReactNode;
  readonly meta?: ReactNode;
  readonly action?: ReactNode;
  readonly children?: ReactNode;
}

/**
 * One flat raised container with a hairline card elevation, optional leading mark/ring, quiet subtitle,
 * and trailing jump or tally. Nothing nests a card inside another card.
 */
export function WidgetCard({ title, lead, meta, action, children }: WidgetCardProps) {
  return (
    <div className="arrive @container">
      <Card variant="raised" padding="none" clip>
        <div className={cn("flex min-h-8 items-center gap-2.5 px-4.5 pt-3.5", children ? "pb-2.5" : "pb-3.5")}>
          {lead ? <span className="inline-grid shrink-0 place-items-center">{lead}</span> : null}
          <div className="min-w-0 flex-1">
            <h3 className="text-section text-pretty wrap-break-word text-ink">{title}</h3>
            {meta ? <p className="mt-0.5 text-caption text-pretty text-ink-3 tabular-nums">{meta}</p> : null}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-1">{action}</div> : null}
        </div>
        {children ? <div className="flex flex-col gap-3 px-4.5 pb-3.5">{children}</div> : null}
      </Card>
    </div>
  );
}

/** The jump from a card to the room or split tab it lives in. */
export function Jump({ label, onClick }: { readonly label: string; readonly onClick: () => void }) {
  return (
    <Button variant="ghost" size="xs" onClick={onClick} className="-me-1.5">
      {label}
    </Button>
  );
}

export function Quiet({ children }: { readonly children: ReactNode }) {
  return <p className="text-label text-pretty text-ink-3">{children}</p>;
}
