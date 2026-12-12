import type { Job } from "@liberty/client";
import type { StreamRef } from "@liberty/domain";
import { Button, Card, IconButton, StopIcon, XIcon } from "@liberty/ds";
import { InertText } from "../../shell/inert-text";
import { JobDot } from "./job-parts";
import { resultHref } from "./links";
import { useJobs } from "./runtime";
import { isActive, sameStream } from "./store";
import type { JobsStore } from "./store";
import { kindLabel, needsSeen } from "./view";

const MAX_WORKING = 3;
/** A finished job stays in the feed this long if nobody dismisses it. */
const RECENT_MS = 6 * 60 * 60 * 1000;

function WorkingRow({ job, store, busy }: { job: Job; store: JobsStore; busy: boolean }) {
  return (
    <li className="flex min-h-9 items-center gap-2.5">
      <JobDot job={job} />
      <span className="shrink-0 text-label text-ink">{kindLabel(job.kind)}</span>
      <InertText text={job.progress} variant="line" source="Progress, from the job" className="flex-1 text-label text-ink-3" />
      <IconButton label={`Stop ${kindLabel(job.kind).toLowerCase()}`} icon={<StopIcon />} disabled={busy} onClick={() => void store.stop(job.id)} />
    </li>
  );
}

function FinishedRow({ job, store, busy }: { job: Job; store: JobsStore; busy: boolean }) {
  const ready = job.status === "done";
  return (
    <li className="flex min-h-9 items-center gap-2.5">
      <JobDot job={job} />
      <span className="shrink-0 text-label text-ink">{ready ? `${kindLabel(job.kind)} ready` : `${kindLabel(job.kind)} failed`}</span>
      {ready && job.result ? <InertText text={job.result.title} variant="line" source="Title, from the job" className="flex-1 text-label text-ink-3" /> : <span className="flex-1" />}
      <Button asChild size="xs" variant="secondary">
        <a href={resultHref(job)}>{ready ? "Open" : "Details"}</a>
      </Button>
      <IconButton label="Dismiss" icon={<XIcon />} disabled={busy} onClick={() => void store.seen(job.id)} />
    </li>
  );
}

/** The newest finished job in this conversation that nobody has looked at yet, if it is still fresh. */
export function latestUnseen(jobs: readonly Job[], now: number): Job | null {
  const fresh = (job: Job) => needsSeen(job) && now - Date.parse(job.finishedAt ?? job.updatedAt) < RECENT_MS;
  return jobs.find(fresh) ?? null;
}

/**
 * Compact progress for the conversation you are in: what is still working, with a Stop, and the latest finished
 * job until you open or dismiss it. It draws nothing when there is nothing to say.
 */
export function JobFeed({ stream }: { stream: StreamRef }) {
  const { store, snapshot } = useJobs();
  const here = snapshot.jobs.filter((job) => sameStream(job.stream, stream));
  const working = here.filter(isActive);
  const recent = latestUnseen(here, Date.now());
  if (working.length === 0 && !recent) return null;
  return (
    <Card variant="inset" padding="none" role="status" aria-live="polite" aria-label="Background work">
      <ul className="divide-y divide-line px-3 py-1">
        {working.slice(0, MAX_WORKING).map((job) => (
          <WorkingRow key={job.id} job={job} store={store} busy={snapshot.busy.has(job.id)} />
        ))}
        {recent ? <FinishedRow key={recent.id} job={recent} store={store} busy={snapshot.busy.has(recent.id)} /> : null}
      </ul>
      {working.length > MAX_WORKING ? <p className="px-3 pb-1.5 text-caption text-ink-3">and {String(working.length - MAX_WORKING)} more working</p> : null}
    </Card>
  );
}
