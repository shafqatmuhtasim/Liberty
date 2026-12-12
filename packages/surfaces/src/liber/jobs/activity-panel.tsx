import type { Job } from "@liberty/client";
import type { StreamRef } from "@liberty/domain";
import { Button, Card, ClockIcon, CubeIcon, DocIcon, IconButton, JewelTile, PulseIcon, SearchIcon, Segmented, ToneTag, XIcon, cn } from "@liberty/ds";
import type { IconComponent, JewelTone } from "@liberty/ds";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { usePanelFocus } from "../../shell/context";
import { Empty, SectionHead, Sep } from "../../shell/parts";
import { useNow } from "../../shell/time";
import { Rows, Well } from "../parts";
import { JobActions, ProgressLine, ResultView, SteerForm } from "./job-parts";
import { useJobs } from "./runtime";
import { sameStream } from "./store";
import type { JobsSnapshot, JobsStore } from "./store";
import { useFocusJob, useMarkSeen } from "./use-focus";
import { STATUS_LABEL, STATUS_TAG_TONE, ago, kindLabel, needsSeen, partition, stepNote } from "./view";

const FINISHED_PAGE = 15;

const KIND_MARK: Readonly<Record<string, { readonly tone: JewelTone; readonly Icon: IconComponent }>> = {
  research: { tone: "blue", Icon: SearchIcon },
  artifact: { tone: "violet", Icon: DocIcon },
  pipeline: { tone: "teal", Icon: PulseIcon },
};
const OTHER_MARK = { tone: "teal", Icon: CubeIcon } as const;

const FILTERS = [
  { value: "all", label: "All" },
  { value: "working", label: "Working" },
  { value: "finished", label: "Finished" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];
const isFilter = (value: string): value is Filter => FILTERS.some((f) => f.value === value);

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
  const { tone, Icon } = KIND_MARK[job.kind] ?? OTHER_MARK;
  return (
    <div className="flex items-start gap-3">
      <JewelTile tone={tone} size="md">
        <Icon filled />
      </JewelTile>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-section text-ink">
          <span>{kindLabel(job.kind)}</span>
          <ToneTag size="xs" tone={STATUS_TAG_TONE[job.status]} dot>
            {STATUS_LABEL[job.status]}
          </ToneTag>
          {needsSeen(job) ? (
            <ToneTag size="xs" tone="terra">
              New
            </ToneTag>
          ) : null}
          {here ? <ToneTag size="xs">This chat</ToneTag> : null}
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
      className={cn("px-4 py-3.5", focused && "bg-sunken")}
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
    <Card variant="inset" padding="none" role="alert">
      <div className="flex items-center gap-2 py-1.5 ps-3.5 pe-1.5 text-label text-attention-text">
        <span className="min-w-0 flex-1 wrap-break-word">{text}</span>
        <IconButton label="Dismiss" icon={<XIcon />} onClick={onDismiss} />
      </div>
    </Card>
  );
}

function Notes({ snapshot, store }: { snapshot: JobsSnapshot; store: JobsStore }) {
  const behind = snapshot.link === "offline";
  return (
    <>
      {snapshot.notice ? <Notice text={snapshot.notice} onDismiss={store.dismissNotice} /> : null}
      {behind ? (
        <p role="status" className="text-caption text-ink-3">
          {snapshot.loaded ? "Reconnecting. What you see may be a little behind." : "Can’t reach Liberty. Trying again."}
        </p>
      ) : null}
    </>
  );
}

function Group({ title, jobs, children }: { title: string; jobs: readonly Job[]; children: (job: Job) => ReactNode }) {
  if (jobs.length === 0) return null;
  return (
    <div>
      <SectionHead title={title} />
      <Rows>{jobs.map(children)}</Rows>
    </div>
  );
}

function ShowEarlier({ hidden, onClick }: { hidden: number; onClick: () => void }) {
  if (hidden <= 0) return null;
  return (
    <div>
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

/** The chosen filter. A new link shows everything again, so the job it names is always on screen to be focused. */
function useFilter(focusId: string | null): readonly [Filter, (next: string) => void] {
  const [picked, setPicked] = useState<{ readonly filter: Filter; readonly at: string | null }>({ filter: "all", at: focusId });
  const filter = focusId !== null && picked.at !== focusId ? "all" : picked.filter;
  const pick = (next: string) => {
    if (isFilter(next)) setPicked({ filter: next, at: focusId });
  };
  return [filter, pick];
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
  const [filter, pickFilter] = useFilter(focusId);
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

  const shownWorking = filter === "finished" ? [] : working;
  const shownFinished = filter === "working" ? [] : more ? finished : finished.slice(0, FINISHED_PAGE);

  return (
    <section aria-label="Activity" className="flex w-full min-w-0 flex-col gap-4">
      <Notes snapshot={snapshot} store={store} />
      {snapshot.loaded && snapshot.jobs.length === 0 ? (
        <Empty icon={<ClockIcon />} title="Nothing running" line="Research, artifacts and pipelines you start in chat show up here while they work." />
      ) : null}
      {snapshot.jobs.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-label text-ink-3 tabular-nums">{`${String(working.length)} working · ${String(finished.length)} finished`}</p>
          <Segmented label="Show jobs" value={filter} options={FILTERS} onValueChange={pickFilter} />
        </div>
      ) : null}
      <Group title="Working" jobs={shownWorking}>
        {row}
      </Group>
      {filter === "working" && working.length === 0 && finished.length > 0 ? <Well>Nothing is working right now.</Well> : null}
      <Group title="Finished" jobs={shownFinished}>
        {row}
      </Group>
      {filter === "finished" && finished.length === 0 && working.length > 0 ? <Well>Nothing has finished yet.</Well> : null}
      {more || filter === "working" ? null : <ShowEarlier hidden={finished.length - FINISHED_PAGE} onClick={() => setMore(true)} />}
    </section>
  );
}
