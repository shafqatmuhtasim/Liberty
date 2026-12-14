/**
 * Pipeline & proactive routine checks. A check is queued (budget spent, epoch recorded), claimed under
 * a lease, executed outside any transaction, and completed here. Completion re-checks status, epoch
 * and lease, so a result that arrives after a pause, an end or a newer claim is discarded.
 * Unchanged digests stay strictly silent with 0 briefings and 0 notifications.
 */
import { accept } from '../jobs/user';
import type { Tx } from '../db/pool';
import { responsibilityScope, spend } from './budget';
import { localDayKey, inQuietHours } from './time-rule';
import { makeBriefing } from './briefing';
import type { Row } from './model';
import { iso, lockResponsibility, termsOf } from './model';
import { enqueueNotice, readPrefs } from './notices';
import { applyChanges, resolveGone } from './items';
import type { Owner } from './items';
import type { Change } from './snapshot';
import { diffSnapshots, digestOf, normalizeSnapshot, parseSnapshot } from './snapshot';
import type { RoutineKind, Terms } from './terms';
import { ROUTINE_KINDS } from './terms';
import type { CheckOutcome, CheckResult, ClaimedCheck, RoutineCheckResult } from './types';
import type { Ctx } from './views';

type Trigger = ClaimedCheck['trigger'];

export interface CheckMeta {
  readonly kind?: 'pipeline' | 'routine';
  readonly routineKind?: RoutineKind;
  readonly skillId?: string | null;
  readonly spaceId?: string | null;
  readonly eventPayload?: Readonly<Record<string, unknown>> | null;
}

export function routineMetaOfTerms(terms: Terms): CheckMeta | null {
  const rule = terms.rules.find((r) => r.action.do === 'routine.run');
  if (!rule || rule.action.do !== 'routine.run') return null;
  return {
    kind: 'routine',
    routineKind: rule.action.routineKind,
    skillId: rule.action.skillId ?? null,
    spaceId: rule.action.spaceId ?? null,
  };
}

/** Queues one read or routine check. Budget is spent here, once; a check already queued absorbs this request. */
export async function enqueueCheck(
  tx: Tx,
  id: string,
  trigger: Trigger,
  key: string,
  nowMs: number,
  meta?: CheckMeta,
): Promise<boolean> {
  const row = await lockResponsibility(tx, id);
  if (!row || row['status'] !== 'active') return false;
  const queued = (await tx.rows("SELECT 1 FROM checks WHERE responsibility_id = $1 AND outcome = 'running'", [id])).length > 0;
  if (queued) return false;
  const terms = termsOf(row['terms']);
  const afforded = await spend(tx, responsibilityScope(id), 'checks', terms.tz, nowMs, terms.limits.checksPerDay);
  // Retain a single budget notice per day while the same catch-up check is pending.
  const occurrence = !afforded && trigger === 'reconcile' ? 'budget:' + localDayKey(nowMs, terms.tz) : key;
  const resolvedMeta = meta ?? routineMetaOfTerms(terms) ?? undefined;
  await tx.rows(
    `INSERT INTO checks (responsibility_id, occurrence_key, trigger, epoch, started_at, finished_at, outcome, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (responsibility_id, occurrence_key) DO NOTHING`,
    [
      id,
      occurrence,
      trigger,
      row['epoch'],
      iso(nowMs),
      afforded ? null : iso(nowMs),
      afforded ? 'running' : 'budget',
      JSON.stringify(afforded ? { phase: 'queued', ...resolvedMeta } : { reason: 'daily check limit reached' }),
    ],
  );
  return afforded;
}

interface Queued extends Row {
  readonly id: string;
  readonly responsibility_id: string;
  readonly trigger: Trigger;
  readonly epoch: number;
  readonly detail: Readonly<Record<string, unknown>> | null;
  readonly status: string;
  readonly current_epoch: number;
  readonly compiled_skill_id: string | null;
  readonly last_digest_hash: string | null;
  readonly quiet_when_unchanged: boolean;
}

async function leaseHeldByOther(tx: Tx, id: string, checkId: string, nowMs: number): Promise<boolean> {
  const s = (await tx.rows<{ lease_id: string | null; lease_expires_at: string | null }>('SELECT lease_id, lease_expires_at FROM responsibility_state WHERE responsibility_id = $1 FOR UPDATE', [id]))[0];
  return s?.lease_id != null && s.lease_id !== checkId && s.lease_expires_at !== null && Date.parse(s.lease_expires_at) > nowMs;
}

async function takeLease(tx: Tx, c: Ctx, q: Queued, nowMs: number): Promise<void> {
  await tx.rows(
    `INSERT INTO responsibility_state (responsibility_id, lease_id, lease_epoch, lease_expires_at, last_attempt_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (responsibility_id) DO UPDATE SET lease_id = EXCLUDED.lease_id, lease_epoch = EXCLUDED.lease_epoch, lease_expires_at = EXCLUDED.lease_expires_at, last_attempt_at = EXCLUDED.last_attempt_at`,
    [q.responsibility_id, q.id, q.epoch, iso(nowMs + c.leaseMs), iso(nowMs)],
  );
  await tx.rows(`UPDATE checks SET detail = COALESCE(detail, '{}'::jsonb) || '{"phase":"reading"}'::jsonb WHERE id = $1`, [q.id]);
}

function asRoutineKind(raw: unknown): RoutineKind | undefined {
  return typeof raw === 'string' && (ROUTINE_KINDS as readonly string[]).includes(raw) ? (raw as RoutineKind) : undefined;
}

export async function claimChecks(c: Ctx, max: number): Promise<readonly ClaimedCheck[]> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const rows = await tx.rows<Queued>(
      `SELECT ch.id, ch.responsibility_id, ch.trigger, ch.epoch, ch.detail,
              r.status, r.epoch AS current_epoch, r.terms, r.compiled_skill_id, r.last_digest_hash, r.quiet_when_unchanged,
              s.prospecting_paused
       FROM checks ch JOIN responsibilities r ON r.id = ch.responsibility_id
       LEFT JOIN responsibility_state s ON s.responsibility_id = ch.responsibility_id
       WHERE ch.outcome = 'running'
         AND (ch.detail->>'phase' = 'queued' OR (s.lease_id IS DISTINCT FROM ch.id OR s.lease_expires_at < $1))
       ORDER BY ch.started_at, ch.id LIMIT $2 FOR UPDATE OF ch`,
      [iso(nowMs), max],
    );
    const claimed: ClaimedCheck[] = [];
    for (const q of rows) {
      if (q.status !== 'active' || q.epoch !== q.current_epoch) {
        await tx.rows("UPDATE checks SET outcome = 'discarded', finished_at = $2 WHERE id = $1", [q.id, iso(nowMs)]);
      } else if (!(await leaseHeldByOther(tx, q.responsibility_id, q.id, nowMs))) {
        await takeLease(tx, c, q, nowMs);
        const terms = termsOf(q.terms);
        const fallbackRoutine = routineMetaOfTerms(terms);
        const detail = q.detail ?? {};
        const isRoutine = detail['kind'] === 'routine' || (fallbackRoutine !== null && !terms.scopes.sources.includes('zitemaker.pipeline'));
        if (isRoutine) {
          const routineKind = asRoutineKind(detail['routineKind']) ?? fallbackRoutine?.routineKind ?? 'morning_brief';
          const skillId = typeof detail['skillId'] === 'string' ? detail['skillId'] : q.compiled_skill_id ?? fallbackRoutine?.skillId ?? null;
          const spaceId = typeof detail['spaceId'] === 'string' ? detail['spaceId'] : fallbackRoutine?.spaceId ?? null;
          const payload = detail['eventPayload'];
          const eventPayload = typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? (payload as Readonly<Record<string, unknown>>) : null;
          claimed.push({
            id: q.id,
            responsibilityId: q.responsibility_id,
            trigger: q.trigger,
            kind: 'routine',
            routineKind,
            skillId,
            spaceId,
            lastDigestHash: q.last_digest_hash ?? null,
            quietWhenUnchanged: q.quiet_when_unchanged !== false,
            eventPayload,
          });
        } else {
          claimed.push({
            id: q.id,
            responsibilityId: q.responsibility_id,
            trigger: q.trigger,
            kind: 'pipeline',
            ...(terms.prospecting?.enabled && !q.prospecting_paused ? { countLeads: true } : {}),
          });
        }
      }
    }
    return claimed;
  });
}

const FAILED_AT = 'last_failure_at = $2, last_failure = $3, consecutive_failures = responsibility_state.consecutive_failures + 1';
const clearLease = 'lease_id = NULL, lease_epoch = NULL, lease_expires_at = NULL, reconcile_needed = false';

async function fail(tx: Tx, owner: Owner, state: Row | undefined, checkId: string, message: string, isRoutine: boolean, nowMs: number): Promise<CheckResult> {
  const why = message.slice(0, 300);
  await tx.rows(
    `INSERT INTO responsibility_state (responsibility_id, last_attempt_at, last_failure_at, last_failure, consecutive_failures)
     VALUES ($1, $2, $2, $3, 1)
     ON CONFLICT (responsibility_id) DO UPDATE SET ${FAILED_AT}, last_attempt_at = $2, ${clearLease}`,
    [owner.id, iso(nowMs), why],
  );
  await tx.rows("UPDATE checks SET outcome = 'failed', finished_at = $2, detail = $3 WHERE id = $1", [checkId, iso(nowMs), JSON.stringify({ error: why })]);
  if (!isRoutine) {
    const stale: Change = { kind: 'source_stale', subjectKey: 'source', title: 'Zitemaker could not be read', detail: { error: why }, sources: [] };
    await applyChanges(tx, owner, [stale], String(state?.['last_success_at'] ?? 'never'), false, nowMs);
  }
  return 'failed';
}

async function succeedRoutine(
  tx: Tx,
  owner: Owner,
  resp: Row,
  state: Row | undefined,
  checkId: string,
  routine: RoutineCheckResult,
  nowMs: number,
): Promise<CheckResult> {
  const prevDigest =
    typeof resp['last_digest_hash'] === 'string'
      ? resp['last_digest_hash']
      : typeof state?.['digest'] === 'string'
        ? state['digest']
        : null;
  const quietWhenUnchanged = resp['quiet_when_unchanged'] !== false;
  const unchanged = prevDigest !== null && prevDigest === routine.digest;
  const nowIso = iso(nowMs);

  if (unchanged && quietWhenUnchanged) {
    await tx.rows(
      `INSERT INTO responsibility_state (responsibility_id, digest, snapshot_at, last_attempt_at, last_success_at, consecutive_failures, reconcile_needed)
       VALUES ($1, $2, $3, $3, $3, 0, false)
       ON CONFLICT (responsibility_id) DO UPDATE SET
         last_attempt_at = $3, last_success_at = $3, consecutive_failures = 0, ${clearLease}`,
      [owner.id, routine.digest, nowIso],
    );
    await tx.rows('UPDATE checks SET outcome = $2, finished_at = $3, detail = $4 WHERE id = $1', [
      checkId,
      'unchanged',
      nowIso,
      JSON.stringify({ kind: 'routine', digest: routine.digest, quiet: true, llmCalls: routine.llmCalls ?? 0 }),
    ]);
    return 'unchanged';
  }

  await tx.rows('UPDATE responsibilities SET last_digest_hash = $2, updated_at = $3 WHERE id = $1', [owner.id, routine.digest, nowIso]);
  await tx.rows(
    `INSERT INTO responsibility_state (responsibility_id, snapshot, digest, snapshot_at, last_attempt_at, last_success_at, consecutive_failures, reconcile_needed)
     VALUES ($1, $2, $3, $4, $4, $4, 0, false)
     ON CONFLICT (responsibility_id) DO UPDATE SET
       snapshot = $2, digest = $3, snapshot_at = $4, last_attempt_at = $4, last_success_at = $4, consecutive_failures = 0, ${clearLease}`,
    [owner.id, JSON.stringify({ routine: true, title: routine.title, artifactId: routine.artifactId ?? null }), routine.digest, nowIso],
  );

  const quietHours = owner.terms.notify.quietHours ?? (await readPrefs(tx)).quietHours;
  const summary = {
    routine: true,
    title: routine.title,
    summary: routine.summary,
    artifactId: routine.artifactId ?? null,
    digest: routine.digest,
    llmCalls: routine.llmCalls ?? 0,
    ...routine.detail,
  };
  const made = await tx.rows<{ id: string }>(
    `INSERT INTO briefings (responsibility_id, period_key, kind, summary, item_ids, quiet, created_at)
     VALUES ($1, $2, 'routine', $3, '{}'::uuid[], $4, $5)
     ON CONFLICT (responsibility_id, period_key) DO NOTHING RETURNING id`,
    [owner.id, checkId, JSON.stringify(summary), inQuietHours(nowMs, quietHours), nowIso],
  );
  const briefingId = made[0]?.id ?? null;
  if (briefingId && routine.notify !== false) {
    await enqueueNotice(tx, {
      eventKey: `briefing:${briefingId}`,
      class: 'routine',
      responsibilityId: owner.id,
      itemIds: [],
      briefingId,
      earliestMs: nowMs,
      payload: { kind: 'briefing', routine: true, title: routine.title },
      nowMs,
    });
  }
  await tx.rows('UPDATE checks SET outcome = $2, finished_at = $3, detail = $4 WHERE id = $1', [
    checkId,
    'changed',
    nowIso,
    JSON.stringify({ kind: 'routine', digest: routine.digest, briefingId, artifactId: routine.artifactId ?? null, llmCalls: routine.llmCalls ?? 0 }),
  ]);
  return 'changed';
}

async function succeed(tx: Tx, owner: Owner, state: Row | undefined, checkId: string, read: Extract<CheckOutcome, { ok: true; read: unknown }>, nowMs: number): Promise<CheckResult> {
  const normalized = normalizeSnapshot(read.read);
  if (!normalized.ok) return fail(tx, owner, state, checkId, normalized.why, false, nowMs);
  const count = normalized.snapshot.activeLeadCount;
  const prospect = owner.terms.prospecting;
  const limit = owner.terms.limits.prospectRunsPerWeek;
  if (prospect?.enabled && limit && owner.terms.scopes.actions.includes('queue_research') && state?.prospecting_paused === false
    && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 && count < prospect.minActiveLeads
    && (!state.last_prospect_job_at || nowMs - Date.parse(String(state.last_prospect_job_at)) >= prospect.cooldownHours * 3600000)) {
    const active = await tx.rows("SELECT 1 FROM jobs WHERE responsibility_id = $1 AND status IN ('queued','running','waiting_capacity')", [owner.id]);
    if (!active.length && await spend(tx, responsibilityScope(owner.id), 'prospect_runs', owner.terms.tz, nowMs, limit)) {
      const accepted = await accept(tx, { clientMessageId: checkId, kind: 'research', text: prospect.query, stream: { stream: 'companion' }, spaceId: null });
      if (accepted.kind !== 'accepted' || accepted.replay) throw new Error('Prospect job identity conflict');
      await tx.rows('UPDATE jobs SET responsibility_id = $2, prospect_limit = $3 WHERE id = $1', [accepted.job.id, owner.id, prospect.maxProspects]);
      await tx.rows('UPDATE responsibility_state SET last_prospect_job_at = $2 WHERE responsibility_id = $1', [owner.id, iso(nowMs)]);
    }
  }
  const digest = digestOf(normalized.snapshot);
  const prev = parseSnapshot(state?.['snapshot']);
  const unchanged = state?.['digest'] === digest;
  const diff = unchanged ? { changes: [], gone: [] } : diffSnapshots(prev, normalized.snapshot);
  const made = await applyChanges(tx, owner, diff.changes, digest, prev === null, nowMs);
  await resolveGone(tx, owner.id, [...diff.gone, 'source'], nowMs);
  await tx.rows(
    `UPDATE responsibility_state SET snapshot = $2, digest = $3, snapshot_at = $4, last_attempt_at = $4, last_success_at = $4, consecutive_failures = 0, ${clearLease} WHERE responsibility_id = $1`,
    [owner.id, JSON.stringify(normalized.snapshot), digest, iso(nowMs)],
  );
  if (!unchanged && prev === null) await makeBriefing(tx, owner.id, 'first', 'first', nowMs);
  const outcome = unchanged ? 'unchanged' : 'changed';
  await tx.rows('UPDATE checks SET outcome = $2, finished_at = $3, detail = $4 WHERE id = $1', [checkId, outcome, iso(nowMs), JSON.stringify({ digest, items: made })]);
  return outcome;
}

/** Whether this result still belongs to the live agreement: same status, same epoch, still the lease holder. */
function stillValid(check: Row | undefined, resp: Row | undefined, state: Row | undefined): boolean {
  if (!check || !resp || check['outcome'] !== 'running') return false;
  return resp['status'] === 'active' && resp['epoch'] === check['epoch'] && state?.['lease_id'] === check['id'];
}

export async function completeCheck(c: Ctx, id: string, outcome: CheckOutcome): Promise<CheckResult> {
  return c.db.mutate(async (tx) => {
    const nowMs = c.now();
    const check = (await tx.rows<Row>('SELECT * FROM checks WHERE id = $1 FOR UPDATE', [id]))[0];
    const resp = check ? await lockResponsibility(tx, String(check['responsibility_id'])) : undefined;
    const state = resp ? (await tx.rows<Row>('SELECT * FROM responsibility_state WHERE responsibility_id = $1 FOR UPDATE', [String(resp['id'])]))[0] : undefined;
    if (!stillValid(check, resp, state)) {
      if (check?.['outcome'] === 'running') await tx.rows("UPDATE checks SET outcome = 'discarded', finished_at = $2 WHERE id = $1", [id, iso(nowMs)]);
      return 'discarded';
    }
    const owner: Owner = { id: String(resp!['id']), terms: termsOf(resp!['terms']) };
    const detailObj = check?.['detail'] as Readonly<Record<string, unknown>> | null | undefined;
    const isRoutine = detailObj?.['kind'] === 'routine' || (!owner.terms.scopes.sources.includes('zitemaker.pipeline') && routineMetaOfTerms(owner.terms) !== null);
    if (!outcome.ok) return fail(tx, owner, state, id, outcome.error, isRoutine, nowMs);
    if ('routine' in outcome) return succeedRoutine(tx, owner, resp!, state, id, outcome.routine, nowMs);
    return succeed(tx, owner, state, id, outcome, nowMs);
  });
}
