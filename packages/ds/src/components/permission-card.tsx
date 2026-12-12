import type { ComponentProps, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { cn } from "../lib/cn";
import { Card } from "./card";

export interface PermissionField {
  readonly key: string;
  readonly label: string;
  readonly value: ReactNode;
}

export interface PermissionCardProps extends Omit<ComponentProps<"div">, "children"> {
  question: string;
  consequence?: string;
  fields: readonly PermissionField[];
  attribution?: ReactNode;
  details?: ReactNode;
  notice?: ReactNode;
  actions: ReactNode;
  busy?: boolean;
  /** Constrain card width to the 560px permission measure (default true). */
  maxWidth?: boolean;
}

/**
 * Inline approval card for outside actions: medium headline question, quiet consequence line, sunken
 * hairline-divided field preview well with aligned labels, provider attribution, and wrapped action bar.
 */
export function PermissionCard({
  question,
  consequence,
  fields,
  attribution,
  details,
  notice,
  actions,
  busy = false,
  maxWidth = true,
  className,
  ...props
}: PermissionCardProps) {
  return (
    <div
      aria-busy={busy || undefined}
      className={cn("arrive min-w-0", maxWidth && "max-w-(--container-permission)", className)}
      {...props}
    >
      <Card variant="raised" padding="none">
        <div className={cn("px-5 pt-5 pb-4.5", busy && "opacity-75")}>
          <h4 className="text-lead text-ink">{question}</h4>
          {consequence ? <p className="mt-0.5 text-body-sm text-ink-3">{consequence}</p> : null}

          {fields.length > 0 ? (
            <dl className="mt-4 mb-3.5 divide-y divide-line rounded-sm bg-sunken px-4 py-1.5 shadow-hairline">
              {fields.map((field) => (
                <div key={field.key} className="grid grid-cols-[var(--size-permission-label)_minmax(0,1fr)] gap-2 py-2 text-body-sm">
                  <dt className="text-ink-3">{field.label}</dt>
                  <dd className="m-0 min-w-0 break-words text-ink">{field.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {attribution ? <div className="flex items-center gap-2.25 text-body-sm text-ink-2">{attribution}</div> : null}
          {details ? <div className="mt-3">{details}</div> : null}
          {notice ? <div className="mt-3">{notice}</div> : null}
          <div className="mt-4.5 flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      </Card>
    </div>
  );
}

export type PermissionReceiptTone = "accent" | "neutral" | "danger";

export interface PermissionReceiptProps extends Omit<ComponentProps<"div">, "children"> {
  icon: ReactNode;
  tone?: PermissionReceiptTone;
  summary: string;
  action?: ReactNode;
  maxWidth?: boolean;
}

const RECEIPT_TONE: Readonly<Record<PermissionReceiptTone, string>> = {
  accent: "text-accent",
  neutral: "text-ink-3",
  danger: "text-danger-text",
};

/**
 * Single-line confirmation card shown after answering a PermissionCard (`Allow` or `Skip`).
 */
export function PermissionReceipt({
  icon,
  tone = "accent",
  summary,
  action,
  maxWidth = false,
  className,
  ...props
}: PermissionReceiptProps) {
  return (
    <div className={cn("arrive min-w-0", maxWidth && "max-w-(--container-permission)", className)} {...props}>
      <Card variant="raised" padding="none">
        <div className="flex min-h-11.5 items-center gap-2.5 px-4 py-2 text-body-sm">
          <IconScale size={18}>
            <span aria-hidden="true" className={cn("inline-flex shrink-0", RECEIPT_TONE[tone])}>
              {icon}
            </span>
          </IconScale>
          <span className="min-w-0 flex-1 text-ink">{summary}</span>
          {action ? <div className="ms-auto shrink-0">{action}</div> : null}
        </div>
      </Card>
    </div>
  );
}
