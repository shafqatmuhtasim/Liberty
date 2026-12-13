import type { Job, JobStatus } from "@liberty/client";
import type { Tone } from "@liberty/ds";
import { isActive } from "./store";

/** Words and small decisions for showing a job. Kept apart from the markup so they can be checked on their own. */

const KIND_LABEL: Readonly<Record<string, string>> = { research: "Research", artifact: "Artifact", pipeline: "Pipeline", script: "Script" };

/** A kind the app does not know shows as a generic name, never as the text the server sent. */
export const kindLabel = (kind: string): string => KIND_LABEL[kind] ?? "Background job";

export const STATUS_LABEL: Readonly<Record<JobStatus, string>> = {
  queued: "Queued",
  running: "Working",
  waiting_capacity: "Waiting for capacity",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
  forgotten: "Forgotten",
};

/** The pastel a state wears wherever it is written out. */
export const STATUS_TAG_TONE: Readonly<Record<JobStatus, Tone>> = {
  queued: "neutral",
  running: "terra",
  waiting_capacity: "amber",
  done: "emerald",
  failed: "red",
  stopped: "neutral",
  forgotten: "neutral",
};

export type JobTone = "live" | "accent" | "positive" | "attention" | "quiet";

export function toneOf(job: Pick<Job, "status" | "seen">): JobTone {
  switch (job.status) {
    case "running":
      return "live";
    case "queued":
    case "waiting_capacity":
      return "accent";
    case "done":
      return job.seen ? "positive" : "attention";
    case "failed":
      return "attention";
    default:
      return "quiet";
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5m ago", "3h ago", then the date. */
export function ago(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const gap = Math.max(0, now - at);
  if (gap < MINUTE) return "just now";
  if (gap < HOUR) return `${String(Math.floor(gap / MINUTE))}m ago`;
  if (gap < DAY) return `${String(Math.floor(gap / HOUR))}h ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** "in 5m" for a time still ahead, "soon" once it is due. */
export function until(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at) || at - now < MINUTE) return "soon";
  const gap = at - now;
  return gap < HOUR ? `in ${String(Math.ceil(gap / MINUTE))}m` : `in ${String(Math.ceil(gap / HOUR))}h`;
}

/** The small print under a job: how far it has got, and anything the person should know about its state. */
export function stepNote(job: Job, now: number): string {
  const parts: string[] = [];
  if (job.status === "waiting_capacity") parts.push(`next try ${until(job.runAfter, now)}`);
  else if (isActive(job) && job.stepsDone > 0) parts.push(`step ${String(job.stepsDone)}`);
  if (isActive(job) && job.checkpointRevision !== null && job.checkpointRevision < job.revision) parts.push("applying your note");
  if (isActive(job) && job.attempt > 1) parts.push(`attempt ${String(job.attempt)}`);
  return parts.join(" · ");
}

export const canSteer = (job: Pick<Job, "status">): boolean => isActive(job);
export const canStop = (job: Pick<Job, "status">): boolean => isActive(job);
/** A stopped job stays stopped; only one that failed can be asked to go again. */
export const canRetry = (job: Pick<Job, "status">): boolean => job.status === "failed";
export const hasResult = (job: Job): boolean => job.status === "done" && job.result !== null;
/** Finished, and its outcome not yet looked at. */
export const needsSeen = (job: Pick<Job, "status" | "seen">): boolean => (job.status === "done" || job.status === "failed") && !job.seen;

/** The jobs still to be marked seen: asked about on screen, unseen, and not already asked this visit. */
export function pendingSeen(jobs: readonly Job[], wanted: ReadonlySet<string>, asked: ReadonlySet<string>): readonly string[] {
  return jobs.filter((job) => wanted.has(job.id) && needsSeen(job) && !asked.has(job.id)).map((job) => job.id);
}

/** Working jobs first, then everything else, each newest first. */
export function partition(jobs: readonly Job[]): { readonly working: readonly Job[]; readonly finished: readonly Job[] } {
  return { working: jobs.filter(isActive), finished: jobs.filter((job) => !isActive(job)) };
}
