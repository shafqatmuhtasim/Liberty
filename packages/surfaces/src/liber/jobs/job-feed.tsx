import type { Job } from "@liberty/client";
import type { LedgerId, StreamRef } from "@liberty/domain";
import { Button, Card, IconButton, StopIcon, XIcon } from "@liberty/ds";
import type { MouseEvent } from "react";
import { InertText } from "../../shell/inert-text";
import { useSplit } from "../../shell/split-context";
import type { SplitController } from "../../shell/split-context";
import { JobDot } from "./job-parts";
import { resultHref } from "./links";
import { useJobs } from "./runtime";
import { isActive, sameStream } from "./store";
import type { JobsStore } from "./store";
import { kindLabel, needsSeen } from "./view";

const MAX_WORKING = 3;
/** A finished job stays in the feed this long if nobody dismisses it. */
const RECENT_MS = 6 * 60 * 60 * 1000;

/** The Split View, or null where none is mounted and a link has to do the whole job. */
function useMountedSplit(): SplitController | null {
  try {
    return useSplit();
  } catch {
    return null;
  }
}

const openJob = (split: SplitController, job: Job) => {
  split.openSplitTab({ kind: "job", id: job.id }, kindLabel(job.kind));
};

/** A plain click stays in the conversation. A modified one keeps the link's own behaviour, out to Activity or Library. */
const isPlainClick = (event: MouseEvent): boolean => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

function WorkingRow({ job, store, busy, split }: { job: Job; store: JobsStore; busy: boolean; split: SplitController | null }) {
  const name = kindLabel(job.kind);
  return (
    <li className="flex min-h-9 items-center gap-2.5">
      <JobDot job={job} />
      {split ? (
        <Button
          variant="text"
          size="xs"
          className="-mx-2.5 shrink-0"
          onClick={() => {
            openJob(split, job);
          }}
        >
          <span className="text-label text-ink">{name}</span>
        </Button>
      ) : (
        <span className="shrink-0 text-label text-ink">{name}</span>
      )}
      <InertText text={job.progress} variant="line" source="Progress, from the job" className="flex-1 text-label text-ink-3" />
      <IconButton label={`Stop ${name.toLowerCase()}`} icon={<StopIcon />} disabled={busy} onClick={() => void store.stop(job.id)} />
    </li>
  );
}

function FinishedRow({ job, store, busy, split }: { job: Job; store: JobsStore; busy: boolean; split: SplitController | null }) {
  const ready = job.status === "done";
  const open = (event: MouseEvent) => {
    if (!split || !isPlainClick(event)) return;
    event.preventDefault();
    openJob(split, job);
  };
  return (
    <li className="flex min-h-9 items-center gap-2.5">
      <JobDot job={job} />
      <span className="shrink-0 text-label text-ink">{ready ? `${kindLabel(job.kind)} ready` : `${kindLabel(job.kind)} failed`}</span>
      {ready && job.result ? <InertText text={job.result.title} variant="line" source="Title, from the job" className="flex-1 text-label text-ink-3" /> : <span className="flex-1" />}
      <Button asChild size="xs" variant="secondary">
        <a href={resultHref(job)} onClick={open}>
          {ready ? "Open" : "Details"}
        </a>
      </Button>
      <IconButton label="Dismiss" icon={<XIcon />} disabled={busy} onClick={() => void store.seen(job.id)} />
    </li>
  );
}

const NO_RECEIPTS: ReadonlySet<LedgerId> = new Set();

/**
 * The newest finished job in this conversation that nobody has looked at yet, if it is still fresh. A done job whose
 * result was written into one of `receiptMessageIds` already has its receipt on screen, so it is passed over.
 */
export function latestUnseen(jobs: readonly Job[], now: number, receiptMessageIds: ReadonlySet<LedgerId> = NO_RECEIPTS): Job | null {
  const receipted = (job: Job) => job.status === "done" && job.result?.ledgerId !== undefined && receiptMessageIds.has(job.result.ledgerId);
  const fresh = (job: Job) => needsSeen(job) && !receipted(job) && now - Date.parse(job.finishedAt ?? job.updatedAt) < RECENT_MS;
  return jobs.find(fresh) ?? null;
}

/**
 * Compact progress for the conversation you are in: what is still working, with a Stop, and the latest finished
 * job until you open or dismiss it, unless its receipt is on screen. It draws nothing when there is nothing to say.
 */
export function JobFeed({ stream, receiptMessageIds }: { readonly stream: StreamRef; readonly receiptMessageIds?: ReadonlySet<LedgerId> }) {
  const { store, snapshot } = useJobs();
  const split = useMountedSplit();
  const here = snapshot.jobs.filter((job) => sameStream(job.stream, stream));
  const working = here.filter(isActive);
  const recent = latestUnseen(here, Date.now(), receiptMessageIds);
  if (working.length === 0 && !recent) return null;
  return (
    <Card variant="inset" padding="none" role="status" aria-live="polite" aria-label="Background work">
      <ul className="divide-y divide-line px-3 py-1">
        {working.slice(0, MAX_WORKING).map((job) => (
          <WorkingRow key={job.id} job={job} store={store} busy={snapshot.busy.has(job.id)} split={split} />
        ))}
        {recent ? <FinishedRow key={recent.id} job={recent} store={store} busy={snapshot.busy.has(recent.id)} split={split} /> : null}
      </ul>
      {working.length > MAX_WORKING ? <p className="px-3 pb-1.5 text-caption text-ink-3">and {String(working.length - MAX_WORKING)} more working</p> : null}
    </Card>
  );
}
