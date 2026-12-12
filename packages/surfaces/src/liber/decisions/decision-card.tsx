import { Button, CheckIcon, ClockIcon, PermissionCard, PermissionReceipt, RefreshIcon, ShieldAlertIcon, XIcon } from "@liberty/ds";
import type { PermissionReceiptTone } from "@liberty/ds";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Attribution, PermissionEditor, Why, previewFields, safeUrl } from "./permission-fields";
import type { DecisionWire, GrantChoice } from "./types";
import { canGrantNote, consequenceWords, expiryWords, originWords, receiptWords, stageNote } from "./words";

export interface DecisionCardProps {
  readonly decision: DecisionWire;
  readonly busy: boolean;
  readonly now: number;
  /** A card inside a conversation: one line once answered, and never a standing permission. */
  readonly inline?: boolean;
  /** What the server said about the last thing pressed here, when it was not a plain success. */
  readonly note?: string | null;
  readonly onApprove: (grant?: GrantChoice) => void;
  readonly onDeny: () => void;
  /** Resolves false when nothing was saved, so the words stay in the editor. */
  readonly onEdit: (changes: Readonly<Record<string, string>>, hash: string) => void | Promise<boolean>;
  readonly onRetry: () => void;
  readonly onVerify: () => void;
}

const DAYS = [7, 30, 90] as const;
const USES = [5, 25] as const;

function Choices({ label, values, current, suffix, onPick }: { label: string; values: readonly number[]; current: number; suffix: string; onPick: (n: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="min-w-12 text-caption text-ink-3">{label}</span>
      {values.map((value) => (
        <Button
          key={value}
          size="xs"
          variant={current === value ? "primary" : "secondary"}
          aria-pressed={current === value}
          onClick={() => {
            onPick(value);
          }}
        >
          {`${String(value)} ${suffix}`}
        </Button>
      ))}
    </div>
  );
}

type Mode = { readonly at: "view" } | { readonly at: "edit"; readonly hash: string } | { readonly at: "remember" };

function PendingCard(props: DecisionCardProps) {
  const { decision, busy, now, inline = false, note = null } = props;
  const [mode, setMode] = useState<Mode>({ at: "view" });
  const [days, setDays] = useState<number>(30);
  const [uses, setUses] = useState<number>(5);
  const formId = useId();
  const a = decision.actions;
  const editable = decision.preview.fields.filter((f) => f.editable);
  const stage = stageNote(decision);
  const expiresSoon = Date.parse(decision.expiresAt) - now < 3_600_000;
  const view = () => {
    setMode({ at: "view" });
  };

  const save = (hash: string, changes: Readonly<Record<string, string>>) => {
    if (Object.keys(changes).length === 0) return view();
    const saved = props.onEdit(changes, hash);
    if (saved === undefined) return view();
    void saved.then((ok) => {
      if (ok) view();
    });
  };

  let question = `${decision.preview.title}?`;
  let fields = previewFields(decision);
  let details: ReactNode;
  let actions: ReactNode;
  if (mode.at === "edit") {
    question = `Edit before allowing: ${decision.preview.title}`;
    fields = [];
    details = <PermissionEditor id={formId} fields={editable} onSave={(changes) => save(mode.hash, changes)} />;
    actions = (
      <>
        <Button type="submit" form={formId} variant="primary" loading={busy}>
          Save changes
        </Button>
        <Button disabled={busy} onClick={view}>
          Cancel
        </Button>
      </>
    );
  } else {
    details = (
      <div className="grid gap-2">
        <p className="text-caption wrap-break-word text-ink-3">{decision.preview.destination}</p>
        <Why decision={decision} />
        {inline ? null : <p className="text-caption text-ink-3">{originWords(decision.origin)}</p>}
        {!inline || expiresSoon ? <p className="text-caption text-ink-3 tabular-nums">{expiryWords(decision.expiresAt, now)}</p> : null}
      </div>
    );
    if (mode.at === "remember") {
      details = (
        <div role="group" aria-label="Standing permission" className="grid gap-2.5 rounded-row bg-sunken p-3">
          <p className="text-body-sm text-ink">Also allow this again for the same target, without asking.</p>
          <p className="text-caption text-ink-3">{canGrantNote}</p>
          <Choices label="For" values={DAYS} current={days} suffix="days" onPick={setDays} />
          <Choices label="Up to" values={USES} current={uses} suffix="uses" onPick={setUses} />
        </div>
      );
      actions = (
        <>
          <Button
            variant="primary"
            icon={<CheckIcon />}
            disabled={busy}
            onClick={() => {
              view();
              props.onApprove({ days, maxUses: uses });
            }}
          >
            Allow and remember
          </Button>
          <Button disabled={busy} onClick={view}>
            Back
          </Button>
        </>
      );
    } else {
      actions = (
        <>
          {a.approve ? (
            <Button variant="primary" disabled={busy} onClick={() => props.onApprove()}>
              Allow
            </Button>
          ) : null}
          {a.deny ? (
            <Button disabled={busy} onClick={props.onDeny}>
              Skip
            </Button>
          ) : null}
          {a.edit && editable.length > 0 ? (
            <Button
              disabled={busy}
              onClick={() => {
                setMode({ at: "edit", hash: decision.hash });
              }}
            >
              Edit
            </Button>
          ) : null}
          {!inline && a.grant && decision.risk === "standard" ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setMode({ at: "remember" });
              }}
            >
              Always allow this…
            </Button>
          ) : null}
        </>
      );
    }
  }

  return (
    <PermissionCard
      role="group"
      aria-label={decision.preview.title}
      question={question}
      consequence={consequenceWords(decision)}
      fields={fields}
      attribution={<Attribution account={decision.account} />}
      details={details}
      notice={
        note !== null || stage !== null ? (
          <div className="grid gap-1.5">
            {stage === null ? null : <p className="text-caption text-ink-3">{stage}</p>}
            {note === null ? null : (
              <p role="status" className="text-label text-attention-text">
                {note}
              </p>
            )}
          </div>
        ) : undefined
      }
      actions={actions}
      busy={busy}
    />
  );
}

interface ReceiptLook {
  readonly icon: ReactNode;
  readonly tone: PermissionReceiptTone;
}

function lookOf(decision: DecisionWire): ReceiptLook {
  switch (decision.state.key) {
    case "done":
    case "existing":
      return { icon: <CheckIcon />, tone: "accent" };
    case "queued":
    case "sending":
    case "awaiting_review":
    case "provider_pending":
      return { icon: <ClockIcon />, tone: "neutral" };
    case "needs_verification":
    case "not_applied":
    case "failed":
      return { icon: <ShieldAlertIcon />, tone: "danger" };
    default:
      return { icon: <XIcon />, tone: "neutral" };
  }
}

/** What a settled request still says under its line, on the Activity page. */
function Provenance({ decision }: { readonly decision: DecisionWire }) {
  const link = safeUrl(decision.receipt?.remoteUrl);
  const stage = stageNote(decision);
  const lines = [...new Set([decision.state.detail, decision.failure?.message, decision.receipt?.summary].filter((l): l is string => typeof l === "string" && l !== ""))];
  return (
    <div className="mt-1.5 grid gap-1 ps-4 text-caption text-ink-3">
      <p>{`${decision.preview.title} · ${decision.account.label} · ${originWords(decision.origin)}`}</p>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {stage === null ? null : <p>{stage}</p>}
      {decision.receipt?.remoteId ? <p>Receipt {decision.receipt.remoteId}</p> : null}
      {link === null ? null : (
        <a className="justify-self-start underline underline-offset-2" href={link} target="_blank" rel="noopener noreferrer">
          Open at the destination
        </a>
      )}
    </div>
  );
}

function SettledCard({ decision, busy, inline = false, note = null, onDeny, onRetry, onVerify }: DecisionCardProps) {
  const a = decision.actions;
  const look = lookOf(decision);
  const link = safeUrl(decision.receipt?.remoteUrl);
  const buttons = [
    a.verify ? (
      <Button key="verify" size="xs" icon={<RefreshIcon />} disabled={busy} onClick={onVerify}>
        Check now
      </Button>
    ) : null,
    a.retry ? (
      <Button key="retry" size="xs" icon={<RefreshIcon />} disabled={busy} onClick={onRetry}>
        Try again
      </Button>
    ) : null,
    a.deny ? (
      <Button key="cancel" size="xs" variant="ghost" disabled={busy} onClick={onDeny}>
        Cancel
      </Button>
    ) : null,
    inline && link !== null ? (
      <Button key="view" asChild size="xs" variant="ghost">
        <a href={link} target="_blank" rel="noopener noreferrer">
          View
        </a>
      </Button>
    ) : null,
  ].filter((node) => node !== null);
  return (
    <div role="group" aria-label={decision.preview.title} aria-busy={busy || undefined} className="min-w-0">
      <PermissionReceipt
        maxWidth
        role="status"
        icon={look.icon}
        tone={look.tone}
        summary={receiptWords(decision)}
        {...(buttons.length > 0 ? { action: <div className="flex items-center gap-1.5">{buttons}</div> } : {})}
      />
      {note === null ? null : (
        <p role="status" className="mt-1.5 ps-4 text-caption text-attention-text">
          {note}
        </p>
      )}
      {inline ? null : <Provenance decision={decision} />}
    </div>
  );
}

/** One request to act outside Liberty: the approval card while it waits, then one line saying what the server saw happen. */
export function DecisionCard(props: DecisionCardProps): ReactNode {
  return props.decision.status === "pending" ? <PendingCard {...props} /> : <SettledCard {...props} />;
}
