import type { OperatorJobOptions } from '@liberty/domain';
/**
 * Durable background jobs (F3), as types only. A job is accepted with its request in one transaction,
 * advanced one fenced step at a time by a leased worker, and published once.
 *
 * Every string a step produced (progress, error, title, body) came from material Liber read outside, so it
 * crosses this boundary sealed as `ExternalText` and is never handed back to a model as trusted words.
 */
import type { ArtifactKind, ExternalText, Instant, LedgerId, RunMode, SpaceId, StreamRef } from '@liberty/domain';
import type { Tx } from './db/pool';

export type JobId = string & { readonly __job: true };
export type JobStatus = 'queued' | 'running' | 'waiting_capacity' | 'done' | 'failed' | 'stopped' | 'forgotten';

export interface JobResultView {
  readonly id: string;
  readonly title: ExternalText;
  readonly body: ExternalText;
  /** A real output saved by the configured `JobOutputStore` in the publishing transaction, or null. */
  readonly artifactId: string | null;
  /** The authorized destination Space, or null when it was gone at publication or none was asked for. */
  readonly spaceId: SpaceId | null;
  /** The conversation row that carries the result. */
  readonly ledgerId: LedgerId;
  readonly revision: number;
  readonly at: Instant;
}

export interface JobView {
  readonly id: JobId;
  readonly kind: string;
  readonly runMode: RunMode;
  readonly parentJobId: JobId | null;
  readonly fanoutGroupId: string | null;
  readonly status: JobStatus;
  readonly stream: StreamRef;
  readonly spaceId: SpaceId | null;
  readonly revision: number;
  /** Revision of the input the saved checkpoint was computed from; older than `revision` means it may be stale. */
  readonly checkpointRevision: number | null;
  readonly attempt: number;
  readonly stepsDone: number;
  readonly progress: ExternalText;
  readonly error: ExternalText | null;
  readonly requestLedgerId: LedgerId | null;
  readonly result: JobResultView | null;
  readonly seen: boolean;
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
  readonly finishedAt: Instant | null;
  readonly runAfter: Instant;
}

export interface JobRequest extends OperatorJobOptions {
  readonly clientMessageId: string;
  readonly stream: StreamRef;
  /** The Space the output may be attached to. Authorized here; nothing the job reads can change it. */
  readonly spaceId: SpaceId | null;
  readonly kind: string;
  readonly text: string;
}

export type JobConflict = { readonly kind: 'conflict'; readonly why: 'different_content' | 'id_in_use' };
export type JobAcceptance =
  | { readonly kind: 'accepted'; readonly job: JobView; readonly replay: boolean }
  | JobConflict
  | { readonly kind: 'invalid'; readonly why: 'unknown_space' };

export type JobSteerResult =
  | { readonly kind: 'steered'; readonly job: JobView; readonly replay: boolean }
  | { readonly kind: 'finished'; readonly job: JobView }
  | { readonly kind: 'not_found' }
  | JobConflict;

export interface JobChanges {
  /** Pass back as `after` to read only later changes. */
  readonly cursor: number;
  readonly jobs: readonly JobView[];
}

/** What a device may do with jobs. Minted per authenticated device, like `UserPort`. */
export interface JobsUserPort {
  /** Saves the request message and the job in one transaction. Same ID and content: the same job. */
  accept(request: JobRequest): Promise<JobAcceptance>;
  /** Appends a steering message and moves the job to the next input revision. */
  steer(job: JobId, message: { readonly clientMessageId: string; readonly text: string }): Promise<JobSteerResult>;
  /** Explicit cancellation. A stopped job stays stopped. */
  stop(job: JobId): Promise<JobView | null>;
  /** Requeues a failed job from its last checkpoint. Stopped and forgotten jobs are not retried. */
  retry(job: JobId): Promise<JobView | null>;
  seen(job: JobId): Promise<JobView | null>;
  get(job: JobId): Promise<JobView | null>;
  /** `after` 0 reads the newest jobs; a cursor reads jobs changed since. */
  changes(after: number): Promise<JobChanges>;
}

/** Fencing token for one claimed step. A write under an older attempt is refused. */
export interface JobLease {
  readonly job: JobId;
  readonly attempt: number;
  readonly worker: string;
  /** The input revision the step was given. */
  readonly revision: number;
}

export interface JobClaim extends OperatorJobOptions {
  readonly maxProspects?: number;
  readonly lease: JobLease;
  readonly kind: string;
  /** The request, then each steering message, from the live conversation rows. */
  readonly text: string;
  readonly stream: StreamRef;
  readonly spaceId: SpaceId | null;
  readonly checkpoint: unknown;
  readonly checkpointRevision: number | null;
  readonly stepsDone: number;
  /** Consecutive failed attempts since the last saved step. */
  readonly failures: number;
}

/** held: keep going. lost: another attempt owns it. The rest are why the job will not take this step. */
export type LeaseState = 'held' | 'lost' | 'stopped' | 'forgotten';
export type JobWrite = 'saved' | 'lost' | 'stopped' | 'forgotten' | 'stale' | 'rejected_output';

export interface JobDone {
  readonly expectedRevision?: number;
  readonly scriptRecord?: string;

  readonly format?: ArtifactKind;
  readonly title: string;
  readonly body: string;
  /** Must be confirmed by the configured `JobOutputStore`, or the output is rejected. */
  readonly artifactId?: string;
  /** The job's last line in Activity, such as the provider and model that did the work. The previous line stays when absent. */
  readonly progress?: string;
}

export interface JobsWorkerPort {
  reserveRender?(lease: JobLease): Promise<boolean>;
  /** Leases the next runnable step: queued work whose time has come, or a running step whose lease expired. */
  claim(worker: string, leaseMs: number): Promise<JobClaim | null>;
  heartbeat(lease: JobLease, leaseMs: number): Promise<LeaseState>;
  /** Saves a finished step and requeues the job for its next one. */
  progress(lease: JobLease, step: { readonly progress: string; readonly checkpoint: unknown }): Promise<JobWrite>;
  waitCapacity(lease: JobLease, progress: string, retryAt: Date): Promise<JobWrite>;
  /** Publishes the result, its conversation row, any artifact and the completion event in one transaction. */
  complete(lease: JobLease, done: JobDone): Promise<JobWrite>;
  /** `retryAt` null fails the job; otherwise it is requeued then. */
  fail(lease: JobLease, message: string, retryAt: Date | null): Promise<JobWrite>;
  /** Gives the step back unfinished, for a graceful shutdown. */
  release(lease: JobLease): Promise<JobWrite>;
  /** Claims one finished job whose completion was not yet announced. Each job is returned once. */
  notificationCurrent?(id: JobId): Promise<boolean>;
  nextNotification(): Promise<JobView | null>;
}

export interface JobPublication {
  readonly expectedRevision?: number;
  readonly scriptRecord?: string;

  readonly format: ArtifactKind;
  readonly jobId: JobId;
  readonly kind: string;
  readonly title: ExternalText;
  readonly body: ExternalText;
  /** What the step claimed it saved, for the store to verify. */
  readonly artifactId: string | null;
  readonly spaceId: SpaceId | null;
  readonly stream: StreamRef;
  readonly revision: number;
}

export interface LiveRunStart {
  readonly turnId?: string;
  readonly stream: StreamRef;
  readonly spaceId: SpaceId | null;
  readonly kind: string;
  readonly text: string;
}

export interface ChildRunStart {
  readonly parentJobId: JobId;
  readonly fanoutGroupId: string;
  readonly stream: StreamRef;
  readonly spaceId: SpaceId | null;
  readonly kind: string;
  readonly label: string;
  readonly goal: string;
}

export interface RunOutcome {
  readonly status: 'done' | 'failed' | 'stopped';
  readonly progress?: string;
  readonly error?: string | null;
}

/** Server-internal lifecycle port for durable live turns and parallel read-only subagent runs. */
export interface JobsRuntimePort {
  startLiveRun(input: LiveRunStart): Promise<JobView>;
  startChildRun(input: ChildRunStart): Promise<JobView>;
  updateRunProgress(id: JobId, progress: string): Promise<void>;
  finishRun(id: JobId, outcome: RunOutcome): Promise<JobView | null>;
  listChildren(parentId: JobId): Promise<readonly JobView[]>;
  listActiveLiveRuns(stream?: StreamRef): Promise<readonly JobView[]>;
}

/**
 * Where a published result becomes a durable output. `persist` runs inside the publishing transaction, so the
 * artifact, the result, its conversation row and the completion event commit or roll back together. Throwing
 * rolls all of them back. The words stay sealed: store them labeled external.
 */
export interface JobOutputStore {
  persist(tx: Tx, publication: JobPublication): Promise<{ readonly artifactId: string }>;
}
