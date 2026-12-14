/**
 * The agreement: propose, Accept or Customize, Decline, Pause, Resume, End, and consent to wider terms.
 * Every change that must void work already in flight bumps `epoch`, so a read that began earlier cannot
 * land after it. Independent reminders have no `responsibility_id` and are never touched here.
 */
import type { Tx } from '../db/pool';
import type { Result, ResponsibilityView, Row } from './model';
import { iso, ok, refuse } from './model';
import type { OwnedRuleSpec, Terms } from './terms';
import { consentChanged, parseTerms } from './terms';
import { canonicalJson } from '../decisions/canonical';
import { cancelPipelineDecisions } from '../decisions/pipeline';
import { nextOccurrence } from './time-rule';
import type { ProposeInput } from './types';
import type { Ctx } from './views';
import { loadView, lockedTerms, viewAfter } from './views';

const json = (v: unknown): string | null => (v === null || v === undefined ? null : JSON.stringify(v));

/** An owned rule may only do what the agreement's scopes name. */
export function scopeIssues(terms: Terms): readonly string[] {
  const actions = terms.scopes.actions;
  const issues: string[] = [];
  if (terms.prospecting?.enabled && (!actions.includes('queue_research') || !terms.limits.prospectRunsPerWeek || !terms.scopes.sources.includes('zitemaker.pipeline'))) {
    issues.push('Prospecting requires pipeline reads, queue_research and a weekly limit');
  }
  terms.rules.forEach((rule, i) => {
    const at = `rules[${String(i)}]`;
    const a = rule.action;
    if (a.do === 'notify') issues.push(`${at}: reminders are standalone and cannot be owned by a responsibility`);
    if (a.do === 'pipeline.check' && !terms.scopes.sources.includes('zitemaker.pipeline')) issues.push(`${at}: reading the pipeline is outside the agreed sources`);
    if (a.do === 'pipeline.briefing' && !actions.includes('briefing')) issues.push(`${at}: briefings are outside the agreed actions`);
    if (a.do === 'routine.run') {
      if (!actions.includes('routine_run')) issues.push(`${at}: running routines is outside the agreed actions`);
      if (a.routineKind === 'compiled_watcher' && (!terms.scopes.sources.includes('compiled.skill') || !a.skillId)) {
        issues.push(`${at}: compiled_watcher requires compiled.skill source scope and a valid skillId`);
      }
    }
    if (a.do === 'review_item' && !actions.includes('review_item')) issues.push(`${at}: review items are outside the agreed actions`);
    if (a.do === 'review_item' && a.proposeFollowUp && !actions.includes('propose_follow_up')) issues.push(`${at}: follow-up suggestions are outside the agreed actions`);
  });
  return issues;
}

function parseAgreement(raw: unknown): Result<Terms> {
  const parsed = parseTerms(raw);
  if ('issues' in parsed) return refuse('invalid', parsed.issues);
  const issues = scopeIssues(parsed.value);
  return issues.length > 0 ? refuse('invalid', issues) : ok(parsed.value);
}

function routineColumnsOf(terms: Terms): {
  readonly compiledSkillId: string | null;
  readonly eventTrigger: string | null;
  readonly quietWhenUnchanged: boolean;
} {
  let compiledSkillId: string | null = null;
  let eventTrigger: string | null = null;
  let quietWhenUnchanged = true;
  for (const r of terms.rules) {
    if (r.action.do === 'routine.run') {
      if (r.action.skillId) compiledSkillId = r.action.skillId;
      if (r.action.quietWhenUnchanged === false) quietWhenUnchanged = false;
    }
    if (r.kind === 'event' && r.event?.on === 'routine.event') {
      eventTrigger = r.event.eventName;
    }
  }
  return { compiledSkillId, eventTrigger, quietWhenUnchanged };
}

function shouldReconcileOnActivate(terms: Terms): boolean {
  return terms.rules.some(
    (r) =>
      r.action.do === 'pipeline.check' ||
      (r.kind === 'schedule' && r.action.do === 'routine.run'),
  );
}

async function insertRule(tx: Tx, responsibilityId: string, spec: OwnedRuleSpec, nowMs: number): Promise<void> {
  const next = spec.rule === null ? null : nextOccurrence(spec.rule, nowMs);
  await tx.rows(
    `INSERT INTO automations (kind, title, why, created_by, responsibility_id, status, rule, event, action, next_due_at, created_at, updated_at)
     VALUES ($1, $2, $3, 'responsibility', $4, 'active', $5, $6, $7, $8, $9, $9)`,
    [spec.kind, spec.title, spec.why, responsibilityId, json(spec.rule), json(spec.event), JSON.stringify(spec.action), next === null ? null : iso(next), iso(nowMs)],
  );
}

async function installRules(tx: Tx, id: string, rules: readonly OwnedRuleSpec[], nowMs: number): Promise<void> {
  for (const spec of rules) await insertRule(tx, id, spec, nowMs);
}

async function retireRules(tx: Tx, id: string, to: 'cancelled' | 'paused', nowMs: number): Promise<void> {
  const from = to === 'cancelled' ? "('active', 'paused', 'proposed')" : "('active')";
  await tx.rows(`UPDATE automations SET status = $2, updated_at = $3 WHERE responsibility_id = $1 AND status IN ${from}`, [id, to, iso(nowMs)]);
}

/** Anything already queued, leased or waiting to be announced for this responsibility stops mattering. */
async function voidInFlight(tx: Tx, id: string, why: string, nowMs: number): Promise<void> {
  await stopProspects(tx, id);
  await tx.rows("UPDATE checks SET outcome = 'discarded', finished_at = $2 WHERE responsibility_id = $1 AND outcome = 'running'", [id, iso(nowMs)]);
  await tx.rows('UPDATE responsibility_state SET lease_id = NULL, lease_epoch = NULL, lease_expires_at = NULL WHERE responsibility_id = $1', [id]);
  await tx.rows("UPDATE notifications SET status = 'suppressed', reason = $2, decided_at = $3 WHERE responsibility_id = $1 AND status = 'pending'", [id, why, iso(nowMs)]);
}

type Locked = { readonly row: Row; readonly terms: Terms };
type Apply = (tx: Tx, locked: Locked, nowMs: number) => Promise<Result<never> | null>;

async function transition(c: Ctx, id: string, from: readonly string[], apply: Apply): Promise<Result<ResponsibilityView>> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const locked = await lockedTerms(tx, id);
    if (!locked) return refuse('not_found');
    const status = String(locked.row['status']);
    if (!from.includes(status)) return refuse('wrong_state', [`this responsibility is ${status}`]);
    const blocked = await apply(tx, locked, nowMs);
    return blocked ?? viewAfter(tx, id, nowMs);
  });
}

const reconcileSoon = (tx: Tx, id: string) =>
  tx.rows(
    `INSERT INTO responsibility_state (responsibility_id, reconcile_needed) VALUES ($1, true)
     ON CONFLICT (responsibility_id) DO UPDATE SET reconcile_needed = true`,
    [id],
  );

export async function propose(c: Ctx, input: ProposeInput): Promise<Result<ResponsibilityView>> {
  const terms = parseAgreement(input.terms);
  if (!terms.ok) return terms;
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const cols = routineColumnsOf(terms.value);
    const made = await tx.rows<{ id: string }>(
      `INSERT INTO responsibilities (status, terms, proposed_by, origin, origin_key, tainted, compiled_skill_id, event_trigger, quiet_when_unchanged, created_at, updated_at)
       VALUES ('proposed', $1, $2, $3, $4, $5, $6, $7, $8, $9, $9) ON CONFLICT (origin_key) DO NOTHING RETURNING id`,
      [JSON.stringify(terms.value), input.proposedBy, json(input.origin), input.originKey ?? null, input.tainted === true, cols.compiledSkillId, cols.eventTrigger, cols.quietWhenUnchanged, iso(nowMs)],
    );
    const id = made[0]?.id ?? (await tx.rows<{ id: string }>('SELECT id FROM responsibilities WHERE origin_key = $1', [input.originKey]))[0]?.id;
    return id === undefined ? refuse('not_found') : viewAfter(tx, id, nowMs);
  });
}

export function accept(c: Ctx, id: string, edited?: unknown): Promise<Result<ResponsibilityView>> {
  return transition(c, id, ['proposed'], async (tx, locked, nowMs) => {
    const agreed = edited === undefined ? ok(locked.terms) : parseAgreement(edited);
    if (!agreed.ok) return agreed;
    const cols = routineColumnsOf(agreed.value);
    await tx.rows(
      "UPDATE responsibilities SET status = 'active', terms = $2, compiled_skill_id = $3, event_trigger = $4, quiet_when_unchanged = $5, epoch = epoch + 1, accepted_at = $6, updated_at = $6 WHERE id = $1",
      [id, JSON.stringify(agreed.value), cols.compiledSkillId, cols.eventTrigger, cols.quietWhenUnchanged, iso(nowMs)],
    );
    await installRules(tx, id, agreed.value.rules, nowMs);
    if (shouldReconcileOnActivate(agreed.value)) await reconcileSoon(tx, id);
    return null;
  });
}

export function decline(c: Ctx, id: string): Promise<Result<ResponsibilityView>> {
  return transition(c, id, ['proposed'], async (tx, _l, nowMs) => {
    await tx.rows("UPDATE responsibilities SET status = 'declined', declined_at = $2, updated_at = $2 WHERE id = $1", [id, iso(nowMs)]);
    return null;
  });
}

export function pause(c: Ctx, id: string): Promise<Result<ResponsibilityView>> {
  return transition(c, id, ['active'], async (tx, _l, nowMs) => {
    await tx.rows("UPDATE responsibilities SET status = 'paused', epoch = epoch + 1, paused_at = $2, updated_at = $2 WHERE id = $1", [id, iso(nowMs)]);
    await retireRules(tx, id, 'paused', nowMs);
    await voidInFlight(tx, id, 'paused', nowMs);
    return null;
  });
}

export function resume(c: Ctx, id: string): Promise<Result<ResponsibilityView>> {
  return transition(c, id, ['paused'], async (tx, locked, nowMs) => {
    await tx.rows("UPDATE responsibilities SET status = 'active', epoch = epoch + 1, paused_at = NULL, updated_at = $2 WHERE id = $1", [id, iso(nowMs)]);
    // Time that passed while paused is never replayed: each rule is re-planned from now.
    const rules = await tx.rows<{ id: string; rule: Parameters<typeof nextOccurrence>[0] | null }>("SELECT id, rule FROM automations WHERE responsibility_id = $1 AND status = 'paused'", [id]);
    for (const rule of rules) {
      const next = rule.rule === null ? null : nextOccurrence(rule.rule, nowMs);
      await tx.rows("UPDATE automations SET status = 'active', next_due_at = $2, updated_at = $3 WHERE id = $1", [rule.id, next === null ? null : iso(next), iso(nowMs)]);
    }
    if (shouldReconcileOnActivate(locked.terms)) await reconcileSoon(tx, id);
    return null;
  });
}

export function end(c: Ctx, id: string, reason: string): Promise<Result<ResponsibilityView>> {
  return transition(c, id, ['active', 'paused'], async (tx, _l, nowMs) => {
    await tx.rows(
      "UPDATE responsibilities SET status = 'ended', epoch = epoch + 1, ended_at = $2, end_reason = $3, pending_terms = NULL, updated_at = $2 WHERE id = $1",
      [id, iso(nowMs), reason.slice(0, 200)],
    );
    await retireRules(tx, id, 'cancelled', nowMs);
    await voidInFlight(tx, id, 'ended', nowMs);
    await cancelPipelineDecisions(tx, id, iso(nowMs));
    await tx.rows("UPDATE review_items SET status = 'dismissed', resolution = 'responsibility_ended', resolved_at = $2 WHERE responsibility_id = $1 AND status = 'open'", [id, iso(nowMs)]);
    return null;
  });
}

const sameRules = (a: readonly OwnedRuleSpec[], b: readonly OwnedRuleSpec[]): boolean => canonicalJson(a) === canonicalJson(b);

/** Scope and limit changes wait for consent; what the owner has not widened applies at once. */
export function edit(c: Ctx, id: string, raw: unknown): Promise<Result<ResponsibilityView>> {
  const wanted = parseAgreement(raw);
  if (!wanted.ok) return Promise.resolve(wanted);
  return transition(c, id, ['active', 'paused'], async (tx, { terms }, nowMs) => {
    const needsConsent = consentChanged(terms, wanted.value);
    const effective: Terms = needsConsent ? { ...wanted.value, scopes: terms.scopes, limits: terms.limits, prospecting: terms.prospecting } : wanted.value;
    const issues = scopeIssues(effective);
    if (issues.length > 0) return refuse('invalid', issues);
    const pending = needsConsent ? { scopes: wanted.value.scopes, limits: wanted.value.limits, prospecting: wanted.value.prospecting ?? null } : null;
    const cols = routineColumnsOf(effective);
    await tx.rows(
      'UPDATE responsibilities SET terms = $2, pending_terms = $3, compiled_skill_id = $4, event_trigger = $5, quiet_when_unchanged = $6, updated_at = $7 WHERE id = $1',
      [id, JSON.stringify(effective), json(pending), cols.compiledSkillId, cols.eventTrigger, cols.quietWhenUnchanged, iso(nowMs)],
    );
    if (!sameRules(terms.rules, effective.rules)) await replaceRules(tx, id, effective, nowMs);
    return null;
  });
}

async function replaceRules(tx: Tx, id: string, terms: Terms, nowMs: number): Promise<void> {
  const status = String((await tx.rows<{ status: string }>('SELECT status FROM responsibilities WHERE id = $1', [id]))[0]?.status);
  await retireRules(tx, id, 'cancelled', nowMs);
  await installRules(tx, id, terms.rules, nowMs);
  if (status === 'paused') await retireRules(tx, id, 'paused', nowMs);
}

export function consent(c: Ctx, id: string, approve: boolean): Promise<Result<ResponsibilityView>> {
  return transition(c, id, ['active', 'paused'], async (tx, { row, terms }, nowMs) => {
    const pending = row['pending_terms'] as Pick<Terms, 'scopes' | 'limits' | 'prospecting'> | null;
    if (pending === null) return refuse('wrong_state', ['nothing is waiting for consent']);
    const next: Terms = approve ? { ...terms, ...pending, prospecting: pending.prospecting ?? undefined } : terms;
    const issues = scopeIssues(next);
    if (issues.length > 0) return refuse('invalid', issues);
    await tx.rows(
      'UPDATE responsibilities SET terms = $2, pending_terms = NULL, epoch = epoch + $3, updated_at = $4 WHERE id = $1',
      [id, JSON.stringify(next), approve ? 1 : 0, iso(nowMs)],
    );
    if (approve) await voidInFlight(tx, id, 'terms_changed', nowMs);
    return null;
  });
}

/** One manual read, queued like any other. A second request while one is queued is the same request. */
export function checkNow(c: Ctx, id: string): Promise<Result<ResponsibilityView>> {
  return transition(c, id, ['active'], async (tx) => {
    await reconcileSoon(tx, id);
    return null;
  });
}

export const viewOne = (c: Ctx, id: string): Promise<ResponsibilityView | null> => c.db.read((sql) => loadView(sql, id, c.now()));

async function stopProspects(tx: Tx, id: string) {
  await tx.rows(`WITH stopped AS (
    UPDATE jobs SET status = 'stopped', lease_owner = NULL, lease_expires_at = NULL, finished_at = now(), updated_at = now()
    WHERE responsibility_id = $1 AND status IN ('queued','running','waiting_capacity') RETURNING id, revision, attempt
  ) INSERT INTO job_events (job_id, kind, revision, attempt) SELECT id, 'stopped', revision, attempt FROM stopped`, [id]);
}

export function setProspectingPaused(c: Ctx, id: string, paused: boolean) {
  return transition(c, id, ['active'], async (tx, { terms }, nowMs) => {
    if (!terms.prospecting?.enabled) return refuse('wrong_state', ['Prospecting is not in this agreement']);
    await tx.rows(`UPDATE responsibility_state SET prospecting_paused = $2, reconcile_needed = reconcile_needed OR NOT $2
      WHERE responsibility_id = $1`, [id, paused]);
    await tx.rows('UPDATE responsibilities SET updated_at = $2 WHERE id = $1', [id, iso(nowMs)]);
    if (paused) await stopProspects(tx, id);
    else {
      await tx.rows("UPDATE checks SET outcome = 'discarded', finished_at = $2 WHERE responsibility_id = $1 AND outcome = 'running'", [id, iso(nowMs)]);
      await tx.rows('UPDATE responsibility_state SET lease_id = NULL, lease_epoch = NULL, lease_expires_at = NULL WHERE responsibility_id = $1', [id]);
    }
    return null;
  });
}
