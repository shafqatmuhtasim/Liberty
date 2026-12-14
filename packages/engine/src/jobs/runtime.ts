import { createHash, randomUUID } from 'node:crypto';
import type { SpaceId } from '@liberty/domain';
import { streamKey } from '../codec';
import type { Db, Tx } from '../db/pool';
import type { ChildRunStart, JobId, JobsRuntimePort, JobView, LiveRunStart, RunOutcome } from '../job-ports';
import { jobEvent } from './user';
import { loadJob, loadJobs } from './view';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE_STATUSES: ReadonlySet<string> = new Set(['queued', 'running', 'waiting_capacity']);

const requestHash = (kind: string, text: string): string =>
  createHash('sha256').update(`${kind}\u0000${text}`).digest('hex');

const destinationKey = (spaceId: SpaceId | null): string => spaceId ?? 'conversation';

async function turnLedgerId(tx: Tx, turnId: string | undefined): Promise<string | null> {
  if (!turnId || !UUID_RE.test(turnId)) return null;
  const [row] = await tx.rows<{ user_ledger_id: string | null }>(
    'SELECT user_ledger_id FROM turns WHERE id = $1',
    [turnId],
  );
  return row?.user_ledger_id ?? null;
}

async function parentLedgerId(tx: Tx, parentJobId: JobId): Promise<string | null> {
  const [row] = await tx.rows<{ ledger_id: string | null }>(
    'SELECT ledger_id FROM job_inputs WHERE job_id = $1 AND revision = 1',
    [parentJobId],
  );
  return row?.ledger_id ?? null;
}

async function startLiveRunTx(tx: Tx, input: LiveRunStart): Promise<JobView> {
  const clientMessageId = randomUUID();
  const hash = requestHash(input.kind, input.text);
  const ledgerId = await turnLedgerId(tx, input.turnId);
  const [row] = await tx.rows<{ id: JobId }>(
    `INSERT INTO jobs (
       client_message_id, stream_key, stream, space_id, destination_key, request_hash,
       kind, run_mode, status, progress, attempt, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'live_turn', 'running', 'Running', 1, now())
     RETURNING id`,
    [
      clientMessageId,
      streamKey(input.stream),
      input.stream,
      input.spaceId,
      destinationKey(input.spaceId),
      hash,
      input.kind,
    ],
  );
  await tx.rows(
    'INSERT INTO job_inputs (job_id, revision, client_message_id, request_hash, ledger_id) VALUES ($1, 1, $2, $3, $4)',
    [row!.id, clientMessageId, hash, ledgerId],
  );
  await jobEvent(tx, row!.id, 'accepted');
  return (await loadJob(tx, row!.id))!;
}

async function startChildRunTx(tx: Tx, input: ChildRunStart): Promise<JobView> {
  const clientMessageId = randomUUID();
  const hash = requestHash(input.kind, `${input.label}\u0000${input.goal}`);
  const ledgerId = await parentLedgerId(tx, input.parentJobId);
  const progress = input.label.trim().slice(0, 160) || 'Running';
  const [row] = await tx.rows<{ id: JobId }>(
    `INSERT INTO jobs (
       client_message_id, stream_key, stream, space_id, destination_key, request_hash,
       kind, run_mode, parent_job_id, fanout_group_id, status, progress, attempt, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'subagent', $8, $9, 'running', $10, 1, now())
     RETURNING id`,
    [
      clientMessageId,
      streamKey(input.stream),
      input.stream,
      input.spaceId,
      destinationKey(input.spaceId),
      hash,
      input.kind,
      input.parentJobId,
      input.fanoutGroupId,
      progress,
    ],
  );
  await tx.rows(
    'INSERT INTO job_inputs (job_id, revision, client_message_id, request_hash, ledger_id) VALUES ($1, 1, $2, $3, $4)',
    [row!.id, clientMessageId, hash, ledgerId],
  );
  await jobEvent(tx, row!.id, 'accepted');
  return (await loadJob(tx, row!.id))!;
}

async function finishRunTx(tx: Tx, id: JobId, outcome: RunOutcome): Promise<JobView | null> {
  const [current] = await tx.rows<{ status: string }>(
    'SELECT status FROM jobs WHERE id = $1 FOR UPDATE',
    [id],
  );
  if (!current) return null;
  if (!ACTIVE_STATUSES.has(current.status)) {
    return loadJob(tx, id);
  }
  const progress = outcome.progress !== undefined ? outcome.progress.slice(0, 240) : null;
  await tx.rows(
    `UPDATE jobs
     SET status = $2,
         progress = COALESCE($3::text, progress),
         error = $4,
         finished_at = COALESCE(finished_at, now()),
         lease_owner = NULL,
         lease_expires_at = NULL,
         updated_at = now()
     WHERE id = $1`,
    [id, outcome.status, progress, outcome.error ?? null],
  );
  const eventKind = outcome.status === 'done' ? 'completed' : outcome.status === 'stopped' ? 'stopped' : 'failed';
  await jobEvent(tx, id, eventKind);
  return loadJob(tx, id);
}

export function jobsRuntimePort(db: Db): JobsRuntimePort {
  return {
    startLiveRun: (input) => db.mutate((tx) => startLiveRunTx(tx, input)),
    startChildRun: (input) => db.mutate((tx) => startChildRunTx(tx, input)),
    async updateRunProgress(id, progress) {
      await db.mutate((tx) =>
        tx.rows(
          "UPDATE jobs SET progress = $2, steps_done = steps_done + 1, updated_at = now() WHERE id = $1 AND status = 'running'",
          [id, progress.slice(0, 240)],
        ),
      );
    },
    finishRun: (id, outcome) => db.mutate((tx) => finishRunTx(tx, id, outcome)),
    listChildren: (parentId) =>
      db.read(async (sql) => {
        const rows = await sql.rows<{ id: string }>(
          'SELECT id FROM jobs WHERE parent_job_id = $1 ORDER BY created_at ASC, id ASC',
          [parentId],
        );
        return loadJobs(sql, rows.map((r) => r.id));
      }),
    listActiveLiveRuns: (stream) =>
      db.read(async (sql) => {
        const rows = stream
          ? await sql.rows<{ id: string }>(
              "SELECT id FROM jobs WHERE run_mode = 'live_turn' AND status IN ('queued', 'running') AND stream_key = $1 ORDER BY created_at DESC",
              [streamKey(stream)],
            )
          : await sql.rows<{ id: string }>(
              "SELECT id FROM jobs WHERE run_mode = 'live_turn' AND status IN ('queued', 'running') ORDER BY created_at DESC LIMIT 20",
            );
        return loadJobs(sql, rows.map((r) => r.id));
      }),
  };
}
