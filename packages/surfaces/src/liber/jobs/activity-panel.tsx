import type { Job } from "@liberty/client";
import type { StreamRef } from "@liberty/domain";
import { Button, ClockIcon, IconButton, XIcon, cn } from "@liberty/ds";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { usePanelFocus } from "../../shell/context";
import { Empty, SectionHead, Sep, Tag } from "../../shell/parts";
import { useNow } from "../../shell/time";
import { JobActions, JobDot, ProgressLine, ResultView, SteerForm } from "./job-parts";
import { useJobs } from "./runtime";
import { sameStream } from "./store";
import type { JobsSnapshot, JobsStore } from "./store";
import { useFocusJob, useMarkSeen } from "./use-focus";
import { STATUS_LABEL, ago, kindLabel, needsSeen, partition, stepNote } from "./view";

const FINISHED_PAGE = 15;

interface RowProps {
  readonly job: Job;
  readonly store: JobsStore;
  readonly here: boolean;
  readonly now: number;
  readonly busy: boolean;
  readonly focused: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
}

function RowHead({ job, here, now }: { job: Job; here: boolean; now: number }) {
  const note = stepNote(job, now);
  return (
    <div className="flex items-start gap-3">
      <span className="mt-1.75 inline-grid w-2 place-items-center">
        <JobDot job={job} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-ink">
          <span>{kindLabel(job.kind)}</span>
          <span className="text-ink-3">{STATUS_LABEL[job.status]}</span>
          {needsSeen(job) ? <Tag tone="accent">New</Tag> : null}
          {here ? <Tag>This chat</Tag> : null}
        </p>
        <ProgressLine job={job} />
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.75 text-caption text-ink-3 tabular-nums">
          <span>{ago(job.updatedAt, now)}</span>
          {note ? (
            <>
              <Sep />
              <span>{note}</span>
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}

function JobRow({ job, store, here, now, busy, focused, open, onToggle }: RowProps) {
  const [steering, setSteering] = useState(false);
  return (
    <li
      id={`job-${job.id}`}
      data-status={job.status}
      aria-current={focused ? "true" : undefined}
      tabIndex={focused ? -1 : undefined}
      className={cn("border-t border-line py-3 ps-2 pe-1 first:border-t-0", focused && "rounded-xs bg-sunken")}
    >
      <RowHead job={job} here={here} now={now} />
      <JobActions job={job} store={store} busy={busy} steering={steering} open={open} onSteer={() => setSteering((on) => !on)} onToggle={onToggle} />
      {steering ? <SteerForm busy={busy} onSend={(text) => store.steer(job.id, text)} onClose={() => setSteering(false)} /> : null}
      {open ? <ResultView job={job} /> : null}
    </li>
  );
}

function Notice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div role="alert" className="mb-3 flex items-center gap-2 rounded-xs border border-line bg-sunken py-1.5 ps-3 pe-1 text-label text-attention-text">
      <span className="min-w-0 flex-1 wrap-break-word">{text}</span>
      <IconButton label="Dismiss" icon={<XIcon />} onClick={onDismiss} />
    </div>
  );
}

function Notes({ snapshot, store }: { snapshot: JobsSnapshot; store: JobsStore }) {
  const behind = snapshot.link === "offline";
  return (
    <>
      {snapshot.notice ? <Notice text={snapshot.notice} onDismiss={store.dismissNotice} /> : null}
      {behind ? (
        <p role="status" className="mb-3 text-caption text-ink-3">
          {snapshot.loaded ? "Reconnecting. What you see may be a little behind." : "Can’t reach Liberty. Trying again."}
        </p>
      ) : null}
    </>
  );
}

function Group({ title, jobs, className, children }: { title: string; jobs: readonly Job[]; className?: string; children: (job: Job) => ReactNode }) {
  if (jobs.length === 0) return null;
  return (
    <>
      <SectionHead title={title} {...(className ? { className } : {})} />
      <ul>{jobs.map(children)}</ul>
    </>
  );
}

function ShowEarlier({ hidden, onClick }: { hidden: number; onClick: () => void }) {
  if (hidden <= 0) return null;
  return (
    <div className="mt-2">
      <Button size="xs" variant="ghost" onClick={onClick}>
        Show {String(hidden)} earlier
      </Button>
    </div>
  );
}

/** Which results are open, and the toggle for one. A job a link points at is always open. */
function useOpened(focusId: string | null): { readonly open: ReadonlySet<string>; readonly toggle: (id: string) => void } {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const open = useMemo(() => (focusId ? new Set([...opened, focusId]) : opened), [opened, focusId]);
  const toggle = (id: string) =>
    setOpened((held) => {
      const next = new Set(held);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return { open, toggle };
}

/**
 * Every background job, working ones first, with their progress, what you can do about them and what they found.
 * A result opens on request (or when a notification points at it) and is marked seen then. Leaving this panel
 * never stops a job; Stop does.
 */
export function ActivityPanel({ stream }: { stream: StreamRef }) {
  const { store, snapshot } = useJobs();
  const { focus } = usePanelFocus();
  const now = useNow(30_000);
  const [more, setMore] = useState(false);
  const focusId = focus.panel === "activity" ? focus.job : null;
  const { open, toggle } = useOpened(focusId);
  const { working, finished } = useMemo(() => partition(snapshot.jobs), [snapshot.jobs]);

  useFocusJob(store, snapshot.jobs, snapshot.loaded, focusId);
  useMarkSeen(store, snapshot.jobs, open);

  const row = (job: Job) => (
    <JobRow
      key={job.id}
      job={job}
      store={store}
      here={sameStream(job.stream, stream)}
      now={now}
      busy={snapshot.busy.has(job.id)}
      focused={job.id === focusId}
      open={open.has(job.id)}
      onToggle={() => toggle(job.id)}
    />
  );

  return (
    <section aria-label="Activity" className="flex w-full max-w-room-narrow flex-col">
      <Notes snapshot={snapshot} store={store} />
      {snapshot.loaded && snapshot.jobs.length === 0 ? (
        <Empty icon={<ClockIcon />} title="Nothing running" line="Research, artifacts and pipelines you start in chat show up here while they work." />
      ) : null}
      <Group title="Working" jobs={working}>
        {row}
      </Group>
      <Group title="Finished" jobs={more ? finished : finished.slice(0, FINISHED_PAGE)} className="mt-5">
        {row}
      </Group>
      {more ? null : <ShowEarlier hidden={finished.length - FINISHED_PAGE} onClick={() => setMore(true)} />}
    </section>
  );
}
