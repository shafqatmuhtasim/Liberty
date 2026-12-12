import type { Job } from "@liberty/client";
import { unsealExternalText } from "@liberty/domain";
import { useEffect, useSyncExternalStore } from "react";
import { useOptionalShell } from "../../shell/context";
import { streamKey } from "../../shell/conversation";
import { useOptionalSplit } from "../../shell/split-context";
import { useJobsStore } from "./runtime";

/**
 * Work started from this browser tab whose report should open beside the chat when it lands. Held in memory only:
 * a reload, another device or an older job never opens anything by itself.
 */
let tracked: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => tracked;

function replace(next: ReadonlyMap<string, string>): void {
  tracked = next;
  for (const listener of listeners) listener();
}

/** `_clientMessageId` is accepted so a caller can pass what it sent; the job id is what is followed. */
export function registerAutoOpenJob(jobId: string, conversation: string, _clientMessageId?: string): void {
  replace(new Map(tracked).set(jobId, conversation));
}

export function forgetAutoOpenJobs(): void {
  replace(new Map());
}

const TITLE_LENGTH = 60;

export function reportTitle(job: Pick<Job, "result">): string {
  const words = job.result ? unsealExternalText(job.result.title).replace(/\s+/g, " ").trim() : "";
  return words === "" ? "Report" : words.slice(0, TITLE_LENGTH);
}

export interface Completion {
  /** Jobs that have ended, one way or another, and are followed no longer. */
  readonly finished: readonly string[];
  /** Saved reports to open now: only from the conversation on screen. */
  readonly open: readonly { readonly artifactId: string; readonly title: string }[];
}

/** What to do about the followed jobs, given the list as it is now. `here` is the conversation on screen, or null. */
export function completions(followed: ReadonlyMap<string, string>, jobs: readonly Job[], here: string | null): Completion {
  const finished: string[] = [];
  const open: { artifactId: string; title: string }[] = [];
  for (const [jobId, conversation] of followed) {
    const job = jobs.find((each) => each.id === jobId);
    if (!job || (job.status !== "done" && job.status !== "failed" && job.status !== "stopped" && job.status !== "forgotten")) continue;
    finished.push(jobId);
    const artifactId = job.status === "done" ? job.result?.artifactId : null;
    if (artifactId && conversation === here) open.push({ artifactId, title: reportTitle(job) });
  }
  return { finished, open };
}

/** Follows the server only while something is being waited for. */
export function JobCompletionWatcher() {
  const store = useJobsStore();
  const followed = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { jobs } = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const shell = useOptionalShell();
  const split = useOptionalSplit();
  const waiting = followed.size > 0;
  const here = shell && shell.room === "liber" && shell.focus.panel === null ? streamKey(shell.stream) : null;
  const openSplitTab = split?.openSplitTab;

  useEffect(() => (waiting ? store.open() : undefined), [store, waiting]);
  useEffect(() => {
    const { finished, open } = completions(followed, jobs, here);
    if (finished.length === 0) return;
    const rest = new Map(followed);
    for (const id of finished) rest.delete(id);
    replace(rest);
    for (const report of open) openSplitTab?.({ kind: "artifact", id: report.artifactId }, report.title);
  }, [followed, jobs, here, openSplitTab]);

  return null;
}
