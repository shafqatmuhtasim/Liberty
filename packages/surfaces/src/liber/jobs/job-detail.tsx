import { Button } from "@liberty/ds";
import { useEffect, useState } from "react";
import { useNow } from "../../shell/time";
import { JobActions, JobDot, ProgressLine, ResultView, Sources, SteerForm } from "./job-parts";
import { useJobs } from "./runtime";
import { STATUS_LABEL, ago, canSteer, kindLabel, needsSeen, stepNote } from "./view";

/** One job on its own, such as in the side panel: where it has got to, what it found, and the ways to redirect it. */
export function JobDetail({ id, onOpenArtifact }: { readonly id: string; readonly onOpenArtifact?: (artifactId: string, title: string) => void }) {
  const { store, snapshot } = useJobs();
  const now = useNow(30_000);
  const [steering, setSteering] = useState(false);
  const job = snapshot.jobs.find((each) => each.id === id);
  const unseen = job !== undefined && needsSeen(job);

  useEffect(() => {
    void store.load(id);
  }, [store, id]);
  useEffect(() => {
    if (unseen) void store.seen(id);
  }, [store, id, unseen]);

  if (!job) {
    return (
      <p role="status" className="p-5 text-label text-ink-3">
        {snapshot.loaded || snapshot.link === "offline" ? "This job can’t be shown right now." : "Loading the job…"}
      </p>
    );
  }
  const busy = snapshot.busy.has(job.id);
  const note = stepNote(job, now);
  return (
    <div className="flex min-w-0 flex-col p-5">
      <div className="flex items-center gap-2 text-label text-ink-3">
        <JobDot job={job} />
        <span className="min-w-0 wrap-break-word tabular-nums">
          {[kindLabel(job.kind), STATUS_LABEL[job.status], ago(job.updatedAt, now), note].filter((part) => part !== "").join(" · ")}
        </span>
      </div>
      <ProgressLine job={job} />
      {snapshot.link === "offline" ? (
        <p role="status" className="mt-2 text-caption text-attention-text">
          Can’t reach the server. This is the last update.
        </p>
      ) : null}
      {snapshot.notice === null ? null : (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-caption text-attention-text">
          {snapshot.notice}
          <Button size="xs" variant="ghost" onClick={store.dismissNotice}>
            Dismiss
          </Button>
        </p>
      )}
      <JobActions job={job} store={store} busy={busy} inset={false} steering={steering} open onSteer={() => setSteering((held) => !held)} />
      {steering && canSteer(job) ? <SteerForm busy={busy} inset={false} onSend={(text) => store.steer(job.id, text)} onClose={() => setSteering(false)} /> : null}
      {job.result ? <ResultView job={job} inset={false} {...(onOpenArtifact ? { onOpenArtifact } : {})} /> : <Sources job={job} />}
    </div>
  );
}
