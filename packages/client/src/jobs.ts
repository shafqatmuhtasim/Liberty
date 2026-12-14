import type { ExternalText, LedgerId, OperatorJobOptions, RunMode, SpaceId, StreamRef, ThreadId } from '@liberty/domain';
import { sealExternalText } from '@liberty/domain';
import { authHeaders, delay, parseSseEvents } from './transport';
import type { TransportConfig } from './transport';

/**
 * The client for `/api/v1/jobs`: submit, read, follow, steer, stop, retry and mark seen. It signs every call with
 * the same device and bearer headers as the rest of the transport. Whatever a job step wrote (progress, error,
 * result title and body) came from material read outside, so it is sealed as `ExternalText` the moment it arrives
 * and never travels as a plain string again.
 */

export type JobStatus = 'queued' | 'running' | 'waiting_capacity' | 'done' | 'failed' | 'stopped' | 'forgotten';

export interface JobResult {
  readonly id: string;
  readonly title: ExternalText;
  readonly body: ExternalText;
  /** A saved output in the Library, or null when the result is words only. */
  readonly artifactId: string | null;
  readonly spaceId: string | null;
  readonly ledgerId?: LedgerId;
  readonly revision: number;
  readonly at: string;
}

export interface Job {
  readonly id: string;
  readonly kind: string;
  readonly runMode?: RunMode;
  readonly parentJobId?: string | null;
  readonly fanoutGroupId?: string | null;
  readonly status: JobStatus;
  readonly stream: StreamRef;
  readonly spaceId: string | null;
  readonly revision: number;
  /** Older than `revision` means the saved progress was computed before the latest steering note. */
  readonly checkpointRevision: number | null;
  readonly attempt: number;
  readonly stepsDone: number;
  readonly progress: ExternalText;
  readonly error: ExternalText | null;
  readonly requestLedgerId?: LedgerId | null;
  readonly result: JobResult | null;
  readonly seen: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly finishedAt: string | null;
  readonly runAfter: string;
}

export interface JobChanges {
  /** Pass back as `after` to read only later changes. */
  readonly cursor: number;
  readonly jobs: readonly Job[];
}

export interface JobSubmission extends OperatorJobOptions {
  readonly kind: string;
  readonly text: string;
  readonly stream: StreamRef;
  readonly spaceId: string | null;
  /** The same ID with the same content is the same job, so a retried submit never starts a second one. */
  readonly clientMessageId: string;
}

export interface JobSteering {
  readonly clientMessageId: string;
  readonly text: string;
}

export interface JobWrite {
  readonly job: Job;
  readonly replay: boolean;
}

export type JobsLink = 'live' | 'offline';

export interface JobsFollower {
  onChanges(changes: JobChanges): void;
  onLink(link: JobsLink): void;
}

export interface JobsClient {
  list(after: number): Promise<JobChanges>;
  get(id: string): Promise<Job | null>;
  submit(request: JobSubmission): Promise<JobWrite>;
  steer(id: string, message: JobSteering): Promise<JobWrite>;
  stop(id: string): Promise<Job>;
  retry(id: string): Promise<Job>;
  seen(id: string): Promise<Job>;
  /** Follows changes over server-sent events, reconnecting with backoff from the last cursor. Returns the stop function. */
  follow(after: number, follower: JobsFollower): () => void;
}

/** A refused or failed call. `retryable` says whether sending the very same request again could succeed. */
export class JobsRequestError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  /** The job as the server holds it, when it refused because the job had already finished. */
  readonly job: Job | null;
  constructor(message: string, status: number, job: Job | null = null) {
    super(message);
    this.name = 'JobsRequestError';
    this.status = status;
    this.job = job;
    this.retryable = RETRYABLE.has(status);
  }
}

/** 0 is no answer at all. A 503 is the server saying jobs are paused, so asking again at once will not help. */
const RETRYABLE: ReadonlySet<number> = new Set([0, 408, 425, 429, 500, 502, 504]);
const STATUSES: ReadonlySet<string> = new Set(['queued', 'running', 'waiting_capacity', 'done', 'failed', 'stopped', 'forgotten']);
const RUN_MODES: ReadonlySet<string> = new Set(['live_turn', 'background', 'subagent', 'routine']);
const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 15_000;
const ERROR_MAX = 200;

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const strOf = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const intOf = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isSafeInteger(v) ? v : fallback);
const nullableStr = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function parseStream(v: unknown): StreamRef | null {
  if (!isObj(v)) return null;
  const spaceId = nullableStr(v['spaceId']) as SpaceId | null;
  const threadId = nullableStr(v['threadId']) as ThreadId | null;
  if (v['stream'] === 'companion') return { stream: 'companion' };
  if (v['stream'] === 'space' && spaceId) return { stream: 'space', spaceId };
  if (v['stream'] === 'thread' && threadId) return { stream: 'thread', threadId, spaceId };
  return null;
}

function parseResult(v: unknown): JobResult | null {
  if (!isObj(v)) return null;
  const id = strOf(v['id']);
  const at = strOf(v['at']);
  if (!id || !at) return null;
  const ledgerId = nullableStr(v['ledgerId']) as LedgerId | null;
  return {
    id,
    title: sealExternalText(strOf(v['title']) ?? ''),
    body: sealExternalText(strOf(v['body']) ?? ''),
    artifactId: nullableStr(v['artifactId']),
    spaceId: nullableStr(v['spaceId']),
    ...(ledgerId ? { ledgerId } : {}),
    revision: intOf(v['revision'], 0),
    at,
  };
}

/** The fields a job cannot be shown without. */
function identityOf(raw: Obj) {
  const id = strOf(raw['id']);
  const kind = strOf(raw['kind']);
  const status = strOf(raw['status']);
  const stream = parseStream(raw['stream']);
  const createdAt = strOf(raw['createdAt']);
  const updatedAt = strOf(raw['updatedAt']);
  if (!id || !kind || !status || !STATUSES.has(status) || !stream || !createdAt || !updatedAt) return null;
  return { id, kind, status: status as JobStatus, stream, createdAt, updatedAt };
}

/** Reads one job off the wire, or null when it is not a job this client understands. Never throws. */
export function parseJob(raw: unknown): Job | null {
  const identity = isObj(raw) ? identityOf(raw) : null;
  if (!isObj(raw) || !identity) return null;
  const error = strOf(raw['error']);
  const rawRunMode = strOf(raw['runMode']);
  const runMode = rawRunMode && RUN_MODES.has(rawRunMode) ? (rawRunMode as RunMode) : undefined;
  return {
    ...identity,
    ...(runMode ? { runMode } : {}),
    ...(raw['parentJobId'] !== undefined ? { parentJobId: nullableStr(raw['parentJobId']) } : {}),
    ...(raw['fanoutGroupId'] !== undefined ? { fanoutGroupId: nullableStr(raw['fanoutGroupId']) } : {}),
    spaceId: nullableStr(raw['spaceId']),
    revision: intOf(raw['revision'], 1),
    checkpointRevision: typeof raw['checkpointRevision'] === 'number' ? intOf(raw['checkpointRevision'], 0) : null,
    attempt: intOf(raw['attempt'], 0),
    stepsDone: intOf(raw['stepsDone'], 0),
    progress: sealExternalText(strOf(raw['progress']) ?? ''),
    error: error === null ? null : sealExternalText(error),
    requestLedgerId: (nullableStr(raw['requestLedgerId']) ?? null) as LedgerId | null,
    result: parseResult(raw['result']),
    seen: raw['seen'] === true,
    finishedAt: nullableStr(raw['finishedAt']),
    runAfter: strOf(raw['runAfter']) ?? identity.updatedAt,
  };
}

export function parseChanges(raw: unknown): JobChanges | null {
  if (!isObj(raw) || typeof raw['cursor'] !== 'number' || !Array.isArray(raw['jobs'])) return null;
  const jobs = raw['jobs'].flatMap((j: unknown) => parseJob(j) ?? []);
  return { cursor: raw['cursor'], jobs };
}

function errorText(body: unknown, status: number): string {
  const said = isObj(body) ? strOf(body['error']) : null;
  const text = said ? said.replace(/\s+/g, ' ').trim().slice(0, ERROR_MAX) : '';
  return text || `The server answered ${String(status)}`;
}

export function createJobsClient(config: TransportConfig): JobsClient {
  const base = config.origin.replace(/\/+$/, '');
  const fetchImpl = config.fetchFn ?? fetch;

  async function call(path: string, method: 'GET' | 'POST', body?: unknown): Promise<Obj> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers: authHeaders(config),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new JobsRequestError('Could not reach the server', 0);
    }
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) throw new JobsRequestError(errorText(json, res.status), res.status, isObj(json) ? parseJob(json['job']) : null);
    return isObj(json) ? json : {};
  }

  const jobOf = (json: Obj): Job => {
    const job = parseJob(json['job']);
    if (!job) throw new JobsRequestError('The server sent a job this app does not understand', 502);
    return job;
  };
  const writeOf = (json: Obj): JobWrite => ({ job: jobOf(json), replay: json['replay'] === true });
  const path = (id: string, action?: string) => `/api/v1/jobs/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

  return {
    async list(after) {
      const changes = parseChanges(await call(`/api/v1/jobs?after=${String(after)}`, 'GET'));
      if (!changes) throw new JobsRequestError('The server sent jobs this app does not understand', 502);
      return changes;
    },
    async get(id) {
      try {
        return jobOf(await call(path(id), 'GET'));
      } catch (error) {
        if (error instanceof JobsRequestError && error.status === 404) return null;
        throw error;
      }
    },
    async submit(request) {
      const { kind, text, stream, spaceId, clientMessageId, inputFile, artifactId, expectedRevision } = request;
      return writeOf(await call('/api/v1/jobs', 'POST', { kind, text, stream, spaceId, clientMessageId, inputFile, artifactId, expectedRevision }));
    },
    async steer(id, message) {
      return writeOf(await call(path(id, 'steer'), 'POST', message));
    },
    async stop(id) {
      return jobOf(await call(path(id, 'stop'), 'POST', {}));
    },
    async retry(id) {
      return jobOf(await call(path(id, 'retry'), 'POST', {}));
    },
    async seen(id) {
      return jobOf(await call(path(id, 'seen'), 'POST', {}));
    },
    follow(after, follower) {
      const controller = new AbortController();
      const { signal } = controller;
      let cursor = after;
      let wait = RECONNECT_MIN_MS;

      const drain = async (res: Response) => {
        if (!res.ok || !res.body) throw new JobsRequestError('closed', res.status);
        follower.onLink('live');
        for await (const raw of parseSseEvents<unknown>(res.body)) {
          const changes = parseChanges(raw);
          if (!changes || signal.aborted) continue;
          cursor = Math.max(cursor, changes.cursor);
          wait = RECONNECT_MIN_MS;
          follower.onChanges(changes);
        }
      };

      const run = async () => {
        while (!signal.aborted) {
          try {
            await drain(await fetchImpl(`${base}/api/v1/jobs/events?after=${String(cursor)}`, { headers: authHeaders(config, { accept: 'text/event-stream' }), signal }));
          } catch {
            // Falls through to the offline notice and the wait below; the next attempt resumes from `cursor`.
          }
          if (signal.aborted) return;
          follower.onLink('offline');
          await delay(wait, signal);
          wait = Math.min(wait * 2, RECONNECT_MAX_MS);
        }
      };

      void run();
      return () => controller.abort();
    },
  };
}
