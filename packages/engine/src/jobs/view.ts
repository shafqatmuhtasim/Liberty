import type { Instant, LedgerId, RunMode, SpaceId, StreamRef } from '@liberty/domain';
import { sealExternalText, unsealExternalText } from '@liberty/domain';
import type { Sql } from '../db/pool';
import type { JobId, JobResultView, JobStatus, JobView } from '../job-ports';

export interface JobRow {
  id: JobId;
  kind: string;
  run_mode: RunMode;
  parent_job_id: JobId | null;
  fanout_group_id: string | null;
  status: JobStatus;
  stream: StreamRef;
  space_id: SpaceId | null;
  revision: number;
  checkpoint_revision: number | null;
  attempt: number;
  steps_done: number;
  progress: string;
  error: string | null;
  seen_at: string | null;
  created_at: Instant;
  updated_at: Instant;
  finished_at: Instant | null;
  run_after: Instant;
  request_ledger_id: LedgerId | null;
  r_id: string | null;
  r_title: string | null;
  r_body: string | null;
  r_artifact: string | null;
  r_space: SpaceId | null;
  r_ledger: LedgerId | null;
  r_revision: number | null;
  r_at: Instant | null;
}

const VIEW_SQL = `
  SELECT j.id, j.kind, j.run_mode, j.parent_job_id, j.fanout_group_id, j.status, j.stream, j.space_id, j.revision, j.checkpoint_revision, j.attempt, j.steps_done,
         j.progress, j.error, j.seen_at, j.created_at, j.updated_at, j.finished_at, j.run_after,
         (SELECT ledger_id FROM job_inputs WHERE job_id = j.id AND revision = 1) AS request_ledger_id,
         r.id AS r_id, r.title AS r_title, r.body AS r_body, r.artifact_id AS r_artifact, r.space_id AS r_space,
         r.ledger_id AS r_ledger, r.revision AS r_revision, r.created_at AS r_at
  FROM jobs j LEFT JOIN job_results r ON r.job_id = j.id`;

function resultOf(r: JobRow): JobResultView | null {
  if (r.r_id === null || r.r_ledger === null) return null;
  return {
    id: r.r_id,
    title: sealExternalText(r.r_title ?? ''),
    body: sealExternalText(r.r_body ?? ''),
    artifactId: r.r_artifact,
    spaceId: r.r_space,
    ledgerId: r.r_ledger,
    revision: r.r_revision ?? 0,
    at: r.r_at ?? r.updated_at,
  };
}

export function toJobView(r: JobRow): JobView {
  return {
    id: r.id,
    kind: r.kind,
    runMode: r.run_mode,
    parentJobId: r.parent_job_id,
    fanoutGroupId: r.fanout_group_id,
    status: r.status,
    stream: r.stream,
    spaceId: r.space_id,
    revision: r.revision,
    checkpointRevision: r.checkpoint_revision,
    attempt: r.attempt,
    stepsDone: r.steps_done,
    progress: sealExternalText(r.progress),
    error: r.error === null ? null : sealExternalText(r.error),
    requestLedgerId: r.request_ledger_id,
    result: resultOf(r),
    seen: r.seen_at !== null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    finishedAt: r.finished_at,
    runAfter: r.run_after,
  };
}

export async function loadJobs(sql: Sql, ids: readonly string[]): Promise<JobView[]> {
  if (ids.length === 0) return [];
  const rows = await sql.rows<JobRow>(`${VIEW_SQL} WHERE j.id = ANY($1::uuid[])`, [ids]);
  const byId = new Map(rows.map((r) => [r.id as string, toJobView(r)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function loadJob(sql: Sql, id: string): Promise<JobView | null> {
  return (await loadJobs(sql, [id]))[0] ?? null;
}

/** The JSON shape of a job. Its step-authored strings are external: the client seals them again on arrival. */
export interface JobWire extends Omit<JobView, 'progress' | 'error' | 'result'> {
  readonly progress: string;
  readonly error: string | null;
  readonly result: (Omit<JobResultView, 'title' | 'body'> & { readonly title: string; readonly body: string }) | null;
}

export function serializeJobView(job: JobView): JobWire {
  const { progress, error, result, ...rest } = job;
  return {
    ...rest,
    progress: unsealExternalText(progress),
    error: error === null ? null : unsealExternalText(error),
    result: result === null ? null : { ...result, title: unsealExternalText(result.title), body: unsealExternalText(result.body) },
  };
}
