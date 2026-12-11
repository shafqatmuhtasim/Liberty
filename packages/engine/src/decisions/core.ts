/** Shared plumbing for the decision store: the context, row locking, the audit trail, and views. */
import type { Db, Sql } from '../db/pool';
import type { AccountConfig, DecisionView, GrantView, HistoryEntry, Refusal, TransitionResult } from './model';
import { hashOf, sha256 } from './canonical';
import type { OperationSpec } from './operations';
import { resolveOperation } from './operations';
import type { DecisionRow } from './present';
import { DECISION_COLUMNS, toView } from './present';
import type { GrantRecord } from './grants';

export interface DecisionConfig {
  /** Read on every call, so a connector change in Settings applies at once. */
  readonly accounts: () => readonly AccountConfig[];
  readonly now?: () => Date;
  /** How long a proposal waits for the owner. */
  readonly ttlMs?: number;
  /** How long an approval stays good for dispatch. After it, the owner has to look again. */
  readonly approvalWindowMs?: number;
  /** How long a dispatch attempt may hold its claim before it is treated as interrupted. */
  readonly leaseMs?: number;
}

export interface Ctx {
  readonly db: Db;
  readonly accounts: () => readonly AccountConfig[];
  readonly now: () => Date;
  readonly ttlMs: number;
  readonly approvalWindowMs: number;
  readonly leaseMs: number;
}

export const MINUTE = 60_000;

export function makeCtx(db: Db, cfg: DecisionConfig): Ctx {
  return {
    db,
    accounts: cfg.accounts,
    now: cfg.now ?? (() => new Date()),
    ttlMs: cfg.ttlMs ?? 24 * 60 * MINUTE,
    approvalWindowMs: cfg.approvalWindowMs ?? 30 * MINUTE,
    leaseMs: cfg.leaseMs ?? 2 * MINUTE,
  };
}

export const iso = (d: Date): string => d.toISOString();

/** The one hash an approval names: everything the owner saw and everything dispatch will send. */
export function bindingHash(row: Pick<DecisionRow, 'account' | 'provider' | 'operation' | 'target_kind' | 'target_id' | 'target_revision' | 'expires_at' | 'payload'>): string {
  return hashOf({
    account: row.account,
    provider: row.provider,
    operation: row.operation,
    target: { kind: row.target_kind, id: row.target_id, revision: row.target_revision },
    expiresAt: new Date(row.expires_at).toISOString(),
    payload: row.payload,
  });
}

/** Stable across retries of one payload, so a provider that dedupes on it returns the first result. */
export const operationKeyOf = (id: string, hash: string): string => `lbr_${sha256(`${id}:${hash}`).slice(0, 40)}`;

export async function lockRow(sql: Sql, id: string): Promise<DecisionRow | null> {
  const [row] = await sql.rows<DecisionRow>(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE id = $1 FOR UPDATE`, [id]);
  return row ?? null;
}

export async function readRow(sql: Sql, id: string): Promise<DecisionRow | null> {
  const [row] = await sql.rows<DecisionRow>(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE id = $1`, [id]);
  return row ?? null;
}

export async function record(sql: Sql, id: string, kind: string, actor: string, detail: Readonly<Record<string, unknown>> = {}): Promise<void> {
  await sql.rows('INSERT INTO decision_events (decision_id, kind, actor, detail) VALUES ($1, $2, $3, $4::jsonb)', [id, kind, actor, JSON.stringify(detail)]);
}

export function specOf(c: Ctx, row: Pick<DecisionRow, 'account' | 'operation'>): OperationSpec | null {
  const res = resolveOperation(c.accounts(), row.account, row.operation);
  return res.ok ? res.spec : null;
}

export async function historyOf(sql: Sql, id: string): Promise<readonly HistoryEntry[]> {
  const rows = await sql.rows<HistoryEntry>('SELECT at, kind, actor, detail FROM decision_events WHERE decision_id = $1 ORDER BY id DESC LIMIT 20', [id]);
  return rows.reverse();
}

export async function viewOf(c: Ctx, sql: Sql, row: DecisionRow): Promise<DecisionView> {
  const account = c.accounts().find((a) => a.id === row.account);
  const grantable = specOf(c, row)?.risk === 'standard';
  return toView(row, account, grantable, c.now(), await historyOf(sql, row.id));
}

export const refusal = (why: Refusal, issues: readonly string[] = [], decision: DecisionView | null = null): TransitionResult => ({ kind: 'refused', why, decision, issues });

export interface GrantRow {
  readonly id: string;
  readonly account: string;
  readonly provider: string;
  readonly operation: string;
  readonly scope: { readonly targets: readonly string[] | null; readonly recipients: readonly string[] | null };
  readonly max_uses: number | null;
  readonly note: string;
  readonly created_by: string;
  readonly created_at: string;
  readonly expires_at: string;
  readonly revoked_at: string | null;
  readonly uses: number;
}

export const GRANT_SELECT = `SELECT g.id, g.account, g.provider, g.operation, g.scope, g.max_uses, g.note, g.created_by, g.created_at, g.expires_at, g.revoked_at,
  (SELECT count(*)::int FROM decision_grant_uses u WHERE u.grant_id = g.id) AS uses FROM decision_grants g`;

export const grantRecord = (g: GrantRow): GrantRecord => ({
  id: g.id,
  account: g.account,
  operation: g.operation,
  scope: g.scope,
  maxUses: g.max_uses,
  uses: g.uses,
  expiresAt: g.expires_at,
  revokedAt: g.revoked_at,
});

export function grantView(c: Ctx, g: GrantRow): GrantView {
  const account = c.accounts().find((a) => a.id === g.account);
  return {
    id: g.id,
    account: { id: g.account, label: account?.label ?? g.account },
    operation: g.operation,
    scope: g.scope,
    maxUses: g.max_uses,
    uses: g.uses,
    note: g.note,
    createdBy: g.created_by,
    createdAt: g.created_at,
    expiresAt: g.expires_at,
    revokedAt: g.revoked_at,
    active: g.revoked_at === null && Date.parse(g.expires_at) > c.now().getTime() && (g.max_uses === null || g.uses < g.max_uses),
  };
}
