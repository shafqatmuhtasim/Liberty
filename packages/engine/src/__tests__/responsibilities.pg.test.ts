import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DeviceId } from '@liberty/domain';
import type { LibertyEngine, PipelineRead, ResponsibilitiesUserPort, ResponsibilitiesWorkerPort, ResponsibilityView } from '../index';
import { createEngine, mintDeviceAuth, pipelineTerms } from '../index';
import { useEngine } from './harness';

const h = useEngine();
const clock = { t: Date.parse('2026-12-14T08:00:00Z') };
const at = (iso: string) => {
  clock.t = Date.parse(iso);
};
const engines: LibertyEngine[] = [];
let engine!: LibertyEngine;
const fresh = (): LibertyEngine => {
  const e = createEngine({ url: h.url, responsibilities: { now: () => clock.t } }, []);
  engines.push(e);
  return e;
};
beforeAll(() => {
  engine = fresh();
});
afterAll(async () => {
  await Promise.all(engines.map((e) => e.close()));
});
const owner = (): ResponsibilitiesUserPort => engine.responsibilities.user(mintDeviceAuth('test-pc' as DeviceId));
const worker = (): ResponsibilitiesWorkerPort => engine.responsibilities.worker();

const lead = (id: string, at: string | null = '2026-12-14T00:00:00Z') => ({ id, business_name: `Client ${id}`, next_follow_up_at: at });
const read = (due: readonly string[], calls: readonly string[] = [], approve = 0, send = 0): PipelineRead => ({
  crm: { drafts_to_approve: approve, drafts_to_send: send, follow_ups_due: due.map((id) => lead(id)), calls_today: calls.map((id) => lead(id)) },
});

async function must<T>(p: Promise<{ ok: true; value: T } | { ok: false; why: string; issues?: readonly string[] }>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`refused: ${r.why} ${(r.issues ?? []).join('; ')}`);
  return r.value;
}

async function accepted(): Promise<ResponsibilityView> {
  const proposed = await must(owner().propose({ terms: pipelineTerms('UTC'), proposedBy: 'liber', originKey: randomUUID() }));
  return must(owner().accept(proposed.id));
}

/** Queues and claims one read, then completes it with `outcome`. */
async function runCheck(id: string, outcome: Parameters<ResponsibilitiesWorkerPort['completeCheck']>[1]) {
  await must(owner().checkNow(id));
  await worker().tick();
  const claimed = await worker().claimChecks(100);
  const mine = claimed.find((c) => c.responsibilityId === id);
  expect(mine).toBeDefined();
  return worker().completeCheck(mine!.id, outcome);
}
const items = (id: string, status?: 'open' | 'resolved') => owner().items({ responsibilityId: id, ...(status ? { status } : {}) });
const quiet = async (id: string) => {
  // Park every other responsibility's pending notices so a claim in one test sees only its own.
  await h.q("UPDATE notifications SET status = 'suppressed', reason = 'test' WHERE status = 'pending' AND (responsibility_id IS DISTINCT FROM $1)", [id]);
};

describe('standalone reminders', () => {
  it('fires once for a due instant across two racing workers and a restart, with no responsibility involved', async () => {
    at('2026-12-14T08:00:00Z');
    const r = await must(owner().setReminder({ title: 'Review my week', rule: { kind: 'once', date: '2026-12-14', time: '09:00', tz: 'UTC' } }));
    expect(r.responsibilityId).toBeNull();
    expect(r.nextDueAt).toBe('2026-12-14T09:00:00.000Z');
    expect(await worker().tick()).toMatchObject({ fired: 0 });

    at('2026-12-14T09:00:20Z');
    const [a, b] = await Promise.all([worker().tick(), worker().tick()]);
    expect(a.fired + b.fired).toBe(1);
    engine = fresh();
    expect((await worker().tick()).fired).toBe(0);

    const fires = await h.q('SELECT * FROM automation_fires WHERE automation_id = $1', [r.id]);
    expect(fires).toHaveLength(1);
    const notices = await worker().claimNotices(10);
    const mine = notices.filter((n) => n.url.includes(r.id));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.body).toBe('A reminder you set is due.');
    expect(JSON.stringify(mine[0])).not.toContain('Review my week');
    expect(await worker().claimNotices(10)).toHaveLength(0);
    await worker().finishNotice(mine[0]!.id, { sent: 1 });
    expect((await owner().reminders()).find((x) => x.id === r.id)?.status).toBe('done');
  });

  it('fires a missed instant once, late, and never replays the backlog', async () => {
    at('2026-12-15T08:00:00Z');
    const r = await must(owner().setReminder({ title: 'Daily stretch', preview: true, rule: { kind: 'daily', times: ['09:00'], tz: 'UTC' } }));
    at('2026-12-18T11:00:00Z');
    expect((await worker().tick()).fired).toBe(1);
    const [fire] = await h.q<{ late_ms: number; occurrence_key: string }>('SELECT late_ms, occurrence_key FROM automation_fires WHERE automation_id = $1', [r.id]);
    expect(fire?.occurrence_key).toBe('2026-12-18T09:00:00.000Z');
    expect(Number(fire?.late_ms)).toBe(2 * 3_600_000);
    const stored = (await owner().reminders()).find((x) => x.id === r.id);
    expect(stored?.nextDueAt).toBe('2026-12-19T09:00:00.000Z');
    const notice = (await worker().claimNotices(10)).find((n) => n.tag === `reminder-${r.id}`);
    expect(notice?.body).toBe('Daily stretch');
  });

  it('refuses a past time and free-text rules, and leaves legacy triggers inert', async () => {
    at('2026-12-20T08:00:00Z');
    expect(await owner().setReminder({ title: 'Too late', rule: { kind: 'once', date: '2026-12-01', time: '09:00', tz: 'UTC' } })).toMatchObject({ ok: false, why: 'in_past' });
    expect(await owner().setReminder({ title: 'Vague', rule: 'every friday afternoon' })).toMatchObject({ ok: false, why: 'invalid' });
    await h.q("INSERT INTO triggers (id, spec) VALUES ('legacy', '{\"every\":\"friday\"}')");
    await worker().tick();
    expect(await h.q('SELECT 1 FROM trigger_fire')).toHaveLength(0);
  });

  it('is idempotent on its origin key and cancelling silences a pending notice', async () => {
    at('2026-12-21T08:00:00Z');
    const input = { title: 'Pay invoice', originKey: randomUUID(), rule: { kind: 'once', date: '2026-12-21', time: '08:30', tz: 'UTC' } } as const;
    const first = await must(owner().setReminder(input));
    const again = await must(owner().setReminder(input));
    expect(again.id).toBe(first.id);
    at('2026-12-21T08:31:00Z');
    await worker().tick();
    await must(owner().cancelReminder(first.id));
    expect((await worker().claimNotices(10)).filter((n) => n.url.includes(first.id))).toHaveLength(0);
  });
});

describe('agreement', () => {
  it('keeps a suggestion inactive until accepted, and lets an independent reminder outlive ending', async () => {
    at('2026-12-22T08:00:00Z');
    const reminder = await must(owner().setReminder({ title: 'Independent', rule: { kind: 'daily', times: ['10:00'], tz: 'UTC' } }));
    const proposed = await must(owner().propose({ terms: pipelineTerms('UTC'), proposedBy: 'liber', tainted: true }));
    expect(proposed.status).toBe('proposed');
    expect(proposed.rules).toHaveLength(0);
    await worker().tick();
    expect(await h.q("SELECT 1 FROM checks WHERE responsibility_id = $1", [proposed.id])).toHaveLength(0);

    const active = await must(owner().accept(proposed.id));
    expect(active.status).toBe('active');
    expect(active.rules).toHaveLength(4);
    expect(active.tainted).toBe(true);
    const ended = await must(owner().end(active.id, 'Stop managing sales'));
    expect(ended).toMatchObject({ status: 'ended', rules: [] });
    expect((await owner().reminders()).find((r) => r.id === reminder.id)?.status).toBe('active');
    expect(await owner().accept(active.id)).toMatchObject({ ok: false, why: 'wrong_state' });
  });

  it('customizes terms on accept, and declining stores nothing runnable', async () => {
    const proposed = await must(owner().propose({ terms: pipelineTerms('UTC'), proposedBy: 'owner' }));
    const edited = { ...pipelineTerms('UTC'), objective: 'Only chase warm leads.', limits: { checksPerDay: 3, notificationsPerDay: 2, followUpsPerDay: 1 } };
    const active = await must(owner().accept(proposed.id, edited));
    expect(active.terms.objective).toBe('Only chase warm leads.');
    expect(active.usage.find((u) => u.metric === 'checks')?.limit).toBe(3);
    const declined = await must(owner().propose({ terms: pipelineTerms('UTC'), proposedBy: 'liber' }));
    await must(owner().decline(declined.id));
    expect(await owner().accept(declined.id)).toMatchObject({ ok: false, why: 'wrong_state' });
  });

  it('refuses rules outside the agreed scopes and holds wider scopes for consent', async () => {
    const narrow = { ...pipelineTerms('UTC'), scopes: { sources: ['zitemaker.pipeline'] as const, actions: ['review_item'] as const } };
    expect(await owner().propose({ terms: narrow, proposedBy: 'liber' })).toMatchObject({ ok: false, why: 'invalid' });
    const active = await accepted();
    const wider = { ...active.terms, limits: { ...active.terms.limits, checksPerDay: 100 }, objective: 'Keep sales healthy.' };
    const edited = await must(owner().edit(active.id, wider));
    expect(edited.terms.objective).toBe('Keep sales healthy.');
    expect(edited.terms.limits.checksPerDay).toBe(24);
    expect(edited.pendingTerms?.limits.checksPerDay).toBe(100);
    const granted = await must(owner().consent(active.id, true));
    expect(granted.terms.limits.checksPerDay).toBe(100);
    expect(granted.pendingTerms).toBeNull();
  });
});

describe('pipeline changes', () => {
  it('reads once, ignores reordered rows, reports one item per new lead, resolves cleared ones, and shows an outage', async () => {
    at('2026-12-23T09:00:00Z');
    const r = await accepted();
    expect(await runCheck(r.id, { ok: true, read: read(['a', 'b'], ['c']) })).toBe('changed');
    const first = await items(r.id, 'open');
    expect(first.map((i) => i.changeKind).sort()).toEqual(['call_booked', 'lead_due', 'lead_due']);
    expect(first.every((i) => i.notify === 'briefing')).toBe(true);
    expect(await owner().briefings(r.id)).toHaveLength(1);

    at('2026-12-23T09:05:00Z');
    expect(await runCheck(r.id, { ok: true, read: read(['b', 'a'], ['c']) })).toBe('unchanged');
    expect(await items(r.id)).toHaveLength(3);

    at('2026-12-23T09:10:00Z');
    expect(await runCheck(r.id, { ok: true, read: read(['b', 'a', 'd'], ['c']) })).toBe('changed');
    const open = await items(r.id, 'open');
    const fresh = open.filter((i) => i.subjectKey === 'lead:d');
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ notify: 'decision', followUp: { state: 'pending', attempts: 0 } });
    expect(open).toHaveLength(4);

    at('2026-12-23T09:15:00Z');
    expect(await runCheck(r.id, { ok: true, read: read(['d'], ['c']) })).toBe('changed');
    const resolved = await items(r.id, 'resolved');
    expect(resolved.map((i) => i.subjectKey).sort()).toEqual(['lead:a', 'lead:b']);
    expect(resolved.every((i) => i.resolution === 'source_changed')).toBe(true);

    at('2026-12-23T09:20:00Z');
    expect(await runCheck(r.id, { ok: false, error: 'Zitemaker is unavailable' })).toBe('failed');
    const down = (await owner().responsibility(r.id))!;
    expect(down.health).toMatchObject({ state: 'failed', consecutiveFailures: 1, lastFailure: 'Zitemaker is unavailable' });
    expect((await items(r.id, 'open')).filter((i) => i.changeKind === 'source_stale')).toHaveLength(1);
    const snapshots = await h.q<{ digest: string }>('SELECT digest FROM responsibility_state WHERE responsibility_id = $1', [r.id]);

    at('2026-12-23T09:25:00Z');
    expect(await runCheck(r.id, { ok: true, read: read(['d'], ['c']) })).toBe('unchanged');
    expect((await h.q<{ digest: string }>('SELECT digest FROM responsibility_state WHERE responsibility_id = $1', [r.id]))[0]?.digest).toBe(snapshots[0]?.digest);
    expect((await owner().responsibility(r.id))?.health.state).toBe('fresh');
    expect((await items(r.id, 'open')).filter((i) => i.changeKind === 'source_stale')).toHaveLength(0);
  });

  it('treats a missing CRM area as a failed read, never as an empty pipeline', async () => {
    at('2026-12-24T09:00:00Z');
    const r = await accepted();
    expect(await runCheck(r.id, { ok: true, read: { crm: null } })).toBe('failed');
    expect((await owner().responsibility(r.id))?.health.state).toBe('failed');
  });

  it('retains a resume check past the daily budget and runs it once the next day', async () => {
    at('2026-12-24T14:00:00Z');
    const base = pipelineTerms('UTC');
    const proposed = await must(owner().propose({ terms: { ...base, limits: { ...base.limits, checksPerDay: 1 } }, proposedBy: 'owner' }));
    const r = await must(owner().accept(proposed.id));
    await runCheck(r.id, { ok: true, read: read([]) });
    await must(owner().pause(r.id));
    await must(owner().resume(r.id));
    await worker().tick();
    await worker().tick();
    const pending = () => h.q('SELECT reconcile_needed FROM responsibility_state WHERE responsibility_id = $1', [r.id]);
    expect(await pending()).toEqual([{ reconcile_needed: true }]);
    at('2026-12-25T00:01:00Z');
    await worker().tick();
    await worker().tick();
    expect(await pending()).toEqual([{ reconcile_needed: false }]);
    expect(await h.q("SELECT trigger FROM checks WHERE responsibility_id = $1 AND outcome = 'running'", [r.id])).toEqual([{ trigger: 'reconcile' }]);
  });

  it('discards a result that lands after a pause, then reconciles current state on resume', async () => {
    at('2026-12-25T09:00:00Z');
    const r = await accepted();
    await must(owner().checkNow(r.id));
    await worker().tick();
    const claim = (await worker().claimChecks(100)).find((c) => c.responsibilityId === r.id)!;
    await must(owner().pause(r.id));
    expect(await worker().completeCheck(claim.id, { ok: true, read: read(['p']) })).toBe('discarded');
    expect(await items(r.id)).toHaveLength(0);
    expect((await h.q('SELECT snapshot FROM responsibility_state WHERE responsibility_id = $1', [r.id]))[0]?.['snapshot']).toBeNull();

    at('2026-12-25T10:00:00Z');
    await worker().tick();
    expect((await worker().claimChecks(100)).filter((c) => c.responsibilityId === r.id)).toHaveLength(0);
    await must(owner().resume(r.id));
    await worker().tick();
    const again = (await worker().claimChecks(100)).find((c) => c.responsibilityId === r.id)!;
    expect(again.trigger).toBe('reconcile');
    expect(await worker().completeCheck(again.id, { ok: true, read: read(['p']) })).toBe('changed');
    expect((await items(r.id, 'open')).map((i) => i.subjectKey)).toContain('lead:p');
  });

  it('stops a queued check when the daily budget is gone, and a second claim cannot hold the same lease', async () => {
    at('2026-12-26T09:00:00Z');
    const proposed = await must(owner().propose({ terms: { ...pipelineTerms('UTC'), limits: { checksPerDay: 1, notificationsPerDay: 6, followUpsPerDay: 10 } }, proposedBy: 'owner' }));
    const r = await must(owner().accept(proposed.id));
    await worker().tick();
    const [claim] = (await worker().claimChecks(100)).filter((c) => c.responsibilityId === r.id);
    expect(claim?.responsibilityId).toBe(r.id);
    expect((await worker().claimChecks(100)).filter((c) => c.responsibilityId === r.id)).toHaveLength(0);
    await worker().completeCheck(claim!.id, { ok: true, read: read([]) });
    await must(owner().checkNow(r.id));
    await worker().tick();
    expect(await h.q("SELECT 1 FROM checks WHERE responsibility_id = $1 AND outcome = 'budget'", [r.id])).toHaveLength(1);
    expect((await owner().responsibility(r.id))?.usage.find((u) => u.metric === 'checks')).toMatchObject({ used: 1, limit: 1 });
  });
});

describe('notifications and briefings', () => {
  it('holds a decision during quiet hours and releases it after, once', async () => {
    at('2026-12-27T09:00:00Z');
    await must(owner().setPrefs({ quietHours: { from: '22:00', to: '07:00', tz: 'UTC' }, quietAppliesToReminders: false, globalNotificationsPerDay: 20 }));
    const r = await accepted();
    await runCheck(r.id, { ok: true, read: read([]) });
    at('2026-12-27T23:00:00Z');
    await runCheck(r.id, { ok: true, read: read(['q']) });
    await quiet(r.id);
    expect(await worker().claimNotices(10)).toHaveLength(0);
    const [held] = await h.q<{ earliest_at: string; reason: string }>("SELECT earliest_at, reason FROM notifications WHERE responsibility_id = $1 AND class = 'decision'", [r.id]);
    expect(new Date(held!.earliest_at).toISOString()).toBe('2026-12-28T07:00:00.000Z');
    expect(held?.reason).toBe('quiet_hours');

    at('2026-12-28T07:01:00Z');
    const sent = await worker().claimNotices(10);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toBe('Something needs your decision.');
    expect(JSON.stringify(sent)).not.toContain('Client q');
    await worker().finishNotice(sent[0]!.id, { sent: 2 });
    expect(await worker().claimNotices(10)).toHaveLength(0);
    await must(owner().setPrefs({ quietHours: null, quietAppliesToReminders: false, globalNotificationsPerDay: 20 }));
  });

  it('keeps a resolved follow-up silent after a restart', async () => {
    at('2026-12-29T09:00:00Z');
    const r = await accepted();
    await runCheck(r.id, { ok: true, read: read([]) });
    at('2026-12-29T09:30:00Z');
    await runCheck(r.id, { ok: true, read: read(['z']) });
    const item = (await items(r.id, 'open')).find((i) => i.subjectKey === 'lead:z')!;
    await must(owner().resolveItem(item.id, 'I called them'));
    engine = fresh();
    await quiet(r.id);
    expect(await worker().claimNotices(10)).toHaveLength(0);
    const [row] = await h.q<{ status: string; reason: string }>("SELECT status, reason FROM notifications WHERE responsibility_id = $1 AND class = 'decision'", [r.id]);
    expect(row).toMatchObject({ status: 'suppressed', reason: 'resolved' });
  });

  it('suppresses notices for a paused responsibility and for an item already read', async () => {
    at('2026-12-30T09:00:00Z');
    const r = await accepted();
    await runCheck(r.id, { ok: true, read: read([]) });
    at('2026-12-30T09:30:00Z');
    await runCheck(r.id, { ok: true, read: read(['m']) });
    const item = (await items(r.id, 'open')).find((i) => i.subjectKey === 'lead:m')!;
    await must(owner().readItem(item.id));
    await quiet(r.id);
    expect(await worker().claimNotices(10)).toHaveLength(0);
    expect((await h.q<{ reason: string }>("SELECT reason FROM notifications WHERE responsibility_id = $1 AND class = 'decision'", [r.id]))[0]?.reason).toBe('read');
  });

  it('writes a scheduled briefing only when something changed, linked to its items', async () => {
    at('2026-12-31T08:00:00Z');
    const r = await accepted();
    await runCheck(r.id, { ok: true, read: read([]) });
    at('2026-12-31T09:10:00Z');
    await runCheck(r.id, { ok: true, read: read([], ['k']) });
    const before = (await owner().briefings(r.id)).length;
    at('2026-12-31T09:20:00Z');
    await worker().tick();
    const made = await owner().briefings(r.id);
    expect(made.length).toBe(before + 1);
    const call = (await items(r.id, 'open')).find((i) => i.changeKind === 'call_booked')!;
    expect(made[0]!.itemIds).toContain(call.id);
    expect(JSON.stringify(made[0]!.summary)).toContain(call.id);

    at('2027-01-01T09:20:00Z');
    await worker().tick();
    expect((await owner().briefings(r.id)).length).toBe(before + 1);
  });
});

describe('follow-up handoff', () => {
  it('hands a lead over once, spends the budget once, and lets a failed attempt retry', async () => {
    at('2027-01-04T09:00:00Z');
    const proposed = await must(owner().propose({ terms: { ...pipelineTerms('UTC'), limits: { checksPerDay: 24, notificationsPerDay: 6, followUpsPerDay: 1 } }, proposedBy: 'owner' }));
    const r = await must(owner().accept(proposed.id));
    await runCheck(r.id, { ok: true, read: read([]) });
    at('2027-01-04T09:30:00Z');
    await runCheck(r.id, { ok: true, read: read(['x', 'y']) });
    const [x, y] = ['x', 'y'].map((id) => items(r.id, 'open').then((all) => all.find((i) => i.subjectKey === `lead:${id}`)!));
    const itemX = (await x)!;
    const itemY = (await y)!;

    const begun = await must(owner().beginFollowUp(itemX.id));
    expect(begun).toMatchObject({ leadId: 'x', leadName: 'Client x', kind: 'follow_up', responsibilityId: r.id });
    expect(begun.operationKey).toBe(itemX.followUp?.operationKey);
    expect(await owner().beginFollowUp(itemX.id)).toMatchObject({ ok: false, why: 'busy' });
    await must(owner().finishFollowUp(itemX.id, { ok: false, error: 'dashboard offline' }));
    expect(await must(owner().beginFollowUp(itemX.id))).toMatchObject({ operationKey: begun.operationKey });
    const done = await must(owner().finishFollowUp(itemX.id, { ok: true, ref: 'decision-1' }));
    expect(done).toMatchObject({ status: 'resolved', followUp: { state: 'forwarded', ref: 'decision-1' } });
    expect(await owner().beginFollowUp(itemX.id)).toMatchObject({ ok: false });
    expect(await owner().beginFollowUp(itemY.id)).toMatchObject({ ok: false, why: 'limit_reached' });
  });
});

it('budgets low pipeline checks, requires consent and stops only owned research', async () => {
  at('2026-12-14T08:00:00Z');
  const active = await accepted();
  const terms = { ...active.terms, scopes: { ...active.terms.scopes, actions: [...active.terms.scopes.actions, 'queue_research'] },
    limits: { ...active.terms.limits, prospectRunsPerWeek: 2 },
    prospecting: { enabled: true, query: 'Find dentists in Leeds', minActiveLeads: 5, maxProspects: 3, cooldownHours: 12 } };
  const id = active.id;
  expect((await must(owner().edit(id, terms))).terms.prospecting).toBeUndefined();
  await must(owner().consent(id, true));
  const low = () => runCheck(id, { ok: true, read: { ...read([]), activeLeadCount: 1 } });
  const jobs = () => h.q('SELECT status, prospect_limit FROM jobs WHERE responsibility_id = $1 ORDER BY created_at', [id]);
  await low();
  await low();
  expect(await jobs()).toEqual([{status:'queued', prospect_limit:3}]);
  await must(owner().pauseProspecting(id));
  await low();
  expect(await jobs()).toEqual([{status:'stopped', prospect_limit:3}]);
  await must(owner().resumeProspecting(id));
  await low();
  expect(await jobs()).toHaveLength(1);
  clock.t += 13 * 3600000;
  await low();
  expect(await jobs()).toHaveLength(2);
  await must(owner().pause(id));
  expect(await jobs()).toMatchObject([{status:'stopped'},{status:'stopped'}]);
  await must(owner().resume(id));
  clock.t += 13 * 3600000;
  await low();
  expect(await jobs()).toHaveLength(2);
  const edit = await must(owner().edit(id, { ...terms, prospecting: { ...terms.prospecting, minActiveLeads: 10 } }));
  expect(edit.terms.prospecting?.minActiveLeads).toBe(5);
  await must(owner().end(id));
});

it('does not count handled approval notices toward routine notification backoff', async () => {
  at('2027-01-11T08:00:00Z');
  const custom = createEngine({
    url: h.url,
    decisions: {
      accounts: () => [{ id: 'gmail:owner@test.org', provider: 'gmail', label: 'Mail', operations: ['send_message'] }],
      now: () => new Date(clock.t),
    },
    responsibilities: { now: () => clock.t },
  }, []);
  engines.push(custom);
  const auth = mintDeviceAuth('test-pc' as DeviceId);
  const rw = custom.responsibilities.user(auth);
  const rwWorker = custom.responsibilities.worker();
  const proposed = await must(rw.propose({ terms: pipelineTerms('UTC'), proposedBy: 'liber', originKey: randomUUID() }));
  const r = await must(rw.accept(proposed.id));
  await quiet(r.id);

  const decRes = await custom.decisions.agent().propose({
    requestId: randomUUID(),
    account: 'gmail:owner@test.org',
    operation: 'send_message',
    payload: { to: ['a@test.org'], subject: 'Hi', body: 'Hello' },
    reason: 'Test',
    origin: { kind: 'pipeline', taint: 'clean' },
  });
  if (decRes.kind !== 'created') throw new Error(decRes.kind);
  const dec = decRes.decision;

  const sentApprovals = await rwWorker.claimNotices(10);
  const approvalNotice = sentApprovals.find((n) => n.tag === `decision-${dec.id}`);
  expect(approvalNotice).toBeDefined();
  await rwWorker.finishNotice(approvalNotice!.id, { sent: 1 });
  expect((await custom.decisions.owner(auth).deny(dec.id, dec.hash)).kind).toBe('done');

  at('2027-01-11T08:25:00Z');
  await rwWorker.tick();
  const claim = (await rwWorker.claimChecks(100)).find((c) => c.responsibilityId === r.id)!;
  expect(claim).toBeDefined();
  await rwWorker.completeCheck(claim.id, { ok: true, read: read([], ['call-1']) });

  const routine = await rwWorker.claimNotices(10);
  expect(routine.some((n) => n.url.includes(r.id) && n.tag.startsWith('briefing-'))).toBe(true);
});
