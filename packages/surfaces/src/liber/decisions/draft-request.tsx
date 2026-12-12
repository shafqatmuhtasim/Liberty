import { Button, Card, Field, SendIcon, Textarea } from "@liberty/ds";
import { useEffect, useRef, useState } from "react";
import type { CrmDraftPrefill, DraftForm } from "./prefill";
import { draftAccount, draftIssues, draftRequest, formOf } from "./prefill";
import type { ActionResult, DecisionWire, OfferedAccount, ProposeBody } from "./types";

export interface DraftRequestProps {
  readonly accounts: readonly OfferedAccount[];
  readonly prefill: CrmDraftPrefill | null;
  readonly onSubmit: (body: ProposeBody) => Promise<ActionResult<DecisionWire>>;
  /** Called once the request is stored, so the parent can clear what it handed in. */
  readonly onSubmitted: () => void;
  readonly onClose: () => void;
}

const newKey = (): string => `draft-${crypto.randomUUID()}`;

/** A CRM draft the owner writes or adjusts. Submitting only creates a pending request; nothing leaves Liberty yet. */
export function DraftRequest({ accounts, prefill, onSubmit, onSubmitted, onClose }: DraftRequestProps) {
  const [form, setForm] = useState<DraftForm>(() => formOf(prefill));
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [sending, setSending] = useState(false);
  const key = useRef(newKey());
  const account = draftAccount(accounts);

  useEffect(() => {
    setForm(formOf(prefill));
    setProblems([]);
    key.current = newKey();
  }, [prefill]);

  if (account === null) {
    return (
      <Card padding="md">
        <p className="text-body-sm text-ink-2">No CRM account is connected for drafts. Connect Zitemaker in Settings, then try again.</p>
        <Button className="mt-3" size="sm" onClick={onClose}>
          Close
        </Button>
      </Card>
    );
  }

  /** Any edit is new content, so it gets a new request key; only an untouched resubmit replays the old one. */
  const set = <K extends keyof DraftForm>(field: K, value: DraftForm[K]) => {
    key.current = newKey();
    setForm((f) => ({ ...f, [field]: value }));
  };

  async function submit() {
    const issues = draftIssues(form);
    setProblems(issues);
    if (issues.length > 0 || account === null || sending) return;
    setSending(true);
    const result = await onSubmit(draftRequest(form, account, key.current, prefill)).finally(() => setSending(false));
    if (result.ok) onSubmitted();
    else setProblems(result.issues.length > 0 ? result.issues : ["The request could not be saved. Nothing was sent."]);
  }

  return (
    <Card padding="md">
      <form
        className="grid gap-3"
        aria-label="Request a CRM draft"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h3 className="text-body font-medium text-ink">Draft for {prefill?.leadName ?? "a lead"}</h3>
        <p className="text-caption text-ink-3">This adds the draft to the review queue in {account.label}. You will see it here first and decide before it goes anywhere.</p>
        <Field label="Lead" placeholder="Lead ID" value={form.leadId} onChange={(e) => set("leadId", e.target.value)} />
        <div className="flex gap-2" role="group" aria-label="Type of email">
          <Button size="xs" variant={form.kind === "initial" ? "primary" : "secondary"} aria-pressed={form.kind === "initial"} onClick={() => set("kind", "initial")}>
            First email
          </Button>
          <Button size="xs" variant={form.kind === "follow_up" ? "primary" : "secondary"} aria-pressed={form.kind === "follow_up"} onClick={() => set("kind", "follow_up")}>
            Follow-up
          </Button>
        </div>
        <Field label="Subject" placeholder="Subject" value={form.subject} onChange={(e) => set("subject", e.target.value)} />
        <Textarea label="Email" rows={7} value={form.body} onChange={(e) => set("body", e.target.value)} />
        {problems.length === 0 ? null : (
          <ul role="alert" className="grid gap-0.5 text-body-sm text-danger-text">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Button type="submit" variant="primary" size="sm" icon={<SendIcon />} loading={sending}>
            Add for review
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
