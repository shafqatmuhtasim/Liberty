import type { OperatorJobOptions } from '@liberty/domain';
import { isArtifactKind, type ArtifactKind, type StreamRef } from '@liberty/domain';

/**
 * One bounded unit of background work. The runner calls it once per leased step with the job's current input
 * and last checkpoint, and saves what it returns under the lease. A step never receives a turn ticket or any
 * write port: the only way its output reaches Liberty is the fenced publication, labeled external.
 */
export interface JobStepInput extends OperatorJobOptions {
  readonly reserveRender?: () => Promise<boolean>;
  readonly maxProspects?: number;
  readonly id: string;
  /** The request, then each steering message, read from the live conversation rows. */
  readonly text: string;
  readonly stream: StreamRef;
  /** The Space authorized at acceptance, or null. Output always goes there; a step cannot choose another. */
  readonly spaceId: string | null;
  readonly revision: number;
  readonly checkpoint: unknown;
  /** The revision `checkpoint` was saved under. Lower than `revision` means steering arrived since: recheck it. */
  readonly checkpointRevision: number | null;
  /** Aborted on Stop, a lost lease, a forgotten source, or shutdown. Stop work promptly; the result is discarded. */
  readonly signal: AbortSignal;
}

export type JobStepOutput =
  | { readonly state: 'progress'; readonly progress: string; readonly checkpoint: unknown }
  | {
      readonly state: 'done';
      readonly title: string;
      readonly body: string;
      readonly expectedRevision?: number;
      readonly scriptRecord?: string;
      readonly artifactId?: string;
      readonly format?: ArtifactKind;
      /** What Activity says about the finished job, such as the provider and model that did the work. Kept when absent. */
      readonly progress?: string;
    }
  | { readonly state: 'waiting_capacity'; readonly progress: string };

export type JobStep = (input: JobStepInput) => Promise<JobStepOutput>;

/** Steps by job kind. A kind without a step cannot be submitted. */
export type JobSteps = Readonly<Record<string, JobStep>>;

const LIMITS = { progress: 2_000, title: 300, body: 400_000, checkpoint: 1_000_000 } as const;

export class InvalidStepOutput extends Error {}

const text = (value: unknown, what: string, max: number): string => {
  if (typeof value !== 'string') throw new InvalidStepOutput(`${what} must be a string`);
  if (value.length > max) throw new InvalidStepOutput(`${what} is longer than ${String(max)} characters`);
  return value;
};

function checkpointOf(value: unknown): unknown {
  const size = JSON.stringify(value ?? null).length;
  if (size > LIMITS.checkpoint) throw new InvalidStepOutput('checkpoint is too large');
  return value ?? null;
}

/** Steps are supplied code, but their output still crosses a trust boundary: check its shape and size. */
export function parseStepOutput(raw: unknown): JobStepOutput {
  const out = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  switch (out['state']) {
    case 'progress':
      return { state: 'progress', progress: text(out['progress'], 'progress', LIMITS.progress), checkpoint: checkpointOf(out['checkpoint']) };
    case 'waiting_capacity':
      return { state: 'waiting_capacity', progress: text(out['progress'], 'progress', LIMITS.progress) };
    case 'done': {
      const artifactId = out['artifactId'] === undefined ? undefined : text(out['artifactId'], 'artifactId', 200);
      const done = { state: 'done' as const, title: text(out['title'], 'title', LIMITS.title), body: text(out['body'], 'body', LIMITS.body) };
      const format = out['format'] ?? 'document';
      if (!isArtifactKind(format)) throw new InvalidStepOutput('Unknown file format.');
      const progress = out['progress'] === undefined ? undefined : text(out['progress'], 'progress', LIMITS.progress);
      const expectedRevision = out.expectedRevision;
      if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || Number(expectedRevision) < 1)) throw new InvalidStepOutput('Invalid artifact revision');
      const scriptRecord = out.scriptRecord === undefined ? undefined : text(out.scriptRecord, 'script source', 100000);
      return { ...done, format, ...(scriptRecord ? { scriptRecord } : {}), ...(typeof expectedRevision === 'number' ? {expectedRevision} : {}), ...(artifactId === undefined ? {} : { artifactId }), ...(progress ? { progress } : {}) };
    }
    default:
      throw new InvalidStepOutput('state must be progress, done or waiting_capacity');
  }
}
