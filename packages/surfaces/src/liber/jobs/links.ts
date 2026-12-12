import type { ExternalText } from "@liberty/domain";
import { unsealExternalText } from "@liberty/domain";
import type { Job } from "@liberty/client";

/**
 * Deep links into the Liber room, and the few links a result may offer. A notification and a result are both
 * written from outside, so nothing here follows a URL they hold except one the person presses, and only after it
 * passes the checks below.
 */

export interface JobLink {
  readonly panel: "activity" | "library" | null;
  readonly job: string | null;
  readonly thread: string | null;
  readonly artifact: string | null;
}

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const idOf = (value: string | null): string | null => (value !== null && ID.test(value) ? value : null);

/**
 * Reads `?room=liber&panel=activity&job=…&thread=…` or `&panel=library&artifact=…`: the part of a link that names a job
 * or an output. The shell reads the same link to open the panel and holds the result; this is for a link in hand.
 * Anything else is ignored.
 */
export function readJobLink(search: string): JobLink {
  const params = new URLSearchParams(search);
  const panel = params.get("panel");
  return {
    panel: panel === "activity" || panel === "library" ? panel : null,
    job: idOf(params.get("job")),
    thread: idOf(params.get("thread")),
    artifact: idOf(params.get("artifact")),
  };
}

/** Where a job lives in Activity. The same shape the server puts in a notification. */
export function activityHref(job: Pick<Job, "id" | "stream">): string {
  const params = new URLSearchParams({ room: "liber", panel: "activity", job: job.id });
  if (job.stream.stream === "thread") params.set("thread", job.stream.threadId);
  return `/?${params.toString()}`;
}

export function libraryHref(artifactId: string): string {
  return `/?${new URLSearchParams({ room: "liber", panel: "library", artifact: artifactId }).toString()}`;
}

/** A finished job opens its saved output when it has one, and its record in Activity when it does not. */
export function resultHref(job: Pick<Job, "id" | "stream" | "result">): string {
  const artifact = idOf(job.result?.artifactId ?? null);
  return artifact ? libraryHref(artifact) : activityHref(job);
}

export interface SourceLink {
  readonly href: string;
  /** What the person reads before pressing: the real host, in the form the browser will send it to. */
  readonly host: string;
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"'`\\^{}|[\]]+/gi;
const TRAILING = /[.,;:!?)\]}>]+$/;
const PRIVATE_V4 = /^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
const LOCAL_SUFFIX = /\.(?:local|localhost|internal|lan|home|corp|intranet)$/;

/** Public web hosts only: nothing on the person's own machine or network, which a pasted link could poke at. */
function isPublicHost(host: string): boolean {
  if (host === "localhost" || host.startsWith("[") || LOCAL_SUFFIX.test(host)) return false;
  if (/^\d+(?:\.\d+){3}$/.test(host)) return !PRIVATE_V4.test(host);
  return host.includes(".");
}

function asSource(raw: string): SourceLink | null {
  let url: URL;
  try {
    url = new URL(raw.replace(TRAILING, ""));
  } catch {
    return null;
  }
  const secure = url.protocol === "https:" || url.protocol === "http:";
  if (!secure || url.username !== "" || url.password !== "" || !isPublicHost(url.hostname)) return null;
  return { href: url.href, host: url.hostname };
}

/**
 * Web links found in a result's words, up to `limit`, each labelled by its host and never by words the result chose.
 * This opens sealed text only to put it on screen, as a row of plain hosts beside the inert words.
 */
export function sourceLinks(text: ExternalText, limit = 6): readonly SourceLink[] {
  const found = new Map<string, SourceLink>();
  for (const match of unsealExternalText(text).matchAll(URL_IN_TEXT)) {
    const link = asSource(match[0]);
    if (link && !found.has(link.href)) found.set(link.href, link);
    if (found.size >= limit) break;
  }
  return [...found.values()];
}
