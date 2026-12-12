import type { Job } from "@liberty/client";
import type { LedgerId, StreamRef } from "@liberty/domain";
import { Button, ChevronRightIcon } from "@liberty/ds";
import { useEffect } from "react";
import { registerMessageArtifacts } from "../../shell/reply-citations";
import { useOptionalSplit } from "../../shell/split-context";
import { FilePreviews } from "../../shell/widgets/file-previews";
import { useJobs } from "./runtime";
import { kindLabel } from "./view";

/** The finished jobs whose result was written into this ledger message, oldest first. Nothing is matched by words or time. */
export function boundJobs(jobs: readonly Job[], messageId: LedgerId): readonly Job[] {
  return jobs.filter((job) => job.status === "done" && job.result?.ledgerId === messageId).toSorted((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

const outputsOf = (jobs: readonly Job[]): readonly string[] => jobs.flatMap((job) => (job.result?.artifactId ? [job.result.artifactId] : []));

/** Under the reply a background job wrote: the files it made for you, and the way into the run. */
export function JobReceipt({ messageId }: { readonly messageId: LedgerId; readonly stream: StreamRef }) {
  const { snapshot } = useJobs();
  const split = useOptionalSplit();
  const jobs = boundJobs(snapshot.jobs, messageId);
  const outputs = outputsOf(jobs);
  const outputKey = outputs.join("|");

  // The reply's [n] citations number the sources of the file it came with.
  useEffect(() => {
    registerMessageArtifacts(messageId, outputKey === "" ? [] : outputKey.split("|"));
  }, [messageId, outputKey]);

  if (jobs.length === 0) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      {outputs.length > 0 ? (
        <div className="w-full">
          <FilePreviews artifactIds={outputs} />
        </div>
      ) : null}
      <div className="-ms-2.5 flex flex-wrap items-center gap-2">
        {jobs.map((job) => (
          <Button
            key={job.id}
            variant="ghost"
            size="xs"
            aria-label={`View run: ${kindLabel(job.kind).toLowerCase()}`}
            onClick={() => {
              split.openSplitTab({ kind: "job", id: job.id }, kindLabel(job.kind));
            }}
          >
            View run
            <ChevronRightIcon size={14} aria-hidden="true" />
          </Button>
        ))}
      </div>
    </div>
  );
}
