import { Button, Field } from "@liberty/ds";
import { useEffect, useId, useState } from "react";
import { Tag } from "../../shell/parts";
import { request, useAction } from "./api";
import { ago, draftError, formatWhen } from "./logic";
import type { Briefing, ReviewItem } from "./wire";

const KIND_NAME = { lead_due: "Follow-up due", draft_waiting: "Drafts waiting", call_booked: "Call booked", source_stale: "Source problem" } as const;

function FollowUpForm({ item, busy, onSend }: { item: ReviewItem; busy: boolean; onSend: (draft: { subject: string; body: string }) => void }) {
  const id = useId();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const problem = draftError(subject, body);
  return (
    <form
      aria-label="Propose follow-up"
      className="mt-3 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (problem === null) onSend({ subject: subject.trim(), body: body.trim() });
      }}
    >
      <p className="text-caption text-ink-3">Write a draft or leave both fields blank for a starter. Review it in Activity before it goes to Zitemaker. You send the message yourself.</p>
      <label htmlFor={`${id}-subject`} className="text-caption text-ink-3">
        Subject
      </label>
      <Field id={`${id}-subject`} label="Draft subject" maxLength={200} value={subject} onChange={(event) => setSubject(event.target.value)} className="w-full" />
      <label htmlFor={`${id}-body`} className="text-caption text-ink-3">
        Message
      </label>
      <textarea
        id={`${id}-body`}
        aria-label="Draft message"
        rows={5}
        maxLength={10_000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        className="w-full resize-y rounded-control bg-sunken px-3 py-2 text-body text-ink outline-none"
      />
      {problem ? <p className="text-caption text-attention-text">{problem}</p> : null}
      <div>
        <Button type="submit" variant="primary" size="sm" loading={busy} disabled={problem !== null}>
          {item.followUp?.state === "failed" ? "Try again" : "Propose follow-up"}
        </Button>
      </div>
    </form>
  );
}

function FollowUpState({ item }: { item: ReviewItem }) {
  const fu = item.followUp;
  if (fu === null || fu.state === "pending") return null;
  if (fu.state === "forwarded") return <a className="text-body-sm text-accent-text underline" href="?room=liber&panel=activity">Review the draft in Activity</a>;
  if (fu.state === "forwarding") return <Tag>Handing on…</Tag>;
  return <Tag tone="attention">{`Not handed on${fu.error ? `: ${fu.error}` : ""}`}</Tag>;
}

/** One thing that needs a look: what it is, where it came from, and what the owner can do about it. */
export function ItemRow({ item, reload }: { item: ReviewItem; reload: () => Promise<void> }) {
  const { busy, run } = useAction(reload);
  const [open, setOpen] = useState(false);
  const canFollowUp = item.status === "open" && item.followUp !== null && item.followUp.state !== "forwarded";
  const toggle = () => setOpen((was) => !was);
  // On screen means seen: a pending alert for something already in front of the owner stays silent.
  useEffect(() => {
    if (item.readAt === null && item.status === "open") void request("POST", `/api/v1/review-items/${item.id}/read`).catch(() => undefined);
  }, [item.id, item.readAt, item.status]);
  return (
    <li className="border-t border-line px-5 py-3 max-sheet:px-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-body text-ink">{item.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
            <Tag tone={item.notify === "decision" ? "accent" : "plain"}>{KIND_NAME[item.changeKind]}</Tag>
            {item.sources.map((s) => (
              <Tag key={`${s.kind}:${s.id}`}>{s.label}</Tag>
            ))}
            <span>{formatWhen(item.createdAt)}</span>
            <FollowUpState item={item} />
          </span>
        </div>
        {item.status === "open" ? (
          <div className="flex shrink-0 gap-1.5">
            {canFollowUp ? (
              <Button variant="secondary" size="xs" aria-expanded={open} onClick={toggle}>
                {open ? "Hide" : "Follow up"}
              </Button>
            ) : null}
            <Button variant="secondary" size="xs" disabled={busy} onClick={() => void run(() => request("POST", `/api/v1/review-items/${item.id}/resolve`, {}), "Marked done")}>
              Done
            </Button>
            <Button variant="ghost" size="xs" disabled={busy} onClick={() => void run(() => request("POST", `/api/v1/review-items/${item.id}/dismiss`, {}), "Dismissed")}>
              Dismiss
            </Button>
          </div>
        ) : (
          <Tag>{item.status}</Tag>
        )}
      </div>
      {open && canFollowUp ? <FollowUpForm item={item} busy={busy} onSend={(draft) => void run(() => request("POST", `/api/v1/review-items/${item.id}/follow-up`, draft), "Handed on for your decision")} /> : null}
    </li>
  );
}

export function BriefingList({ briefings, reload }: { briefings: readonly Briefing[]; reload: () => Promise<void> }) {
  const { run } = useAction(reload);
  const now = Date.now();
  if (briefings.length === 0) return <p className="px-5 py-4 text-label text-ink-3">No briefings yet. One is written only when something changed.</p>;
  return (
    <ul>
      {briefings.slice(0, 5).map((b) => (
        <li key={b.id} className="border-t border-line px-5 py-3 max-sheet:px-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-body text-ink">{b.kind === "first" ? "First look" : "Briefing"} · {ago(b.createdAt, now)}</span>
            {b.readAt === null ? (
              <Button variant="ghost" size="xs" onClick={() => void run(() => request("POST", `/api/v1/briefings/${b.id}/read`, {}))}>
                Mark read
              </Button>
            ) : null}
          </div>
          <ul className="mt-1.5 flex flex-col gap-0.5 text-label text-ink-2">
            {(b.summary.groups ?? []).map((g) => (
              <li key={g.kind}>
                {g.label}: {g.items.map((i) => i.title).join(", ")}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
