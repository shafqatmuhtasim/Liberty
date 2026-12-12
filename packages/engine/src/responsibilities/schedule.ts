/**
 * Standalone reminders and the scheduler tick. A rule fires at most once per scheduled instant: the
 * (rule, instant) pair is a primary key, so a restart, a second worker or a replayed tick all meet there
 * and exactly one wins. A missed instant fires once, late, and the rule moves on from now; it never
 * replays the backlog. Nothing here calls a model. Legacy free-text triggers are never read.
 */
import { randomUUID } from 'node:crypto';
import type { Tx } from '../db/pool';
import { makeBriefing } from './briefing';
import { enqueueCheck } from './checks';
import type { AutomationView, Result, Row } from './model';
import { automationOf, iso, ok, refuse } from './model';
import { enqueueNotice } from './notices';
import { nextOccurrence, parseTimeRule, previousOccurrence } from './time-rule';
import type { TimeRule } from './time-rule';
import type { ReminderInput, TickSummary } from './types';
import type { Ctx } from './views';
import { AUTOMATION_COLUMNS } from './views';

const TITLE_MAX = 120;

function checkReminder(input: ReminderInput): Result<{ readonly title: string; readonly rule: TimeRule }> {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title === '' || title.length > TITLE_MAX) return refuse('invalid', [`title is required (up to ${String(TITLE_MAX)} characters)`]);
  const parsed = parseTimeRule(input.rule);
  return 'issues' in parsed ? refuse('invalid', parsed.issues) : ok({ title, rule: parsed.rule });
}

async function insertReminder(tx: Tx, input: ReminderInput, what: { readonly title: string; readonly rule: TimeRule }, nextMs: number, nowMs: number): Promise<string | undefined> {
  const made = await tx.rows<{ id: string }>(
    `INSERT INTO automations (kind, title, why, created_by, status, rule, action, next_due_at, origin_key, created_at, updated_at)
     VALUES ('reminder', $1, $2, 'owner', 'active', $3, $4, $5, $6, $7, $7) ON CONFLICT (origin_key) DO NOTHING RETURNING id`,
    [what.title, (input.why ?? '').slice(0, 300), JSON.stringify(what.rule), JSON.stringify({ do: 'notify', preview: input.preview === true }), iso(nextMs), input.originKey ?? null, iso(nowMs)],
  );
  if (made[0]) return made[0].id;
  return (await tx.rows<{ id: string }>('SELECT id FROM automations WHERE origin_key = $1', [input.originKey]))[0]?.id;
}

export async function setReminder(c: Ctx, input: ReminderInput): Promise<Result<AutomationView>> {
  const what = checkReminder(input);
  if (!what.ok) return what;
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const next = nextOccurrence(what.value.rule, nowMs);
    if (next === null) return refuse('in_past', ['that time has already passed']);
    const id = await insertReminder(tx, input, what.value, next, nowMs);
    return id === undefined ? refuse('not_found') : viewOf(tx, id);
  });
}

async function viewOf(tx: Tx, id: string): Promise<Result<AutomationView>> {
  const row = (await tx.rows<Row>(`SELECT ${AUTOMATION_COLUMNS} FROM automations WHERE id = $1`, [id]))[0];
  return row ? ok(automationOf(row)) : refuse('not_found');
}

export async function cancelReminder(c: Ctx, id: string): Promise<Result<AutomationView>> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const row = (await tx.rows<{ status: string }>("SELECT status FROM automations WHERE id = $1 AND kind = 'reminder' FOR UPDATE", [id]))[0];
    if (!row) return refuse('not_found');
    if (row.status === 'active') await tx.rows("UPDATE automations SET status = 'cancelled', updated_at = $2 WHERE id = $1", [id, iso(nowMs)]);
    await tx.rows("UPDATE notifications SET status = 'suppressed', reason = 'cancelled', decided_at = $2 WHERE automation_id = $1 AND status = 'pending'", [id, iso(nowMs)]);
    return viewOf(tx, id);
  });
}

export async function listReminders(c: Ctx): Promise<readonly AutomationView[]> {
  const rows = await c.db.read((sql) =>
    sql.rows<Row>(`SELECT ${AUTOMATION_COLUMNS} FROM automations WHERE kind = 'reminder' ORDER BY (status = 'active') DESC, next_due_at NULLS LAST, created_at DESC LIMIT 100`),
  );
  return rows.map(automationOf);
}

interface Due extends Row {
  readonly id: string;
  readonly title: string;
  readonly responsibility_id: string | null;
  readonly next_due_at: string;
  readonly owner_status: string | null;
  readonly action: { readonly do: string; readonly preview?: boolean };
}

/** Inserts the (rule, instant) pair. False means another worker or an earlier tick already fired it. */
async function claimFire(tx: Tx, id: string, key: string, scheduledMs: number, nowMs: number): Promise<boolean> {
  const won = await tx.rows(
    'INSERT INTO automation_fires (automation_id, occurrence_key, scheduled_for, fired_at, late_ms) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING 1',
    [id, key, iso(scheduledMs), iso(nowMs), Math.max(0, nowMs - scheduledMs)],
  );
  return won.length > 0;
}

async function perform(tx: Tx, due: Due, key: string, nowMs: number, summary: { fired: number; checks: number; briefings: number }): Promise<void> {
  const rid = due.responsibility_id;
  if (due.action.do === 'notify') {
    await enqueueNotice(tx, { eventKey: `reminder:${due.id}:${key}`, class: 'requested', automationId: due.id, earliestMs: nowMs, payload: { kind: 'reminder', title: due.title, preview: due.action.preview === true }, nowMs });
    summary.fired += 1;
  } else if (due.action.do === 'pipeline.check' && rid !== null) {
    if (await enqueueCheck(tx, rid, 'schedule', `${due.id}@${key}`, nowMs)) summary.checks += 1;
    summary.fired += 1;
  } else if (due.action.do === 'pipeline.briefing' && rid !== null) {
    if ((await makeBriefing(tx, rid, 'scheduled', key, nowMs)) !== null) summary.briefings += 1;
    summary.fired += 1;
  }
}

async function fireOne(tx: Tx, due: Due, nowMs: number, summary: { fired: number; checks: number; briefings: number }): Promise<void> {
  const parsed = parseTimeRule(due['rule']);
  const rule: TimeRule | null = 'rule' in parsed ? parsed.rule : null;
  const next = rule === null ? null : nextOccurrence(rule, nowMs);
  const scheduledMs = (rule === null ? null : previousOccurrence(rule, nowMs)) ?? Date.parse(due.next_due_at);
  const key = iso(scheduledMs);
  const owned = due.responsibility_id !== null;
  const live = !owned || due.owner_status === 'active';
  await tx.rows('UPDATE automations SET next_due_at = $2, status = $3, last_fired_at = $4, fire_count = fire_count + $5, updated_at = $4 WHERE id = $1', [due.id, next === null ? null : iso(next), next === null ? 'done' : 'active', iso(nowMs), live ? 1 : 0]);
  if (live && (await claimFire(tx, due.id, key, scheduledMs, nowMs))) await perform(tx, due, key, nowMs, summary);
}

async function reconcileQueue(tx: Tx, nowMs: number): Promise<number> {
  const rows = await tx.rows<{ id: string; epoch: number }>(
    `SELECT r.id, r.epoch FROM responsibility_state s JOIN responsibilities r ON r.id = s.responsibility_id
     WHERE s.reconcile_needed AND r.status = 'active' FOR UPDATE OF s`,
  );
  let queued = 0;
  for (const r of rows) {
    if (!(await enqueueCheck(tx, r.id, 'reconcile', `reconcile:${String(r.epoch)}:${randomUUID()}`, nowMs))) continue;
    queued += 1;
    await tx.rows('UPDATE responsibility_state SET reconcile_needed = false WHERE responsibility_id = $1', [r.id]);
  }
  return queued;
}

export async function tick(c: Ctx): Promise<TickSummary> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const due = await tx.rows<Due>(
      `SELECT a.*, r.status AS owner_status FROM automations a LEFT JOIN responsibilities r ON r.id = a.responsibility_id
       WHERE a.status = 'active' AND a.kind <> 'event' AND a.next_due_at <= $1 ORDER BY a.next_due_at, a.id LIMIT 100 FOR UPDATE OF a`,
      [iso(nowMs)],
    );
    const summary = { fired: 0, checks: 0, briefings: 0 };
    const reconciled = await reconcileQueue(tx, nowMs);
    for (const row of due) await fireOne(tx, row, nowMs, summary);
    return { fired: summary.fired, checksQueued: summary.checks + reconciled, briefings: summary.briefings };
  });
}
