import { createHash } from 'node:crypto';
import type { SpaceId, StreamRef } from '@liberty/domain';
import { streamKey } from '../codec';
import type { Db, Sql, Tx } from '../db/pool';
import type { JobAcceptance, JobChanges, JobId, JobRequest, JobSteerResult, JobsUserPort, JobView } from '../job-ports';
import { appendLedger, openSession } from '../session';
import { loadJob, loadJobs } from './view';

const RECENT = 100;
const PAGE = 200;

const requestHash = (kind: string, text: string): string => createHash('sha256').update(`${kind}\u0000${text}`).digest('hex');
const destinationKey = (spaceId: SpaceId | null): string => spaceId ?? 'conversation';

export async function jobEvent(tx: Tx, job: string, kind: string): Promise<void> {
  await tx.rows('INSERT INTO job_events (job_id, kind, revision, attempt) SELECT id, $2, revision, attempt FROM jobs WHERE id = $1', [job, kind]);
}

/** The owner's words, saved as an ordinary message, with its ID reserved so chat can never reuse it. */
async function saveUserMessage(tx: Tx, stream: StreamRef, clientMessageId: string, text: string): Promise<string> {
  const session = await openSession(tx, stream);
  const row = await appendLedger(tx, session, stream, { principal: 'user', label: 'user', parts: [{ part: 'text', text }] });
  await tx.rows('INSERT INTO turns (id, session_id, user_ledger_id, cause, finished) VALUES ($1, $2, $3, $4, true)', [clientMessageId, session, row.id, JSON.stringify('user')]);
  tx.feed('ledger', row.id, 'upsert');
  return row.id;
}

const idInUse = async (tx: Tx, clientMessageId: string): Promise<boolean> =>
  (await tx.rows('SELECT 1 FROM turns WHERE id = $1', [clientMessageId])).length > 0;

interface PriorInput {
  job_id: JobId;
  revision: number;
  request_hash: string;
  stream_key: string;
  destination_key: string;
}

const priorInput = async (tx: Tx, clientMessageId: string): Promise<PriorInput | undefined> =>
  (
    await tx.rows<PriorInput>(
      `SELECT i.job_id, i.revision, i.request_hash, j.stream_key, j.destination_key
       FROM job_inputs i JOIN jobs j ON j.id = i.job_id WHERE i.client_message_id = $1`,
      [clientMessageId],
    )
  )[0];

async function spaceIsLive(tx: Tx, spaceId: SpaceId): Promise<boolean> {
  return (await tx.rows("SELECT 1 FROM items WHERE id = $1 AND kind = 'space' AND lifecycle = 'live'", [spaceId])).length > 0;
}

async function replayAccept(tx: Tx, prior: PriorInput, req: JobRequest, hash: string): Promise<JobAcceptance> {
  const same = prior.revision === 1 && prior.request_hash === hash && prior.stream_key === streamKey(req.stream) && prior.destination_key === destinationKey(req.spaceId);
  if (!same) return { kind: 'conflict', why: 'different_content' };
  return { kind: 'accepted', job: (await loadJob(tx, prior.job_id))!, replay: true };
}

export async function accept(tx: Tx, req: JobRequest, source?: string): Promise<JobAcceptance> {
  const options = { artifactId: req.artifactId, expectedRevision: req.expectedRevision, inputFile: req.inputFile };
  const encoded = JSON.stringify(options);
  const hash = requestHash(req.kind, encoded === '{}' ? req.text : JSON.stringify([req.text, options]));
  const prior = await priorInput(tx, req.clientMessageId);
  if (prior) return replayAccept(tx, prior, req, hash);
  if (await idInUse(tx, req.clientMessageId)) return { kind: 'conflict', why: 'id_in_use' };
  if (req.spaceId !== null && !(await spaceIsLive(tx, req.spaceId))) return { kind: 'invalid', why: 'unknown_space' };
  const ledgerId = source ?? await saveUserMessage(tx, req.stream, req.clientMessageId, req.text);
  const [job] = await tx.rows<{ id: JobId }>(
    `INSERT INTO jobs (client_message_id, stream_key, stream, space_id, destination_key, request_hash, kind, operator_options)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [req.clientMessageId, streamKey(req.stream), req.stream, req.spaceId, destinationKey(req.spaceId), hash, req.kind, encoded],
  );
  await tx.rows('INSERT INTO job_inputs (job_id, revision, client_message_id, request_hash, ledger_id) VALUES ($1, 1, $2, $3, $4)', [job!.id, req.clientMessageId, hash, ledgerId]);
  await jobEvent(tx, job!.id, 'accepted');
  return { kind: 'accepted', job: (await loadJob(tx, job!.id))!, replay: false };
}

const FINISHED: ReadonlySet<string> = new Set(['done', 'failed', 'stopped', 'forgotten']);

async function steer(tx: Tx, id: JobId, message: { readonly clientMessageId: string; readonly text: string }): Promise<JobSteerResult> {
  const [job] = await tx.rows<{ id: JobId; status: string; stream: StreamRef; revision: number }>('SELECT id, status, stream, revision FROM jobs WHERE id = $1 FOR UPDATE', [id]);
  if (!job) return { kind: 'not_found' };
  const hash = requestHash('steer', message.text);
  const prior = await priorInput(tx, message.clientMessageId);
  if (prior) {
    if (prior.job_id !== id || prior.request_hash !== hash) return { kind: 'conflict', why: 'different_content' };
    return { kind: 'steered', job: (await loadJob(tx, id))!, replay: true };
  }
  if (FINISHED.has(job.status)) return { kind: 'finished', job: (await loadJob(tx, id))! };
  if (await idInUse(tx, message.clientMessageId)) return { kind: 'conflict', why: 'id_in_use' };
  const ledgerId = await saveUserMessage(tx, job.stream, message.clientMessageId, message.text);
  const revision = job.revision + 1;
  await tx.rows('INSERT INTO job_inputs (job_id, revision, client_message_id, request_hash, ledger_id) VALUES ($1, $2, $3, $4, $5)', [id, revision, message.clientMessageId, hash, ledgerId]);
  await tx.rows(`UPDATE jobs SET revision = $2, updated_at = now(),
    run_after = CASE WHEN status = 'waiting_capacity' THEN now() ELSE run_after END,
    status = CASE WHEN status = 'waiting_capacity' THEN 'queued' ELSE status END WHERE id = $1`, [id, revision]);
  await jobEvent(tx, id, 'steered');
  return { kind: 'steered', job: (await loadJob(tx, id))!, replay: false };
}

/** Runs one guarded status change and records its event only when a row actually moved. */
async function transition(tx: Tx, id: JobId, update: string, event: string): Promise<JobView | null> {
  const moved = await tx.rows(`${update} RETURNING id`, [id]);
  if (moved.length > 0) await jobEvent(tx, id, event);
  return loadJob(tx, id);
}

const STOP = `UPDATE jobs SET status = 'stopped', lease_owner = NULL, lease_expires_at = NULL, finished_at = now(), updated_at = now()
  WHERE id = $1 AND status IN ('queued', 'running', 'waiting_capacity')`;
const RETRY = `UPDATE jobs SET status = 'queued', failures = 0, error = NULL, run_after = now(), finished_at = NULL, updated_at = now()
  WHERE id = $1 AND status = 'failed' AND responsibility_id IS NULL AND run_mode IN ('background', 'routine')`;
const SEEN = 'UPDATE jobs SET seen_at = now() WHERE id = $1 AND seen_at IS NULL';

async function changes(sql: Sql, after: number): Promise<JobChanges> {
  const [clock] = await sql.rows<{ seq: number | null }>('SELECT max(seq) AS seq FROM job_events');
  const latest = clock?.seq ?? 0;
  if (after <= 0 || after > latest) {
    const recent = await sql.rows<{ id: string }>(
      `SELECT id FROM jobs WHERE run_mode IN ('background', 'routine') ORDER BY created_at DESC, id DESC LIMIT ${RECENT}`,
    );
    return { cursor: latest, jobs: await loadJobs(sql, recent.map((r) => r.id)) };
  }
  const changed = await sql.rows<{ job_id: string; seq: number }>(
    `SELECT e.job_id, max(e.seq) AS seq FROM job_events e
     JOIN jobs j ON j.id = e.job_id
     WHERE e.seq > $1 AND j.run_mode IN ('background', 'routine')
     GROUP BY e.job_id ORDER BY 2 LIMIT ${PAGE}`,
    [after],
  );
  const cursor = changed.length === PAGE ? changed[PAGE - 1]!.seq : latest;
  return { cursor, jobs: await loadJobs(sql, changed.map((r) => r.job_id)) };
}

export function jobsUserPort(db: Db): JobsUserPort {
  return {
    accept: (req) => db.mutate((tx) => accept(tx, req)),
    steer: (id, message) => db.mutate((tx) => steer(tx, id, message)),
    stop: (id) => db.mutate((tx) => transition(tx, id, STOP, 'stopped')),
    retry: (id) => db.mutate((tx) => transition(tx, id, RETRY, 'retried')),
    seen: (id) => db.mutate((tx) => transition(tx, id, SEEN, 'seen')),
    get: (id) => db.read((sql) => loadJob(sql, id)),
    changes: (after) => db.read((sql) => changes(sql, after)),
  };
}
