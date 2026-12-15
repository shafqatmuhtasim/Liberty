import { Button, Field, Textarea, ToneTag } from "@liberty/ds";
import type { Tone } from "@liberty/ds";
import { useEffect, useId, useState } from "react";
import { useOptionalSplit } from "../../shell/split-context";
import { request, useAction } from "./api";
import { ago, draftError, formatWhen } from "./logic";
import type { Briefing, ReviewItem } from "./wire";

const KIND_NAME = { lead_due: "Follow-up due", draft_waiting: "Drafts waiting", call_booked: "Call booked", source_stale: "Source problem" } as const;
const KIND_TONE: Readonly<Record<ReviewItem["changeKind"], Tone>> = { lead_due: "amber", draft_waiting: "violet", call_booked: "blue", source_stale: "red" };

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
      <Textarea label="Draft message" rows={5} maxLength={10_000} value={body} onChange={(event) => setBody(event.target.value)} />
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
  if (fu.state === "forwarding") return <ToneTag size="xs">Handing on…</ToneTag>;
  return <span className="text-attention-text">{`Not handed on${fu.error ? `: ${fu.error}` : ""}`}</span>;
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
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-body-sm text-ink">{item.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
            <ToneTag size="xs" tone={KIND_TONE[item.changeKind]}>{KIND_NAME[item.changeKind]}</ToneTag>
            {item.sources.map((s) => (
              <ToneTag size="xs" key={`${s.kind}:${s.id}`}>{s.label}</ToneTag>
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
          <ToneTag tone={item.status === "resolved" ? "emerald" : "neutral"}>{item.status}</ToneTag>
        )}
      </div>
      {open && canFollowUp ? <FollowUpForm item={item} busy={busy} onSend={(draft) => void run(() => request("POST", `/api/v1/review-items/${item.id}/follow-up`, draft), "Handed on for your decision")} /> : null}
    </li>
  );
}

export function BriefingList({ briefings, reload }: { briefings: readonly Briefing[]; reload: () => Promise<void> }) {
  const split = useOptionalSplit();
  const { run } = useAction(reload);
  const now = Date.now();
  if (briefings.length === 0) return <p className="px-4 py-4 text-label text-ink-3">No briefings yet. One is written only when something changed.</p>;
  return (
    <ul className="divide-y divide-line">
      {briefings.slice(0, 5).map((b) => {
        const isRoutine = b.kind === "routine" || b.summary.routine === true;
        const heading = isRoutine ? b.summary.title ?? "Routine brief" : b.kind === "first" ? "First look" : "Briefing";
        const artifactId = b.summary.artifactId ?? null;
        return (
          <li key={b.id} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-section text-ink">
                  {heading} · {ago(b.createdAt, now)}
                </span>
                {isRoutine ? (
                  <ToneTag size="xs" tone="emerald">
                    {b.summary.llmCalls === 0 ? "$0 run" : "Routine"}
                  </ToneTag>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {artifactId ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => split.openSplitTab({ kind: "artifact", id: artifactId }, b.summary.title ?? "Briefing")}
                  >
                    Open brief
                  </Button>
                ) : null}
                {b.readAt === null ? (
                  <Button variant="ghost" size="xs" onClick={() => void run(() => request("POST", `/api/v1/briefings/${b.id}/read`, {}))}>
                    Mark read
                  </Button>
                ) : null}
              </div>
            </div>
            {b.summary.summary ? <p className="mt-1.5 text-label text-pretty text-ink-2">{b.summary.summary}</p> : null}
            {(b.summary.groups ?? []).length > 0 ? (
              <ul className="mt-1.5 flex flex-col gap-0.5 text-label text-ink-2">
                {(b.summary.groups ?? []).map((g) => (
                  <li key={g.kind}>
                    {g.label}: {g.items.map((i) => i.title).join(", ")}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
