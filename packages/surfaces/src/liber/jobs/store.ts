import { JobsRequestError } from "@liberty/client";
import type { Job, JobChanges, JobsClient, JobsLink, JobSubmission, JobWrite } from "@liberty/client";
import type { StreamRef } from "@liberty/domain";

/**
 * Background jobs as the screen sees them: one list kept fresh by the server's event stream, and the few things a
 * person can do to a job. Closing a panel or navigating away only stops listening; it never stops a job. A job
 * stops when the person presses Stop, and for no other reason.
 */

export type JobsFeedLink = "connecting" | JobsLink;

export interface JobsSnapshot {
  /** Most recently changed first. */
  readonly jobs: readonly Job[];
  readonly link: JobsFeedLink;
  /** The first answer has arrived, so an empty list really is empty. */
  readonly loaded: boolean;
  /** Jobs with an action in flight, so a button is never pressed twice. */
  readonly busy: ReadonlySet<string>;
  /** The last action that failed, in plain words. */
  readonly notice: string | null;
}

export interface JobsStore {
  subscribe(listener: () => void): () => void;
  snapshot(): JobsSnapshot;
  /** Starts following the server. Several screens may ask; the stream closes when the last one lets go. */
  open(): () => void;
  /** Throws when the job could not be accepted, after retrying what could be retried. */
  submit(request: JobSubmission): Promise<JobWrite>;
  steer(id: string, text: string): Promise<boolean>;
  stop(id: string): Promise<boolean>;
  retry(id: string): Promise<boolean>;
  seen(id: string): Promise<boolean>;
  /** Fetches a job the list does not hold yet, such as one a notification pointed at. */
  load(id: string): Promise<void>;
  dismissNotice(): void;
}

export interface JobsStoreOptions {
  /** Waits between attempts to send the same request again. Tests pass instant waits. */
  readonly sleep?: (ms: number) => Promise<void>;
  readonly newId?: () => string;
}

export const MAX_JOB_TEXT = 20_000;
const RETRY_WAITS_MS: readonly number[] = [400, 1200];

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const isActive = (job: Pick<Job, "status">): boolean => job.status === "queued" || job.status === "running" || job.status === "waiting_capacity";

/** Same conversation, whatever the Space it came from. */
export function sameStream(a: StreamRef, b: StreamRef): boolean {
  if (a.stream === "companion") return b.stream === "companion";
  if (a.stream === "space") return b.stream === "space" && a.spaceId === b.spaceId;
  return b.stream === "thread" && a.threadId === b.threadId;
}

/** The Space an output may be attached to, taken from the conversation the work was asked in. */
export function spaceOfStream(stream: StreamRef): string | null {
  if (stream.stream === "space") return stream.spaceId;
  return stream.stream === "thread" ? stream.spaceId : null;
}

const byRecent = (a: Job, b: Job): number => (a.updatedAt === b.updatedAt ? (a.id < b.id ? 1 : -1) : a.updatedAt < b.updatedAt ? 1 : -1);

/** Newer wins. The same moment replaces, so the later delivery is the one shown. */
function merged(jobs: ReadonlyMap<string, Job>, incoming: readonly Job[]): Map<string, Job> {
  const next = new Map(jobs);
  for (const job of incoming) {
    const held = next.get(job.id);
    if (!held || held.updatedAt <= job.updatedAt) next.set(job.id, job);
  }
  return next;
}

const failureWords = (error: unknown): string => (error instanceof JobsRequestError ? error.message : "Something went wrong. Try again.");

function checked(request: JobSubmission): void {
  const text = request.text.trim();
  if (text === "") throw new JobsRequestError("Say what you want done first.", 400);
  if (request.text.length > MAX_JOB_TEXT) throw new JobsRequestError(`That is too long. Keep it under ${String(MAX_JOB_TEXT)} characters.`, 400);
  if (request.clientMessageId.trim() === "") throw new JobsRequestError("This request has no id.", 400);
}

export function createJobsStore(client: JobsClient, options: JobsStoreOptions = {}): JobsStore {
  const sleep = options.sleep ?? wait;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const listeners = new Set<() => void>();
  let byId: ReadonlyMap<string, Job> = new Map();
  let state: JobsSnapshot = { jobs: [], link: "connecting", loaded: false, busy: new Set(), notice: null };
  let cursor = 0;
  let watchers = 0;
  let stopFollowing: (() => void) | null = null;

  const publish = (patch: Partial<JobsSnapshot>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const take = (incoming: readonly Job[]) => {
    byId = merged(byId, incoming);
    return [...byId.values()].sort(byRecent);
  };
  const absorb = (incoming: readonly Job[]) => publish({ jobs: take(incoming) });
  const onChanges = (changes: JobChanges) => {
    cursor = Math.max(cursor, changes.cursor);
    publish({ jobs: take(changes.jobs), loaded: true });
  };
  const onLink = (link: JobsLink) => publish({ link });

  /** Sends the same request again, with the same id, so a lost answer never becomes a second job. */
  async function sendAgain<T>(send: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await send();
      } catch (error) {
        const waitMs = RETRY_WAITS_MS[attempt];
        if (waitMs === undefined || !(error instanceof JobsRequestError && error.retryable)) throw error;
        await sleep(waitMs);
      }
    }
  }

  function working(id: string, on: boolean): void {
    const busy = new Set(state.busy);
    if (on) busy.add(id);
    else busy.delete(id);
    publish({ busy });
  }

  /**
   * Runs one action on one job. A failure becomes a notice, unless `quiet` (marking seen is bookkeeping, not
   * something to interrupt for); a refusal that carries the job still updates it.
   */
  async function act(id: string, send: () => Promise<Job | null>, quiet = false): Promise<boolean> {
    if (state.busy.has(id)) return false;
    working(id, true);
    try {
      const job = await send();
      if (job) absorb([job]);
      if (!quiet) publish({ notice: null });
      return true;
    } catch (error) {
      if (error instanceof JobsRequestError && error.job) absorb([error.job]);
      if (!quiet) publish({ notice: failureWords(error) });
      return false;
    } finally {
      working(id, false);
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => state,
    open() {
      watchers += 1;
      stopFollowing ??= client.follow(cursor, { onChanges, onLink });
      let released = false;
      return () => {
        if (released) return;
        released = true;
        watchers -= 1;
        if (watchers > 0) return;
        stopFollowing?.();
        stopFollowing = null;
        publish({ link: "connecting" });
      };
    },
    async submit(request) {
      checked(request);
      const write = await sendAgain(() => client.submit(request));
      absorb([write.job]);
      return write;
    },
    steer(id, text) {
      const note = text.trim();
      if (note === "" || note.length > MAX_JOB_TEXT) return Promise.resolve(false);
      const clientMessageId = newId();
      return act(id, async () => (await sendAgain(() => client.steer(id, { clientMessageId, text: note }))).job);
    },
    stop: (id) => act(id, () => client.stop(id)),
    retry: (id) => act(id, () => client.retry(id)),
    seen: (id) => act(id, () => client.seen(id), true),
    async load(id) {
      if (byId.has(id)) return;
      const job = await client.get(id).catch(() => null);
      if (job) absorb([job]);
    },
    dismissNotice: () => publish({ notice: null }),
  };
}
