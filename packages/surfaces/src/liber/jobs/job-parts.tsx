import type { Job } from "@liberty/client";
import { Button, DocIcon, Dot, ExternalIcon, SendIcon, StopIcon, RefreshIcon, Textarea, cn } from "@liberty/ds";
import { useState } from "react";
import type { FormEvent } from "react";
import { InertText } from "../../shell/inert-text";
import { reportTitle } from "./job-completions";
import { libraryHref, sourceLinks } from "./links";
import { MAX_JOB_TEXT } from "./store";
import type { JobsStore } from "./store";
import { STATUS_LABEL, canRetry, canSteer, canStop, toneOf } from "./view";
import type { JobTone } from "./view";

/** The small pieces a job is drawn from. Everything a job's steps wrote goes on screen through `InertText` only. */

const DOT: Readonly<Record<Exclude<JobTone, "quiet">, "live" | "accent" | "positive" | "attention">> = {
  live: "live",
  accent: "accent",
  positive: "positive",
  attention: "attention",
};

export function JobDot({ job }: { job: Pick<Job, "status" | "seen"> }) {
  const tone = toneOf(job);
  if (tone === "quiet") return <span aria-hidden="true" className="inline-block size-1.75 shrink-0 rounded-full bg-ink-4" />;
  return <Dot variant={DOT[tone]} label={STATUS_LABEL[job.status]} />;
}

/** What the job last said it was doing, or why it failed. */
export function ProgressLine({ job }: { job: Job }) {
  if (job.error !== null && job.status === "failed") {
    return <InertText text={job.error} variant="line" source="Why it failed, from the job" className="mt-0.5 text-label text-attention-text" />;
  }
  return <InertText text={job.progress} variant="line" source="Progress, from the job" className="mt-0.5 text-label text-ink-2" />;
}

/** The hosts of web links in a result, as plain labels. The words around a link never become its label. */
export function Sources({ job }: { job: Job }) {
  const links = job.result ? sourceLinks(job.result.body) : [];
  if (links.length === 0) return null;
  return (
    <ul aria-label="Sources" className="mt-2 flex flex-wrap gap-1.5">
      {links.map((link) => (
        <li key={link.href} className="min-w-0">
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            referrerPolicy="no-referrer"
            translate="no"
            className="inline-flex h-6 max-w-full items-center gap-1 truncate rounded-tag bg-sunken px-2 text-caption text-ink-2 hover-fine:text-ink"
          >
            <span className="truncate">{link.host}</span>
            <ExternalIcon size={12} />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A finished job's words, quoted as outside content, with its sources and, when it saved one, a way to its output. */
export function ResultView({ job, inset = true, onOpenArtifact }: { job: Job; inset?: boolean; onOpenArtifact?: (artifactId: string, title: string) => void }) {
  const { result } = job;
  if (!result) return null;
  return (
    <div className={cn("mt-3", inset && "ps-10")}>
      <InertText text={result.title} variant="line" source="Title, from the job" className="text-label text-ink" />
      <div className="mt-1.5 max-h-72 overflow-y-auto rounded-row bg-sunken px-3 py-2.5 scrollbar-quiet">
        <InertText text={result.body} source="Written from outside content" variant="plain" />
      </div>
      <Sources job={job} />
      {result.artifactId ? (
        <p className="mt-2">
          {onOpenArtifact ? (
            <Button size="xs" variant="secondary" icon={<DocIcon size={14} />} onClick={() => onOpenArtifact(result.artifactId as string, reportTitle(job))}>
              Open document
            </Button>
          ) : (
            <Button asChild size="xs" variant="secondary" icon={<ExternalIcon size={14} />}>
              <a href={libraryHref(result.artifactId)}>Open in Library</a>
            </Button>
          )}
        </p>
      ) : null}
    </div>
  );
}

/** One note to a running job. It is sent with an id of its own, so a note sent twice by a flaky link counts once. */
export function SteerForm({
  busy,
  inset = true,
  onSend,
  onClose,
}: {
  busy: boolean;
  inset?: boolean;
  onSend: (text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const send = (event: FormEvent) => {
    event.preventDefault();
    void onSend(text).then((ok) => {
      if (ok) {
        setText("");
        onClose();
      }
    });
  };
  return (
    <form onSubmit={send} className={cn("mt-3 flex flex-col gap-2", inset && "ps-10")}>
      <Textarea
        label="Note for this job"
        hideLabel
        rows={2}
        autoGrow
        maxLength={MAX_JOB_TEXT}
        value={text}
        placeholder="Change direction, add a source, narrow it down"
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" size="xs" variant="primary" icon={<SendIcon size={14} />} loading={busy} disabled={text.trim() === ""}>
          Send note
        </Button>
        <Button size="xs" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export interface JobActionsProps {
  readonly job: Job;
  readonly store: JobsStore;
  readonly busy: boolean;
  readonly steering: boolean;
  readonly open: boolean;
  readonly inset?: boolean;
  readonly onSteer: () => void;
  /** Without it there is no result button, for a place that already shows the result. */
  readonly onToggle?: () => void;
}

/** Steer and Stop for working jobs, Retry for failed ones, and the result for finished ones. Stop is always an explicit press. */
export function JobActions({ job, store, busy, steering, open, inset = true, onSteer, onToggle }: JobActionsProps) {
  const buttons = [
    canSteer(job) ? (
      <Button key="steer" size="xs" variant="secondary" disabled={busy} aria-expanded={steering} onClick={onSteer}>
        Steer
      </Button>
    ) : null,
    canStop(job) ? (
      <Button key="stop" size="xs" variant="ghost" icon={<StopIcon size={14} />} disabled={busy} onClick={() => void store.stop(job.id)}>
        Stop
      </Button>
    ) : null,
    canRetry(job) ? (
      <Button key="retry" size="xs" variant="primary" icon={<RefreshIcon size={14} />} loading={busy} onClick={() => void store.retry(job.id)}>
        Retry
      </Button>
    ) : null,
    job.result && onToggle ? (
      <Button key="result" size="xs" variant="secondary" aria-expanded={open} onClick={onToggle}>
        {open ? "Hide result" : "View result"}
      </Button>
    ) : null,
  ].filter((node) => node !== null);
  if (buttons.length === 0) return null;
  return <div className={cn("mt-2 flex flex-wrap items-center gap-2", inset && "ps-10")}>{buttons}</div>;
}
