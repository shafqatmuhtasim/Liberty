import { Button, Card, CheckIcon, ClockIcon, Field, JewelTile, LinkIcon, RefreshIcon, ShieldAlertIcon, ShieldIcon, Textarea, ToneTag, XIcon } from "@liberty/ds";
import { useState } from "react";
import type { ReactNode } from "react";
import type { DecisionWire, GrantChoice, PreviewField } from "./types";
import { canGrantNote, expiryWords, originWords, stageNote, toneOf } from "./words";

export interface DecisionCardProps {
  readonly decision: DecisionWire;
  readonly busy: boolean;
  readonly now: number;
  readonly onApprove: (grant?: GrantChoice) => void;
  readonly onDeny: () => void;
  readonly onEdit: (changes: Readonly<Record<string, string>>) => void;
  readonly onRetry: () => void;
  readonly onVerify: () => void;
}

const safeUrl = (url: string | null | undefined): string | null => (url !== null && url !== undefined && /^https?:\/\//i.test(url) ? url : null);

function Fields({ fields }: { readonly fields: readonly PreviewField[] }) {
  return (
    <dl className="mt-3 grid gap-2.5 rounded-row bg-sunken p-3">
      {fields.map((field) => (
        <div key={field.key} className="grid gap-0.5">
          <dt className="text-caption text-ink-3">{field.label}</dt>
          <dd className={field.multiline ? "text-body-sm whitespace-pre-wrap text-ink" : "text-body-sm text-ink break-words"}>{field.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Why({ decision }: { readonly decision: DecisionWire }) {
  const links = decision.evidence.filter((e) => e.label.trim() !== "");
  if (decision.reason === "" && links.length === 0) return null;
  return (
    <div className="mt-3 grid gap-1.5">
      {decision.reason === "" ? null : <p className="text-body-sm text-ink-2">{decision.reason}</p>}
      {links.length === 0 ? null : (
        <ul className="grid gap-1">
          {links.map((e, i) => {
            const url = safeUrl(e.url);
            return (
              <li key={`${e.label}-${String(i)}`} className="text-caption text-ink-2">
                {url === null ? e.label : (
                  <a className="inline-flex items-center gap-1 underline underline-offset-2" href={url} target="_blank" rel="noopener noreferrer">
                    <LinkIcon size={12} />
                    {e.label}
                  </a>
                )}
                {e.note ? ` · ${e.note}` : ""}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Outcome({ decision }: { readonly decision: DecisionWire }) {
  const link = safeUrl(decision.receipt?.remoteUrl);
  const lines = [decision.state.detail, decision.failure?.message, decision.receipt?.summary].filter((l): l is string => typeof l === "string" && l !== "");
  if (lines.length === 0 && decision.receipt === null) return null;
  return (
    <div className="mt-3 grid gap-1 text-body-sm text-ink-2" role="status">
      {[...new Set(lines)].map((line) => (
        <p key={line}>{line}</p>
      ))}
      {decision.receipt?.remoteId ? <p className="text-caption text-ink-3">Receipt {decision.receipt.remoteId}</p> : null}
      {link === null ? null : (
        <a className="text-caption underline underline-offset-2" href={link} target="_blank" rel="noopener noreferrer">
          Open at the destination
        </a>
      )}
    </div>
  );
}

function Editor({ fields, onSave, onCancel }: { readonly fields: readonly PreviewField[]; readonly onSave: (changes: Readonly<Record<string, string>>) => void; readonly onCancel: () => void }) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const changed = Object.fromEntries(fields.filter((f) => values[f.key] !== f.value).map((f) => [f.key, values[f.key] ?? ""]));
  const set = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }));
  return (
    <form
      className="mt-3 grid gap-3"
      aria-label="Edit before deciding"
      onSubmit={(event) => {
        event.preventDefault();
        if (Object.keys(changed).length > 0) onSave(changed);
        else onCancel();
      }}
    >
      {fields.map((f) =>
        f.multiline ? (
          <Textarea key={f.key} label={f.label} rows={6} value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />
        ) : (
          <div key={f.key} className="grid gap-1">
            <span className="text-caption text-ink-3">{f.label}</span>
            <Field label={f.label} value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />
          </div>
        ),
      )}
      <p className="text-caption text-ink-3">Saving makes a new version. Anything you approved earlier no longer applies to it.</p>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={Object.keys(changed).length === 0}>
          Save changes
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const DAYS = [7, 30, 90] as const;
const USES = [5, 25] as const;

function Remember({ onConfirm, onCancel }: { readonly onConfirm: (choice: GrantChoice) => void; readonly onCancel: () => void }) {
  const [days, setDays] = useState<number>(30);
  const [uses, setUses] = useState<number>(5);
  const pick = (label: string, value: number, current: number, set: (n: number) => void, suffix: string) => (
    <Button key={`${label}${String(value)}`} size="xs" variant={current === value ? "primary" : "secondary"} aria-pressed={current === value} onClick={() => set(value)}>
      {`${String(value)} ${suffix}`}
    </Button>
  );
  return (
    <div className="mt-3 grid gap-2.5 rounded-row bg-sunken p-3" role="group" aria-label="Standing permission">
      <p className="text-body-sm text-ink">Also allow this again for the same target, without asking.</p>
      <p className="text-caption text-ink-3">{canGrantNote}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-caption text-ink-3">For</span>
        {DAYS.map((d) => pick("days", d, days, setDays, "days"))}
        <span className="text-caption text-ink-3">up to</span>
        {USES.map((u) => pick("uses", u, uses, setUses, "uses"))}
      </div>
      <div className="flex gap-2">
        <Button variant="primary" size="sm" icon={<CheckIcon />} onClick={() => onConfirm({ days, maxUses: uses })}>
          Allow and remember
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Not now
        </Button>
      </div>
    </div>
  );
}

function Actions({ props, onEdit, onRemember }: { readonly props: DecisionCardProps; readonly onEdit: () => void; readonly onRemember: () => void }) {
  const { decision, busy } = props;
  const a = decision.actions;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {a.approve ? (
        <Button variant="primary" size="sm" icon={<CheckIcon />} disabled={busy} onClick={() => props.onApprove()}>
          Allow once
        </Button>
      ) : null}
      {a.edit ? (
        <Button size="sm" disabled={busy} onClick={onEdit}>
          Edit
        </Button>
      ) : null}
      {a.deny ? (
        <Button size="sm" icon={<XIcon />} disabled={busy} onClick={props.onDeny}>
          {a.approve ? "Deny" : "Cancel before it sends"}
        </Button>
      ) : null}
      {a.grant ? (
        <Button variant="ghost" size="sm" disabled={busy} onClick={onRemember}>
          Always allow this…
        </Button>
      ) : null}
      {a.retry ? (
        <Button size="sm" icon={<RefreshIcon />} disabled={busy} onClick={props.onRetry}>
          Try again
        </Button>
      ) : null}
      {a.verify ? (
        <Button size="sm" icon={<RefreshIcon />} disabled={busy} onClick={props.onVerify}>
          Check now
        </Button>
      ) : null}
    </div>
  );
}

function Heading({ decision, now }: { readonly decision: DecisionWire; readonly now: number }) {
  const waiting = decision.status === "pending";
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 items-start gap-3">
        <JewelTile tone={waiting ? "amber" : "teal"} size="md">
          <ShieldIcon filled />
        </JewelTile>
        <div className="min-w-0">
          <h3 className="text-section text-ink">{decision.preview.title}</h3>
          <p className="text-caption text-ink-3">{decision.account.label}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {decision.risk === "fresh" ? (
          <ToneTag icon={<ShieldAlertIcon />} tone="red">
            Needs you every time
          </ToneTag>
        ) : null}
        <ToneTag tone={toneOf(decision)}>{decision.state.label}</ToneTag>
        {waiting ? <ToneTag icon={<ClockIcon />}>{expiryWords(decision.expiresAt, now)}</ToneTag> : null}
      </div>
    </header>
  );
}

function Where({ decision }: { readonly decision: DecisionWire }) {
  const { recipients, destination } = decision.preview;
  return (
    <div className="mt-2.5 grid gap-0.5 text-body-sm text-ink-2">
      <p>{destination}</p>
      {recipients.length === 0 ? null : <p>To: {recipients.join(", ")}</p>}
    </div>
  );
}

export function DecisionCard(props: DecisionCardProps): ReactNode {
  const { decision } = props;
  const [mode, setMode] = useState<"view" | "edit" | "remember">("view");
  const note = stageNote(decision);
  const editable = decision.preview.fields.filter((f) => f.editable);
  return (
    <Card role="group" padding="md" aria-label={decision.preview.title} className="grid">
      <Heading decision={decision} now={props.now} />
      <Where decision={decision} />
      {note === null ? null : <p className="mt-2 text-caption text-ink-3">{note}</p>}
      {mode === "edit" ? (
        <Editor
          fields={editable}
          onCancel={() => setMode("view")}
          onSave={(changes) => {
            setMode("view");
            props.onEdit(changes);
          }}
        />
      ) : (
        <Fields fields={decision.preview.fields} />
      )}
      <Why decision={decision} />
      <p className="mt-3 text-caption text-ink-3">{originWords(decision.origin)}</p>
      <Outcome decision={decision} />
      {mode === "remember" ? (
        <Remember
          onCancel={() => setMode("view")}
          onConfirm={(choice) => {
            setMode("view");
            props.onApprove(choice);
          }}
        />
      ) : null}
      {mode === "view" ? <Actions props={props} onEdit={() => setMode("edit")} onRemember={() => setMode("remember")} /> : null}
    </Card>
  );
}
