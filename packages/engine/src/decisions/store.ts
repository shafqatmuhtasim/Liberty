/** SQL for the decision tables. No rules live here: callers decide, this only reads and writes rows. */
import type { Sql } from '../db/pool';
import type { GrantRow } from './core';
import { GRANT_SELECT } from './core';
import type { DecisionRow } from './present';
import { DECISION_COLUMNS } from './present';

export type DecisionPatch = Partial<
  Pick<
    DecisionRow,
    | 'status' | 'approval' | 'approved_at' | 'effect' | 'attempt' | 'lease_token' | 'lease_until' | 'receipt' | 'failure' | 'remote_stage' | 'check_count'
    | 'last_checked_at' | 'decided_at' | 'payload' | 'payload_hash' | 'preview' | 'revision' | 'operation_key'
  >
>;

const JSON_COLUMNS: ReadonlySet<string> = new Set(['approval', 'receipt', 'failure', 'payload', 'preview']);

export async function findByRequest(sql: Sql, requestId: string): Promise<DecisionRow | null> {
  const [row] = await sql.rows<DecisionRow>(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE request_id = $1`, [requestId]);
  return row ?? null;
}

export type NewDecision = Pick<
  DecisionRow,
  | 'id' | 'request_id' | 'request_hash' | 'account' | 'provider' | 'operation' | 'target_kind' | 'target_id' | 'target_revision' | 'payload' | 'payload_hash'
  | 'operation_key' | 'risk' | 'origin' | 'taint' | 'reason' | 'evidence' | 'preview' | 'expires_at'
>;

export async function insertDecision(sql: Sql, d: NewDecision, at: string): Promise<DecisionRow> {
  const [row] = await sql.rows<DecisionRow>(
    `INSERT INTO decisions (id, request_id, request_hash, account, provider, operation, target_kind, target_id, target_revision, payload, payload_hash,
       operation_key, risk, origin, taint, reason, evidence, preview, created_at, expires_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14::jsonb, $15, $16, $17::jsonb, $18::jsonb, $19, $20, $19)
     RETURNING ${DECISION_COLUMNS}`,
    [
      d.id, d.request_id, d.request_hash, d.account, d.provider, d.operation, d.target_kind, d.target_id, d.target_revision, JSON.stringify(d.payload), d.payload_hash,
      d.operation_key, d.risk, JSON.stringify(d.origin), d.taint, d.reason, JSON.stringify(d.evidence), JSON.stringify(d.preview), at, d.expires_at,
    ],
  );
  if (!row) throw new Error('decision insert returned no row');
  return row;
}

/** Writes only the named columns (a closed set by type) and stamps `updated_at`. */
export async function patchDecision(sql: Sql, id: string, set: DecisionPatch, at: string): Promise<DecisionRow> {
  const entries = Object.entries(set);
  const assignments = entries.map(([column], i) => `${column} = $${String(i + 3)}${JSON_COLUMNS.has(column) ? '::jsonb' : ''}`);
  const values = entries.map(([column, value]) => (JSON_COLUMNS.has(column) && value !== null ? JSON.stringify(value) : value));
  const [row] = await sql.rows<DecisionRow>(
    `UPDATE decisions SET ${[...assignments, 'updated_at = $2'].join(', ')} WHERE id = $1 RETURNING ${DECISION_COLUMNS}`,
    [id, at, ...values],
  );
  if (!row) throw new Error(`decision ${id} vanished`);
  return row;
}

export async function listRows(sql: Sql, scope: 'attention' | 'open' | 'recent' | 'all', limit: number): Promise<DecisionRow[]> {
  const where = scope === 'attention' || scope === 'open' ? "WHERE status IN ('pending', 'approved')" : scope === 'recent' ? "WHERE created_at > now() - interval '14 days'" : '';
  return sql.rows<DecisionRow>(`SELECT ${DECISION_COLUMNS} FROM decisions ${where} ORDER BY created_at DESC, id DESC LIMIT ${String(limit)}`);
}

export async function rowsWhere(sql: Sql, where: string, values: readonly unknown[], limit: number): Promise<DecisionRow[]> {
  return sql.rows<DecisionRow>(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE ${where} ORDER BY approved_at, created_at LIMIT ${String(limit)}`, values);
}

export async function activeGrants(sql: Sql, account: string, operation: string): Promise<GrantRow[]> {
  return sql.rows<GrantRow>(`${GRANT_SELECT} WHERE g.account = $1 AND g.operation = $2 AND g.revoked_at IS NULL ORDER BY g.created_at, g.id`, [account, operation]);
}

export async function grantById(sql: Sql, id: string): Promise<GrantRow | null> {
  const [row] = await sql.rows<GrantRow>(`${GRANT_SELECT} WHERE g.id = $1`, [id]);
  return row ?? null;
}

export async function listGrantRows(sql: Sql, limit: number): Promise<GrantRow[]> {
  return sql.rows<GrantRow>(`${GRANT_SELECT} ORDER BY g.created_at DESC, g.id DESC LIMIT ${String(limit)}`);
}

export interface NewGrant {
  readonly account: string;
  readonly provider: string;
  readonly operation: string;
  readonly scope: GrantRow['scope'];
  readonly maxUses: number | null;
  readonly note: string;
  readonly by: string;
  readonly expiresAt: string;
}

export async function insertGrant(sql: Sql, g: NewGrant, at: string): Promise<string> {
  const [row] = await sql.rows<{ id: string }>(
    `INSERT INTO decision_grants (account, provider, operation, scope, max_uses, note, created_by, created_at, expires_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9) RETURNING id`,
    [g.account, g.provider, g.operation, JSON.stringify(g.scope), g.maxUses, g.note, g.by, at, g.expiresAt],
  );
  if (!row) throw new Error('grant insert returned no row');
  return row.id;
}

export async function revokeGrantRow(sql: Sql, id: string, by: string, at: string): Promise<boolean> {
  const rows = await sql.rows<{ id: string }>('UPDATE decision_grants SET revoked_at = $2, revoked_by = $3 WHERE id = $1 AND revoked_at IS NULL RETURNING id', [id, at, by]);
  return rows.length > 0;
}

export async function useGrant(sql: Sql, grantId: string, decisionId: string, at: string): Promise<void> {
  await sql.rows('INSERT INTO decision_grant_uses (grant_id, decision_id, used_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [grantId, decisionId, at]);
}

export async function releaseGrantUse(sql: Sql, decisionId: string): Promise<void> {
  await sql.rows('DELETE FROM decision_grant_uses WHERE decision_id = $1', [decisionId]);
}

/** Approved, still queued decisions that a given grant approved. */
export async function queuedUnderGrant(sql: Sql, grantId: string): Promise<DecisionRow[]> {
  return sql.rows<DecisionRow>(
    `SELECT ${DECISION_COLUMNS} FROM decisions WHERE status = 'approved' AND effect = 'none' AND approval ->> 'kind' = 'grant' AND approval ->> 'grantId' = $1 FOR UPDATE`,
    [grantId],
  );
}
