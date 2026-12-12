import type { Job } from "@liberty/client";
import type { LedgerId, StreamRef } from "@liberty/domain";
import { Button, ChevronRightIcon, Row, Rows } from "@liberty/ds";
import { useState } from "react";
import { CitationNumber, useArtifactCitations, useOpenCitation } from "../../shell/reply-citations";
import { useOptionalSplit } from "../../shell/split-context";
import { FilePreviews } from "../../shell/widgets/file-previews";
import { useJobs } from "./runtime";
import { kindLabel } from "./view";

/** The finished jobs whose result was written into this ledger message, oldest first. Nothing is matched by words or time. */
export function boundJobs(jobs: readonly Job[], messageId: LedgerId): readonly Job[] {
  return jobs.filter((job) => job.status === "done" && job.result?.ledgerId === messageId).toSorted((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

const outputsOf = (jobs: readonly Job[]): readonly string[] => jobs.flatMap((job) => (job.result?.artifactId ? [job.result.artifactId] : []));

const SOURCES_SHOWN = 4;

/** The pages a research output was read from, numbered as its text marks them. Drawn here only: none of it enters the conversation. */
function ReceiptSources({ artifactId }: { readonly artifactId: string }) {
  const citations = useArtifactCitations(artifactId);
  const open = useOpenCitation();
  const [all, setAll] = useState(false);
  if (citations.length === 0) return null;
  const shown = all ? citations : citations.slice(0, SOURCES_SHOWN);
  return (
    <section className="flex w-full min-w-0 flex-col items-start gap-1">
      <p className="text-subhead text-ink">Sources</p>
      <Rows label="Sources" className="w-full">
        {shown.map((citation) => (
          <Row
            key={citation.sourceIndex}
            leading={<CitationNumber index={citation.index} />}
            title={
              <span title={citation.title}>
                <span className="sr-only">{`Source ${String(citation.index)}: `}</span>
                {citation.title}
              </span>
            }
            onPress={() => {
              open(citation);
            }}
          />
        ))}
      </Rows>
      {citations.length > SOURCES_SHOWN ? (
        <Button
          variant="text"
          size="xs"
          className="-ms-2.5"
          aria-expanded={all}
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? "Show fewer sources" : `Show all ${String(citations.length)} sources`}
        </Button>
      ) : null}
    </section>
  );
}

/** Under the reply a background job wrote: the files it made for you, what research read, and the way into the run. */
export function JobReceipt({ messageId }: { readonly messageId: LedgerId; readonly stream: StreamRef }) {
  const { snapshot } = useJobs();
  const split = useOptionalSplit();
  const jobs = boundJobs(snapshot.jobs, messageId);
  const outputs = outputsOf(jobs);
  const researched = outputsOf(jobs.filter((job) => job.kind === "research"));

  if (jobs.length === 0) return null;
  return (
    <div className="flex flex-col items-start gap-3">
      {outputs.length > 0 ? (
        <div className="w-full">
          <FilePreviews artifactIds={outputs} />
        </div>
      ) : null}
      {researched.map((artifactId) => (
        <ReceiptSources key={artifactId} artifactId={artifactId} />
      ))}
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
