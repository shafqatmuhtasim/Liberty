import type { SpaceId } from '@liberty/domain';
import { sealExternalText } from '@liberty/domain';
import type { Tx } from '../db/pool';
import type { JobDone, JobLease, JobOutputStore, JobWrite } from '../job-ports';
import { appendLedger, openSession } from '../session';
import type { Fenced } from './fence';
import { fence, isHeld } from './fence';
import { jobEvent } from './user';

const REQUEUE = "UPDATE jobs SET status = 'queued', run_after = now(), lease_owner = NULL, lease_expires_at = NULL, updated_at = now() WHERE id = $1";
const REJECT = `UPDATE jobs SET status = 'failed', error = $2, finished_at = now(), lease_owner = NULL, lease_expires_at = NULL, updated_at = now() WHERE id = $1`;

/** The authorized Space, if it still exists. Nothing the job produced can name another one. */
async function destination(tx: Tx, spaceId: SpaceId | null): Promise<SpaceId | null> {
  if (spaceId === null) return null;
  const live = await tx.rows("SELECT 1 FROM items WHERE id = $1 AND kind = 'space' AND lifecycle = 'live'", [spaceId]);
  return live.length > 0 ? spaceId : null;
}

/** A claimed artifact counts only when the configured store confirms it in this transaction. */
async function persistOutput(tx: Tx, lease: JobLease, job: Fenced, done: JobDone, spaceId: SpaceId | null, outputs: JobOutputStore | undefined): Promise<string | null | 'rejected'> {
  if (!outputs) return done.artifactId === undefined ? null : 'rejected';
  const saved = await outputs.persist(tx, {
    jobId: lease.job,
    expectedRevision: done.expectedRevision,
    scriptRecord: job.kind === 'script' ? done.scriptRecord : undefined,
    format: done.format ?? 'document',
    kind: job.kind,
    title: sealExternalText(done.title),
    body: sealExternalText(done.body),
    artifactId: done.artifactId ?? null,
    spaceId,
    stream: job.stream,
    revision: lease.revision,
  });
  return saved.artifactId;
}

/**
 * Store only a fixed receipt in the conversation. The separate sealed result stays out of future model
 * history. A step finished against an older revision is stale and not published.
 */
export async function publish(tx: Tx, lease: JobLease, done: JobDone, outputs: JobOutputStore | undefined): Promise<JobWrite> {
  const job = await fence(tx, lease);
  if (!isHeld(job)) return job;
  if (job.revision !== lease.revision) {
    await tx.rows(REQUEUE, [lease.job]);
    await jobEvent(tx, lease.job, 'released');
    return 'stale';
  }
  const spaceId = await destination(tx, job.spaceId);
  const artifactId = await persistOutput(tx, lease, job, done, spaceId, outputs);
  if (artifactId === 'rejected') {
    await tx.rows(REJECT, [lease.job, 'The step named an output that no store confirmed.']);
    await jobEvent(tx, lease.job, 'failed');
    return 'rejected_output';
  }
  const session = await openSession(tx, job.stream);
  const row = await appendLedger(tx, session, job.stream, { principal: 'os', label: 'os', parts: [{ part: 'text', text: 'Work finished. Open Activity to see the result.' }] });
  await tx.rows(
    `INSERT INTO derives (child_kind, child_id, root_ledger_id)
     SELECT 'ledger', $1, ledger_id FROM job_inputs WHERE job_id = $2 AND ledger_id IS NOT NULL
     ON CONFLICT (child_kind, child_id, root_ledger_id) WHERE root_ledger_id IS NOT NULL DO NOTHING`,
    [row.id, lease.job],
  );
  const [result] = await tx.rows<{ id: string }>(
    'INSERT INTO job_results (job_id, ledger_id, space_id, artifact_id, revision, title, body) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
    [lease.job, row.id, spaceId, artifactId, lease.revision, done.title, done.body],
  );
  await tx.rows(
    `UPDATE jobs SET status = 'done', result_id = $2, progress = COALESCE($3::text, progress), steps_done = steps_done + 1, error = NULL,
       finished_at = now(), lease_owner = NULL, lease_expires_at = NULL, updated_at = now() WHERE id = $1`,
    [lease.job, result!.id, done.progress ?? null],
  );
  await jobEvent(tx, lease.job, 'completed');
  tx.feed('ledger', row.id, 'upsert');
  return 'saved';
}
