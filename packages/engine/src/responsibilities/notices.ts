/**
 * Notifications as durable decisions. A row is stored by event and device, so a replay never alerts twice.
 * Release re-reads current state inside the transaction that claims it: a follow-up resolved or read in
 * the meantime, a paused or ended responsibility, a cancelled reminder, and quiet hours are all honoured
 * after a restart exactly as before it.
 */
import type { Instant } from '@liberty/domain';
import type { Sql, Tx } from '../db/pool';
import { GLOBAL_SCOPE, responsibilityScope, spend } from './budget';
import type { DeliveryFacts, NotifyClass } from './delivery-policy';
import { decideDelivery } from './delivery-policy';
import type { NotificationPrefs, Result, Row } from './model';
import { iso, ok, refuse, termsOf } from './model';
import { parseQuietHours } from './time-rule';
import type { Terms } from './terms';
import type { Notice, NoticeOutcome } from './types';
import type { Ctx } from './views';

export interface NoticeSpec {
  readonly eventKey: string;
  readonly class: NotifyClass;
  readonly responsibilityId?: string;
  readonly automationId?: string;
  readonly itemIds?: readonly string[];
  readonly briefingId?: string;
  readonly earliestMs: number;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly nowMs: number;
}

export async function enqueueNotice(tx: Tx, n: NoticeSpec): Promise<void> {
  await tx.rows(
    `INSERT INTO notifications (event_key, class, responsibility_id, automation_id, review_item_ids, briefing_id, earliest_at, payload, created_at)
     VALUES ($1, $2, $3, $4, $5::uuid[], $6, $7, $8, $9) ON CONFLICT (event_key, device) DO NOTHING`,
    [n.eventKey, n.class, n.responsibilityId ?? null, n.automationId ?? null, n.itemIds ?? [], n.briefingId ?? null, iso(n.earliestMs), JSON.stringify(n.payload), iso(n.nowMs)],
  );
}

export const DEFAULT_PREFS: NotificationPrefs = { quietHours: null, quietAppliesToReminders: false, globalNotificationsPerDay: 12 };

export async function readPrefs(sql: Sql): Promise<NotificationPrefs> {
  const row = (await sql.rows<{ prefs: NotificationPrefs }>('SELECT prefs FROM notification_prefs'))[0];
  return row ? { ...DEFAULT_PREFS, ...row.prefs } : DEFAULT_PREFS;
}

export async function writePrefs(c: Ctx, raw: unknown): Promise<Result<NotificationPrefs>> {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const quiet = parseQuietHours(o['quietHours'] ?? null);
  const cap = o['globalNotificationsPerDay'];
  if ('issues' in quiet) return refuse('invalid', quiet.issues);
  if (typeof o['quietAppliesToReminders'] !== 'boolean') return refuse('invalid', ['quietAppliesToReminders must be true or false']);
  if (typeof cap !== 'number' || !Number.isInteger(cap) || cap < 0 || cap > 100) return refuse('invalid', ['globalNotificationsPerDay must be a whole number from 0 to 100']);
  const prefs: NotificationPrefs = { quietHours: quiet.quiet, quietAppliesToReminders: o['quietAppliesToReminders'], globalNotificationsPerDay: cap };
  await c.db.mutate((tx) =>
    tx.rows(
      `INSERT INTO notification_prefs (prefs, updated_at) VALUES ($1, $2)
       ON CONFLICT (singleton) DO UPDATE SET prefs = EXCLUDED.prefs, updated_at = EXCLUDED.updated_at`,
      [JSON.stringify(prefs), iso(c.now())],
    ),
  );
  return ok(prefs);
}

interface NoticeRow extends Row {
  readonly id: string;
  readonly class: NotifyClass;
  readonly responsibility_id: string | null;
  readonly automation_id: string | null;
  readonly review_item_ids: readonly string[];
  readonly briefing_id: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly created_at: string;
  readonly event_key: string;
}

async function itemStates(sql: Sql, ids: readonly string[]): Promise<{ readonly resolved: boolean; readonly read: boolean }> {
  if (ids.length === 0) return { resolved: false, read: false };
  const rows = await sql.rows<{ status: string; read_at: string | null }>('SELECT status, read_at FROM review_items WHERE id = ANY($1::uuid[])', [ids]);
  return { resolved: rows.every((r) => r.status !== 'open'), read: rows.length > 0 && rows.every((r) => r.read_at !== null) };
}

async function briefingRead(sql: Sql, id: string | null): Promise<boolean> {
  if (id === null) return false;
  const row = (await sql.rows<{ read_at: string | null }>('SELECT read_at FROM briefings WHERE id = $1', [id]))[0];
  return row?.read_at != null;
}

async function decisionHandled(sql: Sql, payload: Readonly<Record<string, unknown>>): Promise<boolean> {
  if (payload['kind'] !== 'approval' || typeof payload['decision'] !== 'string') return false;
  const rows = await sql.rows<{ status: string }>('SELECT status FROM decisions WHERE id = $1', [payload['decision']]);
  return rows.length === 0 || rows[0]!.status !== 'pending';
}

/** The leading run of recent alerts the owner never opened, so back-off grows only while they are ignored. */
async function ignoredStreak(sql: Sql): Promise<number> {
  const recent = await sql.rows<{ review_item_ids: string[]; briefing_id: string | null; payload: Readonly<Record<string, unknown>> }>(
    "SELECT review_item_ids, briefing_id, payload FROM notifications WHERE class <> 'requested' AND status = 'sent' ORDER BY decided_at DESC LIMIT 5",
  );
  let streak = 0;
  for (const n of recent) {
    const seen = (await itemStates(sql, n.review_item_ids)).read || (await briefingRead(sql, n.briefing_id)) || (await decisionHandled(sql, n.payload));
    if (seen) break;
    streak += 1;
  }
  return streak;
}

async function lastNudge(sql: Sql): Promise<string | null> {
  const row = (await sql.rows<{ at: string | null }>("SELECT max(decided_at) AS at FROM notifications WHERE class <> 'requested' AND status = 'sent'"))[0];
  return row?.at ?? null;
}

interface Owner {
  readonly status: string;
  readonly terms: Terms;
}

async function ownerOf(sql: Sql, id: string | null): Promise<Owner | null> {
  if (id === null) return null;
  const row = (await sql.rows<Row>('SELECT status, terms FROM responsibilities WHERE id = $1', [id]))[0];
  return row ? { status: String(row['status']), terms: termsOf(row['terms']) } : null;
}

/** The owner's own quiet hours win over the global ones; the zone follows whichever applies. */
function whenOf(owner: Owner | null, prefs: NotificationPrefs): { readonly tz: string; readonly quiet: DeliveryFacts['quiet'] } {
  if (owner !== null) return { tz: owner.terms.tz, quiet: owner.terms.notify.quietHours ?? prefs.quietHours };
  return { tz: prefs.quietHours?.tz ?? 'UTC', quiet: prefs.quietHours };
}

const isInactive = (row: NoticeRow, owner: Owner | null): boolean => row.class !== 'requested' && owner !== null && owner.status !== 'active';

async function gateOf(c: Ctx, sql: Sql): Promise<DeliveryFacts['gate']> {
  const last = await lastNudge(sql);
  return { activity: c.activity(), lastNudge: last === null ? null : (last as Instant), ignoredStreak: await ignoredStreak(sql) };
}

async function factsOf(c: Ctx, sql: Sql, row: NoticeRow, owner: Owner | null, prefs: NotificationPrefs, nowMs: number): Promise<DeliveryFacts> {
  const states = await itemStates(sql, row.review_item_ids);
  return {
    class: row.class,
    nowMs,
    ageMs: nowMs - Date.parse(row.created_at),
    ...whenOf(owner, prefs),
    quietAppliesToReminders: prefs.quietAppliesToReminders,
    inactive: isInactive(row, owner),
    resolved: states.resolved,
    read: states.read || (await briefingRead(sql, row.briefing_id)),
    gate: await gateOf(c, sql),
    subject: row.event_key,
  };
}

async function withinBudget(tx: Tx, row: NoticeRow, owner: Owner | null, prefs: NotificationPrefs, tz: string, nowMs: number): Promise<boolean> {
  if (row.class === 'requested') return true;
  const mine = owner === null || row.responsibility_id === null || (await spend(tx, responsibilityScope(row.responsibility_id), 'notifications', tz, nowMs, owner.terms.limits.notificationsPerDay));
  return mine && (await spend(tx, GLOBAL_SCOPE, 'notifications', tz, nowMs, prefs.globalNotificationsPerDay));
}

const mark = (tx: Tx, id: string, status: string, reason: string | null, nowMs: number) =>
  tx.rows('UPDATE notifications SET status = $2, reason = $3, decided_at = $4 WHERE id = $1', [id, status, reason, iso(nowMs)]);

/** A notice names only that something needs attention. Names and draft text never reach the lock screen. */
export function noticeOf(row: NoticeRow): Notice {
  const kind = row.payload['kind'];
  if (kind === 'approval') {
    const id = String(row.payload.decision);
    return {id:row.id, class:row.class, title:'Liber', body:'One decision needs your review.', tag:`decision-${id}`,
      url:`/?room=liber&panel=activity&decision=${encodeURIComponent(id)}`};
  }
  if (kind === 'reminder') return reminderNotice(row);
  return kind === 'briefing' ? briefingNotice(row) : decisionNotice(row);
}

/**
 * Where a tap lands: the panel that holds the thing, then the thing. The panel is named, so the page never has to guess
 * it, and an id the row does not have is left out rather than sent empty.
 */
function noticeUrl(panel: 'automations' | 'responsibilities', ids: Readonly<Record<string, string | null | undefined>>): string {
  const params = new URLSearchParams({ room: 'liber', panel });
  for (const [key, id] of Object.entries(ids)) if (id) params.set(key, id);
  return `/?${params.toString()}`;
}

function reminderNotice(row: NoticeRow): Notice {
  const preview = row.payload['preview'] === true;
  const id = row.automation_id ?? row.id;
  return {
    id: row.id,
    class: row.class,
    title: preview ? 'Reminder' : 'Liber',
    body: preview ? String(row.payload['title']) : 'A reminder you set is due.',
    url: noticeUrl('automations', { reminder: row.automation_id }),
    tag: `reminder-${id}`,
  };
}

function briefingNotice(row: NoticeRow): Notice {
  const id = row.briefing_id ?? row.id;
  const url = noticeUrl('responsibilities', { responsibility: row.responsibility_id, briefing: row.briefing_id });
  return { id: row.id, class: row.class, title: 'Liber', body: 'Your briefing is ready.', url, tag: `briefing-${id}` };
}

function decisionNotice(row: NoticeRow): Notice {
  const id = row.review_item_ids[0] ?? row.id;
  const url = noticeUrl('responsibilities', { responsibility: row.responsibility_id, item: row.review_item_ids[0] });
  return { id: row.id, class: row.class, title: 'Liber', body: 'Something needs your decision.', url, tag: `item-${id}` };
}

async function decideOne(c: Ctx, tx: Tx, row: NoticeRow, prefs: NotificationPrefs, nowMs: number): Promise<Notice | null> {
  if (await obsolete(tx,row,nowMs)) {
    await mark(tx,row.id,'suppressed','resolved',nowMs);
    return null;
  }
  const owner = await ownerOf(tx, row.responsibility_id);
  const facts = await factsOf(c, tx, row, owner, prefs, nowMs);
  const verdict = decideDelivery(facts);
  if (verdict.act === 'suppress') {
    await mark(tx, row.id, 'suppressed', verdict.reason, nowMs);
    return null;
  }
  if (verdict.act === 'defer') {
    await tx.rows('UPDATE notifications SET earliest_at = $2, reason = $3 WHERE id = $1', [row.id, iso(verdict.untilMs), verdict.reason]);
    return null;
  }
  if (!(await withinBudget(tx, row, owner, prefs, facts.tz, nowMs))) {
    await mark(tx, row.id, 'suppressed', 'budget', nowMs);
    return null;
  }
  await tx.rows("UPDATE notifications SET status = 'sending', claimed_at = $2, attempts = attempts + 1 WHERE id = $1", [row.id, iso(nowMs)]);
  return noticeOf(row);
}

/** A claim whose sender never reported back: a requested reminder is retried, anything else is not repeated. */
async function reviveStuck(tx: Tx, c: Ctx, nowMs: number): Promise<void> {
  const cutoff = iso(nowMs - c.leaseMs);
  await tx.rows("UPDATE notifications SET status = 'pending', reason = 'interrupted' WHERE status = 'sending' AND class = 'requested' AND dispatch_started_at IS NULL AND attempts < 3 AND claimed_at < $1", [cutoff]);
  await tx.rows("UPDATE notifications SET status = 'failed', reason = 'interrupted', decided_at = $2 WHERE status = 'sending' AND claimed_at < $1", [cutoff, iso(nowMs)]);
}

export async function claimNotices(c: Ctx, max: number): Promise<readonly Notice[]> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    await reviveStuck(tx, c, nowMs);
    await tx.rows(`INSERT INTO notifications(event_key,class,earliest_at,payload,created_at)
      SELECT 'approval:' || id::text || ':' || revision, 'decision', created_at,
        jsonb_build_object('kind','approval','decision',id,'revision',revision),created_at
      FROM decisions WHERE status = 'pending' AND expires_at > $1
      ON CONFLICT(event_key,device) DO NOTHING`, [iso(nowMs)]);
    const due = await tx.rows<NoticeRow>(
      `SELECT id, event_key, class, responsibility_id, automation_id, review_item_ids, briefing_id, payload, created_at
       FROM notifications WHERE status = 'pending' AND earliest_at <= $1 ORDER BY earliest_at, id LIMIT $2 FOR UPDATE`,
      [iso(nowMs), max],
    );
    const prefs = await readPrefs(tx);
    const out: Notice[] = [];
    for (const row of due) {
      const notice = await decideOne(c, tx, row, prefs, nowMs);
      if (notice) out.push(notice);
    }
    return out;
  });
}

export async function finishNotice(c: Ctx, id: string, outcome: NoticeOutcome): Promise<void> {
  await c.db.mutate(async (tx) => {
    const nowMs = c.now();
    if ('error' in outcome) {
      await tx.rows("UPDATE notifications SET status = 'failed', reason = $2, decided_at = $3 WHERE id = $1 AND status = 'sending'", [id, outcome.error.slice(0, 200), iso(nowMs)]);
      return;
    }
    const status = outcome.sent > 0 ? 'sent' : 'undeliverable';
    await tx.rows('UPDATE notifications SET status = $2, delivered_devices = $3, decided_at = $4 WHERE id = $1 AND status = $5', [id, status, outcome.sent, iso(nowMs), 'sending']);
  });
}

async function obsolete(tx: Tx, row: NoticeRow, nowMs: number): Promise<boolean> {
  if (row.payload.kind === 'approval') {
    const pending = await tx.rows("SELECT 1 FROM decisions WHERE id = $1 AND revision = $2 AND status = 'pending' AND expires_at > $3", [row.payload.decision,row.payload.revision,iso(nowMs)]);
    return !pending.length;
  }
  if (row.automation_id && row.payload.kind === 'reminder') {
    return !(await tx.rows("SELECT 1 FROM automations WHERE id = $1 AND status IN ('active','done')", [row.automation_id])).length;
  }
  return false;
}

export async function beginNotice(c: Ctx, id: string): Promise<boolean> {
  return c.db.mutate(async tx => {
    const [row] = await tx.rows<NoticeRow>("SELECT * FROM notifications WHERE id = $1 AND status = 'sending' AND dispatch_started_at IS NULL FOR UPDATE", [id]);
    if (!row) return false;
    const now = c.now();
    const owner = await ownerOf(tx,row.responsibility_id);
    const items = await itemStates(tx,row.review_item_ids);
    if (isInactive(row,owner) || items.read || items.resolved || await briefingRead(tx,row.briefing_id) || await obsolete(tx,row,now)) {
      await mark(tx,id,'suppressed','no longer current',now);
      return false;
    }
    await tx.rows('UPDATE notifications SET dispatch_started_at = $2 WHERE id = $1', [id,iso(now)]);
    return true;
  });
}
