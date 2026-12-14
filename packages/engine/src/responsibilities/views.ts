/** The shared context for every operation, and the readers that turn rows into views. */
import type { GateContext } from '@liberty/domain';
import type { Db, Sql } from '../db/pool';
import { usageToday } from './budget';
import type { AutomationView, BriefingView, ResponsibilityView, ReviewItemView, Row } from './model';
import { RESPONSIBILITY_COLUMNS, automationOf, briefingOf, healthOf, iso, lockResponsibility, refuse, reviewItemOf, termsOf } from './model';
import type { Result } from './model';
import { ok } from './model';
import type { Terms } from './terms';

export interface Ctx {
  readonly db: Db;
  readonly now: () => number;
  readonly activity: () => GateContext['activity'];
  /** How long a read of the dashboard may hold its claim before another worker may take over. */
  readonly leaseMs: number;
}

export const AUTOMATION_COLUMNS = 'id, kind, title, why, created_by, responsibility_id, status, rule, event, action, next_due_at, last_fired_at, fire_count, origin, created_at';
export const ITEM_COLUMNS = 'id, responsibility_id, change_kind, subject_key, title, detail, sources, notify, status, resolution, follow_up, created_at, resolved_at, read_at';
export const BRIEFING_COLUMNS = 'id, responsibility_id, kind, summary, item_ids, quiet, created_at, read_at';

export async function automationsOf(sql: Sql, responsibilityId: string): Promise<readonly AutomationView[]> {
  const rows = await sql.rows<Row>(`SELECT ${AUTOMATION_COLUMNS} FROM automations WHERE responsibility_id = $1 AND status IN ('proposed', 'active', 'paused') ORDER BY created_at, id`, [responsibilityId]);
  return rows.map(automationOf);
}

export async function viewOf(sql: Sql, r: Row, nowMs: number): Promise<ResponsibilityView> {
  const id = String(r['id']);
  const terms = termsOf(r['terms']);
  const rules = await automationsOf(sql, id);
  const state = (await sql.rows<Row>('SELECT * FROM responsibility_state WHERE responsibility_id = $1', [id]))[0];
  const open = (await sql.rows<{ n: number }>("SELECT count(*)::int AS n FROM review_items WHERE responsibility_id = $1 AND status = 'open'", [id]))[0]?.n ?? 0;
  const nextCheck = rules
    .filter((rule) => (rule.action.do === 'pipeline.check' || rule.action.do === 'routine.run') && rule.status === 'active' && rule.nextDueAt !== null)
    .map((rule) => rule.nextDueAt as string)
    .sort()[0];
  const optional = (k: string): string | null => (r[k] === null || r[k] === undefined ? null : String(r[k]));
  return {
    id,
    status: r['status'] as ResponsibilityView['status'],
    terms,
    pendingTerms: (r['pending_terms'] as ResponsibilityView['pendingTerms']) ?? null,
    proposedBy: r['proposed_by'] as ResponsibilityView['proposedBy'],
    tainted: r['tainted'] === true,
    origin: (r['origin'] as ResponsibilityView['origin']) ?? null,
    createdAt: String(r['created_at']),
    acceptedAt: optional('accepted_at'),
    prospectingPaused: state?.prospecting_paused === true,
    lastProspectJobAt: state?.last_prospect_job_at ? new Date(String(state.last_prospect_job_at)).toISOString() : null,
    pausedAt: optional('paused_at'),
    endedAt: optional('ended_at'),
    endReason: optional('end_reason'),
    health: healthOf(state, rules, nowMs),
    openItems: open,
    nextCheckAt: nextCheck ?? null,
    compiledSkillId: optional('compiled_skill_id'),
    eventTrigger: optional('event_trigger'),
    lastDigestHash: optional('last_digest_hash'),
    quietWhenUnchanged: r['quiet_when_unchanged'] !== false,
    rules,
    usage: await usageToday(sql, id, terms.limits, terms.tz, nowMs),
  };
}

export async function loadView(sql: Sql, id: string, nowMs: number): Promise<ResponsibilityView | null> {
  const row = (await sql.rows<Row>(`SELECT ${RESPONSIBILITY_COLUMNS} FROM responsibilities WHERE id = $1`, [id]))[0];
  return row ? viewOf(sql, row, nowMs) : null;
}

export async function listViews(sql: Sql, nowMs: number): Promise<readonly ResponsibilityView[]> {
  const rows = await sql.rows<Row>(`SELECT ${RESPONSIBILITY_COLUMNS} FROM responsibilities WHERE status <> 'declined' ORDER BY created_at DESC, id LIMIT 50`);
  const views: ResponsibilityView[] = [];
  for (const row of rows) views.push(await viewOf(sql, row, nowMs));
  return views;
}

export async function viewAfter(sql: Sql, id: string, nowMs: number): Promise<Result<ResponsibilityView>> {
  const view = await loadView(sql, id, nowMs);
  return view ? ok(view) : refuse('not_found');
}

export async function lockedTerms(sql: Sql, id: string): Promise<{ readonly row: Row; readonly terms: Terms } | null> {
  const row = await lockResponsibility(sql, id);
  return row ? { row, terms: termsOf(row['terms']) } : null;
}

export async function itemRow(sql: Sql, id: string): Promise<ReviewItemView | null> {
  const row = (await sql.rows<Row>(`SELECT ${ITEM_COLUMNS} FROM review_items WHERE id = $1`, [id]))[0];
  return row ? reviewItemOf(row) : null;
}

export async function briefingRow(sql: Sql, id: string): Promise<BriefingView | null> {
  const row = (await sql.rows<Row>(`SELECT ${BRIEFING_COLUMNS} FROM briefings WHERE id = $1`, [id]))[0];
  return row ? briefingOf(row) : null;
}

export { iso };
