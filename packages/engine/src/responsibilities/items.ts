/**
 * Review items: how a detected change becomes one item (once), how the owner reads, resolves or dismisses
 * it, and the follow-up handoff that spends the day's budget before anything leaves the engine.
 */
import { hashOf } from '../decisions/canonical';
import type { Sql, Tx } from '../db/pool';
import { responsibilityScope, spend } from './budget';
import type { FollowUpProposal, FollowUpState, Result, ReviewItemView, Row } from './model';
import { iso, ok, refuse, reviewItemOf, termsOf } from './model';
import { enqueueNotice } from './notices';
import type { Change } from './snapshot';
import type { AutomationAction, ChangeKind, EventFilter, ItemNotify, NotifyPreset, Terms } from './terms';
import { parseAutomationAction, parseEventFilter } from './terms';
import type { FollowUpOutcome, ItemFilter } from './types';
import type { Ctx } from './views';
import { ITEM_COLUMNS, itemRow } from './views';

interface Rule {
  readonly id: string;
  readonly event: Extract<EventFilter, { readonly on: 'pipeline.change' }>;
  readonly action: Extract<AutomationAction, { do: 'review_item' }>;
}

export interface Owner {
  readonly id: string;
  readonly terms: Terms;
}

/** The owner's preset and the first-read rule decide how loudly an item is announced. */
export function effectiveNotify(preset: NotifyPreset, wanted: ItemNotify, kind: ChangeKind, first: boolean): ItemNotify {
  if (first || preset === 'quiet') return 'briefing';
  if (preset === 'proactive' && wanted === 'briefing' && (kind === 'lead_due' || kind === 'call_booked')) return 'decision';
  return wanted;
}

async function rulesOf(tx: Sql, id: string): Promise<readonly Rule[]> {
  const rows = await tx.rows<Row>("SELECT id, event, action FROM automations WHERE responsibility_id = $1 AND kind = 'event' AND status = 'active' ORDER BY created_at, id", [id]);
  const out: Rule[] = [];
  for (const row of rows) {
    const event = parseEventFilter(row['event']);
    const action = parseAutomationAction(row['action']);
    if ('value' in event && event.value.on === 'pipeline.change' && 'value' in action && action.value.do === 'review_item') {
      out.push({ id: String(row['id']), event: event.value, action: action.value });
    }
  }
  return out;
}

const followUpKey = (leadId: string, at: unknown): string => `fu_${hashOf({ leadId, at }).slice(0, 24)}`;

function followUpOf(change: Change, rule: Rule): FollowUpState | null {
  if (change.kind !== 'lead_due' || !rule.action.proposeFollowUp) return null;
  return { state: 'pending', attempts: 0, operationKey: followUpKey(String(change.detail['leadId']), change.detail['followUpAt']) };
}

async function insertItem(tx: Tx, owner: Owner, change: Change, rule: Rule, key: string, first: boolean, nowMs: number): Promise<void> {
  const notify = effectiveNotify(owner.terms.notify.preset, rule.action.notify, change.kind, first);
  const made = await tx.rows<{ id: string }>(
    `INSERT INTO review_items (responsibility_id, automation_id, occurrence_key, change_kind, subject_key, title, detail, sources, notify, follow_up, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (responsibility_id, occurrence_key) DO NOTHING RETURNING id`,
    [owner.id, rule.id, key, change.kind, change.subjectKey, change.title, JSON.stringify(change.detail), JSON.stringify(change.sources), notify, JSON.stringify(followUpOf(change, rule)), iso(nowMs)],
  );
  const id = made[0]?.id;
  if (id === undefined) return;
  await tx.rows('INSERT INTO automation_fires (automation_id, occurrence_key, fired_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [rule.id, key, iso(nowMs)]);
  if (notify === 'decision') await enqueueNotice(tx, { eventKey: `item:${id}`, class: 'decision', responsibilityId: owner.id, itemIds: [id], earliestMs: nowMs, payload: { kind: 'decision' }, nowMs });
}

/** One item per change, and only where the owner's accepted rules say a change of that kind matters. */
export async function applyChanges(tx: Tx, owner: Owner, changes: readonly Change[], revision: string, first: boolean, nowMs: number): Promise<number> {
  const rules = await rulesOf(tx, owner.id);
  let made = 0;
  for (const change of changes) {
    const rule = rules.find((r) => r.event.kinds.includes(change.kind));
    if (!rule) continue;
    const key = `${change.kind}:${change.subjectKey}:${revision}`;
    await tx.rows("UPDATE review_items SET status = 'superseded', resolved_at = $4 WHERE responsibility_id = $1 AND subject_key = $2 AND status = 'open' AND occurrence_key <> $3", [owner.id, change.subjectKey, key, iso(nowMs)]);
    await insertItem(tx, owner, change, rule, key, first, nowMs);
    made += 1;
  }
  return made;
}

/** A subject that left the source needs no one: its item is resolved by the source, not by a person. */
export async function resolveGone(tx: Tx, responsibilityId: string, subjects: readonly string[], nowMs: number): Promise<void> {
  if (subjects.length === 0) return;
  await tx.rows(
    "UPDATE review_items SET status = 'resolved', resolution = 'source_changed', resolved_at = $3 WHERE responsibility_id = $1 AND status = 'open' AND subject_key = ANY($2::text[])",
    [responsibilityId, subjects, iso(nowMs)],
  );
}

export async function listItems(sql: Sql, filter: ItemFilter): Promise<readonly ReviewItemView[]> {
  const rows = await sql.rows<Row>(
    `SELECT ${ITEM_COLUMNS} FROM review_items WHERE ($1::uuid IS NULL OR responsibility_id = $1) AND ($2::text IS NULL OR status = $2)
     ORDER BY (status = 'open') DESC, created_at DESC, id LIMIT 100`,
    [filter.responsibilityId ?? null, filter.status ?? null],
  );
  return rows.map(reviewItemOf);
}

export async function readItem(c: Ctx, id: string, device: string): Promise<Result<ReviewItemView>> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    await tx.rows('UPDATE review_items SET read_at = COALESCE(read_at, $2), read_device = COALESCE(read_device, $3) WHERE id = $1', [id, iso(nowMs), device]);
    const item = await itemRow(tx, id);
    return item ? ok(item) : refuse('not_found');
  });
}

async function close(c: Ctx, id: string, status: 'resolved' | 'dismissed', resolution: string): Promise<Result<ReviewItemView>> {
  return c.db.mutate(async (tx) => {
    const item = (await tx.rows<{ status: string }>('SELECT status FROM review_items WHERE id = $1 FOR UPDATE', [id]))[0];
    if (!item) return refuse('not_found');
    if (item.status === 'open') await tx.rows('UPDATE review_items SET status = $2, resolution = $3, resolved_at = $4 WHERE id = $1', [id, status, resolution.slice(0, 200), iso(c.now())]);
    else if (item.status !== status) return refuse('wrong_state', [`this item is ${item.status}`]);
    return ok((await itemRow(tx, id))!);
  });
}

export const resolveItem = (c: Ctx, id: string, resolution: string): Promise<Result<ReviewItemView>> => close(c, id, 'resolved', resolution);
export const dismissItem = (c: Ctx, id: string): Promise<Result<ReviewItemView>> => close(c, id, 'dismissed', 'dismissed');

const SETTLING = 'forwarding';

function proposalOf(item: ReviewItemView, fu: FollowUpState): FollowUpProposal {
  return {
    operationKey: fu.operationKey,
    responsibilityId: item.responsibilityId,
    itemId: item.id,
    leadId: String(item.detail['leadId']),
    leadName: String(item.detail['leadName']),
    followUpAt: typeof item.detail['followUpAt'] === 'string' ? item.detail['followUpAt'] : null,
    kind: 'follow_up',
    reason: item.title,
    sources: item.sources,
  };
}

function busyRefusal(fu: FollowUpState, nowMs: number, leaseMs: number): Result<never> | null {
  const recent = fu.state === SETTLING && fu.at !== undefined && nowMs - Date.parse(fu.at) < leaseMs;
  return recent ? refuse('busy', ['this follow-up is being handed on']) : null;
}

function followUpRefusal(c: Ctx, item: ReviewItemView, owner: Row | undefined, nowMs: number): Result<never> | null {
  const fu = item.followUp;
  if (!owner || owner['status'] !== 'active') return refuse('wrong_state', ['the responsibility is not active']);
  if (!termsOf(owner['terms']).scopes.actions.includes('propose_follow_up')) return refuse('not_allowed', ['follow-up suggestions are outside the agreement']);
  if (item.status !== 'open' || fu === null) return refuse('wrong_state', ['this item has no open follow-up suggestion']);
  return fu.state === 'forwarded' ? refuse('wrong_state', ['this follow-up was already handed on']) : busyRefusal(fu, nowMs, c.leaseMs);
}

/** The first attempt spends the day's budget; a retry after a failed handoff does not spend again. */
async function spendFollowUp(tx: Tx, item: ReviewItemView, owner: Row, nowMs: number): Promise<boolean> {
  if ((item.followUp?.attempts ?? 0) > 0) return true;
  const terms = termsOf(owner['terms']);
  return spend(tx, responsibilityScope(item.responsibilityId), 'followUps', terms.tz, nowMs, terms.limits.followUpsPerDay);
}

/** Claims the handoff once: only one caller moves it to forwarding, and the first attempt spends the budget. */
export async function beginFollowUp(c: Ctx, itemId: string): Promise<Result<FollowUpProposal>> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const raw = (await tx.rows<Row>(`SELECT ${ITEM_COLUMNS} FROM review_items WHERE id = $1 FOR UPDATE`, [itemId]))[0];
    if (!raw) return refuse('not_found');
    const item = reviewItemOf(raw);
    const owner = (await tx.rows<Row>('SELECT status, terms FROM responsibilities WHERE id = $1', [item.responsibilityId]))[0];
    const blocked = followUpRefusal(c, item, owner, nowMs);
    if (blocked) return blocked;
    if (!(await spendFollowUp(tx, item, owner as Row, nowMs))) return refuse('limit_reached', ['the daily follow-up limit is used up']);
    const fu = item.followUp as FollowUpState;
    const next: FollowUpState = { state: SETTLING, attempts: fu.attempts + 1, operationKey: fu.operationKey, at: iso(nowMs) };
    await tx.rows('UPDATE review_items SET follow_up = $2 WHERE id = $1', [itemId, JSON.stringify(next)]);
    return ok(proposalOf(item, next));
  });
}

export async function finishFollowUp(c: Ctx, itemId: string, outcome: FollowUpOutcome): Promise<Result<ReviewItemView>> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const raw = (await tx.rows<Row>(`SELECT ${ITEM_COLUMNS} FROM review_items WHERE id = $1 FOR UPDATE`, [itemId]))[0];
    const fu = raw ? reviewItemOf(raw).followUp : null;
    if (!raw) return refuse('not_found');
    if (fu === null || fu.state !== SETTLING) return refuse('wrong_state', ['no handoff is in progress']);
    const done: FollowUpState = outcome.ok ? { ...fu, state: 'forwarded', ref: outcome.ref, at: iso(nowMs) } : { ...fu, state: 'failed', error: outcome.error.slice(0, 200), at: iso(nowMs) };
    await tx.rows('UPDATE review_items SET follow_up = $2 WHERE id = $1', [itemId, JSON.stringify(done)]);
    if (outcome.ok) await tx.rows("UPDATE review_items SET status = 'resolved', resolution = 'follow_up_proposed', resolved_at = $2 WHERE id = $1 AND status = 'open'", [itemId, iso(nowMs)]);
    return ok((await itemRow(tx, itemId))!);
  });
}
