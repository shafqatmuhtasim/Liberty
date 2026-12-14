import type { SpaceId, StreamRef } from '@liberty/domain';
import type { Db, Tx } from '../db/pool';
import type { JobClaim, JobId, JobLease, JobOutputStore, JobsWorkerPort, JobView, JobWrite, LeaseState } from '../job-ports';
import { fence, isHeld } from './fence';
import { publish } from './publish';
import { jobEvent } from './user';
import { loadJob } from './view';

interface Claimed {
  id: JobId;
  kind: string;
  stream: StreamRef;
  space_id: SpaceId | null;
  revision: number;
  attempt: number;
  checkpoint: unknown;
  checkpoint_revision: number | null;
  steps_done: number;
  failures: number;
  operator_options: import('@liberty/domain').OperatorJobOptions | null;
  prospect_limit: number | null;
  reclaimed: boolean;
}

/** The oldest runnable step: queued or waiting work whose time has come, or a running step whose worker stopped renewing. */
const CLAIM = `
  WITH next AS (
    SELECT id, status = 'running' AS reclaimed FROM jobs
    WHERE run_mode IN ('background', 'routine')
      AND ((status IN ('queued', 'waiting_capacity') AND run_after <= now()) OR (status = 'running' AND lease_expires_at < now()))
    ORDER BY run_after, created_at LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE jobs j SET status = 'running', attempt = j.attempt + 1, lease_owner = $1,
                    lease_expires_at = now() + make_interval(secs => $2::float8 / 1000), updated_at = now()
  FROM next WHERE j.id = next.id
  RETURNING j.id, j.kind, j.stream, j.space_id, j.revision, j.attempt, j.checkpoint, j.checkpoint_revision, j.steps_done, j.failures, j.operator_options, j.prospect_limit, next.reclaimed`;

/** Live input words, oldest first. A forgotten input already parked the job, so every row here is present. */
async function inputText(tx: Tx, job: JobId): Promise<string> {
  const rows = await tx.rows<{ revision: number; content: string }>(
    `SELECT i.revision, l.content FROM job_inputs i JOIN ledger_active l ON l.id = i.ledger_id
     WHERE i.job_id = $1 ORDER BY i.revision`,
    [job],
  );
  return rows.map((r) => (r.revision === 1 ? r.content : `Steering (revision ${String(r.revision)}): ${r.content}`)).join('\n\n');
}

async function claim(tx: Tx, worker: string, leaseMs: number): Promise<JobClaim | null> {
  const [row] = await tx.rows<Claimed>(CLAIM, [worker, leaseMs]);
  if (!row) return null;
  await jobEvent(tx, row.id, row.reclaimed ? 'reclaimed' : 'claimed');
  return {
    lease: { job: row.id, attempt: row.attempt, worker, revision: row.revision },
    ...row.operator_options,
    kind: row.kind,
    maxProspects: row.prospect_limit ?? undefined,
    text: await inputText(tx, row.id),
    stream: row.stream,
    spaceId: row.space_id,
    checkpoint: row.checkpoint,
    checkpointRevision: row.checkpoint_revision,
    stepsDone: row.steps_done,
    failures: row.failures,
  };
}


/** Runs `write` only while the lease is held, then records `event`. */
async function fenced(tx: Tx, lease: JobLease, event: string, write: string, values: readonly unknown[]): Promise<JobWrite> {
  const held = await fence(tx, lease);
  if (!isHeld(held)) return held;
  await tx.rows(write, [lease.job, ...values]);
  await jobEvent(tx, lease.job, event);
  return 'saved';
}

const UNLEASE = 'lease_owner = NULL, lease_expires_at = NULL, updated_at = now()';
const PROGRESS = `UPDATE jobs SET status = 'queued', run_after = now(), progress = $2, checkpoint = $3, checkpoint_revision = $4,
  steps_done = steps_done + 1, failures = 0, error = NULL, ${UNLEASE} WHERE id = $1`;
const WAIT = `UPDATE jobs SET status = 'waiting_capacity', progress = $2, run_after = $3, ${UNLEASE} WHERE id = $1`;
const RETRY_LATER = `UPDATE jobs SET status = 'queued', failures = failures + 1, error = $2, run_after = $3, ${UNLEASE} WHERE id = $1`;
const FAIL = `UPDATE jobs SET status = 'failed', failures = failures + 1, error = $2, finished_at = now(), ${UNLEASE} WHERE id = $1`;
const RELEASE = `UPDATE jobs SET status = 'queued', run_after = now(), ${UNLEASE} WHERE id = $1`;

async function heartbeat(tx: Tx, lease: JobLease, leaseMs: number): Promise<LeaseState> {
  const held = await fence(tx, lease);
  if (!isHeld(held)) return held;
  await tx.rows('UPDATE jobs SET lease_expires_at = now() + make_interval(secs => $2::float8 / 1000) WHERE id = $1', [lease.job, leaseMs]);
  return 'held';
}

async function nextNotification(tx: Tx): Promise<JobView | null> {
  const [row] = await tx.rows<{ id: JobId }>(
    `UPDATE jobs SET notified_at = now() WHERE id = (
       SELECT id FROM jobs
       WHERE status = 'done' AND notified_at IS NULL AND run_mode IN ('background', 'routine')
       ORDER BY finished_at LIMIT 1 FOR UPDATE SKIP LOCKED
     ) RETURNING id`,
  );
  return row ? loadJob(tx, row.id) : null;
}

export function jobsWorkerPort(db: Db, outputs: JobOutputStore | undefined): JobsWorkerPort {
  return {
    claim: (worker, leaseMs) => db.mutate((tx) => claim(tx, worker, leaseMs)),
    reserveRender: lease => db.mutate(async tx => {
      const job = await fence(tx, lease);
      if (!isHeld(job) || job.revision !== lease.revision || job.kind !== 'research') return false;
      return (await tx.rows('UPDATE jobs SET render_attempts = render_attempts + 1 WHERE id = $1 AND render_attempts < 5 RETURNING id', [lease.job])).length === 1;
    }),
    heartbeat: (lease, leaseMs) => db.mutate((tx) => heartbeat(tx, lease, leaseMs)),
    progress: (lease, step) => db.mutate((tx) => fenced(tx, lease, 'progress', PROGRESS, [step.progress, JSON.stringify(step.checkpoint ?? null), lease.revision])),
    waitCapacity: (lease, progress, retryAt) => db.mutate((tx) => fenced(tx, lease, 'waiting', WAIT, [progress, retryAt.toISOString()])),
    complete: (lease, done) => db.mutate((tx) => publish(tx, lease, done, outputs)),
    fail: (lease, message, retryAt) =>
      db.mutate((tx) => (retryAt === null ? fenced(tx, lease, 'failed', FAIL, [message]) : fenced(tx, lease, 'retrying', RETRY_LATER, [message, retryAt.toISOString()]))),
    release: (lease) => db.mutate((tx) => fenced(tx, lease, 'released', RELEASE, [])),
    notificationCurrent: id => db.mutate(async tx => {
      const rows = await tx.rows(`SELECT 1 FROM jobs j WHERE j.id = $1 AND j.status = 'done' AND j.seen_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM thread_reads r WHERE r.stream_key = j.stream_key AND r.read_through >= j.finished_at)`, [id]);
      if (!rows.length) await tx.rows('UPDATE jobs SET notification_suppressed_at = now() WHERE id = $1', [id]);
      return rows.length > 0;
    }),
    nextNotification: () => db.mutate((tx) => nextNotification(tx)),
  };
}
