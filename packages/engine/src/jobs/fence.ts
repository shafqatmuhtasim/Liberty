import type { SpaceId, StreamRef } from '@liberty/domain';
import type { Tx } from '../db/pool';
import type { JobLease, JobStatus, LeaseState } from '../job-ports';

export interface Fenced {
  readonly status: JobStatus;
  readonly revision: number;
  readonly stream: StreamRef;
  readonly spaceId: SpaceId | null;
  readonly kind: string;
}

/**
 * Locks the job and checks the lease is still the current attempt. Every worker write starts here, so a
 * worker that lost its lease (a restart reclaimed it, or Stop ended it) cannot commit over the new owner.
 */
export async function fence(tx: Tx, lease: JobLease): Promise<Fenced | Exclude<LeaseState, 'held'>> {
  const [row] = await tx.rows<{ status: JobStatus; attempt: number; lease_owner: string | null; revision: number; stream: StreamRef; space_id: SpaceId | null; kind: string }>(
    'SELECT status, attempt, lease_owner, revision, stream, space_id, kind FROM jobs WHERE id = $1 FOR UPDATE',
    [lease.job],
  );
  if (!row) return 'lost';
  if (row.status === 'stopped' || row.status === 'forgotten') return row.status;
  if (row.status !== 'running' || row.attempt !== lease.attempt || row.lease_owner !== lease.worker) return 'lost';
  return { status: row.status, revision: row.revision, stream: row.stream, spaceId: row.space_id, kind: row.kind };
}

export const isHeld = (f: Fenced | Exclude<LeaseState, 'held'>): f is Fenced => typeof f === 'object';
