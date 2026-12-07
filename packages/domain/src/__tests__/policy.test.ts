import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { CardId, ExternalFacts, GateContext, IsoDate, Predicate, PresenceInput, ProactiveSignal, Urgency, UrgencyRule } from '../index';
import { derivePresence, instantFromMs, nudgeGate, NUDGE_COOLDOWN_MS, ROOMS, scoreUrgency, sealExternalText, shouldCut } from '../index';

const NOW_MS = Date.parse('2026-12-07T12:00:00Z');
const NOW = instantFromMs(NOW_MS);
const RANK: Record<Urgency, number> = { now: 2, soon: 1, fyi: 0 };

const facts = (over: Partial<ExternalFacts> = {}): ExternalFacts => ({
  mentionsMe: false,
  senderLists: [],
  tags: [],
  text: sealExternalText(''),
  deadline: null,
  awaitingMe: false,
  ...over,
});

const leaf: fc.Arbitrary<Predicate> = fc.oneof(
  fc.constant({ is: 'mentions_me' as const }),
  fc.constantFrom('vip', 'client').map((list) => ({ is: 'sender_in' as const, list })),
  fc.array(fc.constantFrom('bug', 'billing', 'urgent'), { maxLength: 3 }).map((tags) => ({ is: 'tag_any' as const, tags })),
  fc.array(fc.constantFrom('asap', 'invoice', 'deadline', ''), { maxLength: 3 }).map((words) => ({ is: 'keyword_any' as const, words })),
  fc.integer({ min: -48, max: 96 }).map((hours) => ({ is: 'deadline_within' as const, hours })),
  fc.constant({ is: 'awaiting_me' as const }),
);
const { predicate } = fc.letrec<{ predicate: Predicate }>((tie) => ({
  predicate: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    leaf,
    fc.tuple(tie('predicate'), fc.array(tie('predicate'), { maxLength: 2 })).map(([p, ps]): Predicate => ({ all: [p, ...ps] })),
    fc.tuple(tie('predicate'), fc.array(tie('predicate'), { maxLength: 2 })).map(([p, ps]): Predicate => ({ any: [p, ...ps] })),
  ),
}));
const arbRule = fc.record({ name: fc.string({ minLength: 1, maxLength: 8 }), when: predicate, urgency: fc.constantFrom<Urgency>('now', 'soon', 'fyi') });
const arbFacts = fc
  .record({
    mentionsMe: fc.boolean(),
    senderLists: fc.subarray(['vip', 'client'] as ('vip' | 'client')[]),
    tags: fc.subarray(['bug', 'BILLING', 'other']),
    text: fc.constantFrom('', 'pay the INVOICE asap', 'deadline friday', 'asapx'),
    deadlineH: fc.option(fc.integer({ min: -72, max: 200 }), { nil: null }),
    awaitingMe: fc.boolean(),
  })
  .map(({ text, deadlineH, ...r }) => facts({ ...r, text: sealExternalText(text), deadline: deadlineH === null ? null : instantFromMs(NOW_MS + deadlineH * 3_600_000) }));

describe('scoreUrgency', () => {
  const rules: UrgencyRule[] = [
    { name: 'vip', when: { is: 'sender_in', list: 'vip' }, urgency: 'soon' },
    { name: 'vip-deadline', when: { all: [{ is: 'sender_in', list: 'vip' }, { is: 'deadline_within', hours: 24 }] }, urgency: 'now' },
    { name: 'money', when: { is: 'keyword_any', words: ['invoice'] }, urgency: 'soon' },
  ];

  it('picks the most urgent matching rule', () => {
    expect(scoreUrgency(rules, facts(), NOW)).toEqual({ urgency: 'fyi', rule: null });
    expect(scoreUrgency(rules, facts({ senderLists: ['vip'] }), NOW)).toEqual({ urgency: 'soon', rule: 'vip' });
    const soon = instantFromMs(NOW_MS + 3_600_000);
    expect(scoreUrgency(rules, facts({ senderLists: ['vip'], deadline: soon }), NOW)).toEqual({ urgency: 'now', rule: 'vip-deadline' });
    expect(scoreUrgency(rules, facts({ text: sealExternalText('Your INVOICE is ready') }), NOW)).toEqual({ urgency: 'soon', rule: 'money' });
    expect(scoreUrgency(rules, facts({ text: sealExternalText('invoices galore') }), NOW).rule).toBeNull();
  });

  it('property: deterministic, rule-order independent in urgency, and at least as urgent as every match', () => {
    fc.assert(
      fc.property(
        fc.array(arbRule, { maxLength: 6 }).chain((rs) => fc.tuple(fc.constant(rs), fc.shuffledSubarray(rs, { minLength: rs.length, maxLength: rs.length }))),
        arbFacts,
        ([rs, shuffled], f) => {
          const a = scoreUrgency(rs, f, NOW);
          expect(scoreUrgency(rs, f, NOW)).toEqual(a);
          expect(scoreUrgency(shuffled, f, NOW).urgency).toBe(a.urgency);
          for (const r of rs) {
            if (scoreUrgency([r], f, NOW).rule !== null) expect(RANK[a.urgency]).toBeGreaterThanOrEqual(RANK[r.urgency]);
          }
          if (a.rule !== null) expect(rs.some((r) => r.name === a.rule && r.urgency === a.urgency)).toBe(true);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('property: {all} and {any} obey their boolean laws', () => {
    fc.assert(
      fc.property(fc.array(predicate, { minLength: 1, maxLength: 3 }), arbFacts, (ps, f) => {
        const hit = (when: Predicate) => scoreUrgency([{ name: 'r', when, urgency: 'now' }], f, NOW).rule !== null;
        const [p, ...rest] = ps;
        if (!p) return;
        expect(hit({ all: [p, ...rest] })).toBe(ps.every(hit));
        expect(hit({ any: [p, ...rest] })).toBe(ps.some(hit));
      }),
      { numRuns: 500 },
    );
  });
});

const arbSignal: fc.Arbitrary<ProactiveSignal> = fc.oneof(
  fc.record({ signal: fc.constant('agent' as const), agent: fc.constantFrom('claude_code', 'codex' as const), phase: fc.constantFrom('working', 'needs_input', 'completed' as const), run: fc.constantFrom('r1', 'r2') }),
  fc.record({ signal: fc.constant('drift' as const), category: fc.constantFrom('social', 'gaming', 'adult' as const), minutes: fc.integer({ min: 0, max: 120 }) }),
  fc.record({ signal: fc.constant('first_unlock' as const), day: fc.constant('2026-12-07' as IsoDate) }),
  fc.record({ signal: fc.constant('late_night' as const), day: fc.constant('2026-12-07' as IsoDate) }),
  fc.record({ signal: fc.constant('urgent_card' as const), card: fc.constantFrom('c1' as CardId, 'c2' as CardId) }),
);
const arbCtx: fc.Arbitrary<GateContext> = fc.record({
  activity: fc.constantFrom('deep_work', 'light', 'idle', 'asleep' as const),
  lastNudge: fc.option(fc.integer({ min: 0, max: 24 * 60 }).map((m) => instantFromMs(NOW_MS - m * 60_000)), { nil: null }),
  ignoredStreak: fc.integer({ min: 0, max: 10 }),
});
const critical = (s: ProactiveSignal) => s.signal === 'urgent_card' || (s.signal === 'agent' && s.phase !== 'working');
const belowThreshold = (s: ProactiveSignal) => (s.signal === 'agent' && s.phase === 'working') || (s.signal === 'drift' && s.minutes < 15);

describe('nudgeGate', () => {
  it('walks cooldown → backoff → deliver for an ambient signal', () => {
    const drift: ProactiveSignal = { signal: 'drift', category: 'social', minutes: 40 };
    const ctx = (minsAgo: number, ignoredStreak = 2): GateContext => ({ activity: 'light', lastNudge: instantFromMs(NOW_MS - minsAgo * 60_000), ignoredStreak });
    expect(nudgeGate(drift, ctx(5), NOW)).toEqual({ deliver: false, why: 'cooldown' });
    expect(nudgeGate(drift, ctx(30), NOW)).toEqual({ deliver: false, why: 'backoff' });
    expect(nudgeGate(drift, ctx(81), NOW)).toMatchObject({ deliver: true });
    expect(nudgeGate(drift, { activity: 'deep_work', lastNudge: null, ignoredStreak: 0 }, NOW)).toEqual({ deliver: false, why: 'deep_work' });
    expect(nudgeGate({ ...drift, minutes: 5 }, ctx(999), NOW)).toEqual({ deliver: false, why: 'below_threshold' });
  });

  it('property: deterministic, and the occurrence key depends only on the signal and the moment', () => {
    fc.assert(
      fc.property(arbSignal, arbCtx, arbCtx, (s, c1, c2) => {
        const a = nudgeGate(s, c1, NOW);
        expect(nudgeGate(s, c1, NOW)).toEqual(a);
        const b = nudgeGate(s, c2, NOW);
        if (a.deliver && b.deliver) expect(a.occurrence).toBe(b.occurrence);
      }),
      { numRuns: 1000 },
    );
  });

  it('property: deep work and sleep are protected from every non-critical signal', () => {
    fc.assert(
      fc.property(arbSignal, arbCtx, (s, c) => {
        const v = nudgeGate(s, c, NOW);
        if (belowThreshold(s)) expect(v).toEqual({ deliver: false, why: 'below_threshold' });
        else if (critical(s)) expect(v.deliver).toBe(true);
        else if (c.activity === 'deep_work' || c.activity === 'asleep') expect(v).toEqual({ deliver: false, why: 'deep_work' });
      }),
      { numRuns: 1000 },
    );
  });

  it('property: waiting longer never blocks, ignoring more never unblocks', () => {
    fc.assert(
      fc.property(arbSignal, arbCtx, fc.integer({ min: 0, max: 48 * 60 }), fc.integer({ min: 0, max: 5 }), (s, c, waitMin, more) => {
        const v = nudgeGate(s, c, NOW);
        if (v.deliver) expect(nudgeGate(s, c, instantFromMs(NOW_MS + waitMin * 60_000)).deliver).toBe(true);
        if (!v.deliver) expect(nudgeGate(s, { ...c, ignoredStreak: c.ignoredStreak + more }, NOW).deliver).toBe(false);
        if (c.lastNudge !== null && NOW_MS - Date.parse(c.lastNudge) < NUDGE_COOLDOWN_MS && !critical(s)) expect(v.deliver).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('shouldCut, presence, rooms', () => {
  it('cuts warm on size, cold on idle', () => {
    expect(shouldCut({ tokens: 130_000, deltaTokens: 0, idleMs: 0, cacheTtlMs: 300_000 })).toBe('warm');
    expect(shouldCut({ tokens: 10_000, deltaTokens: 2_500, idleMs: 0, cacheTtlMs: 300_000 })).toBe('warm');
    expect(shouldCut({ tokens: 40_000, deltaTokens: 0, idleMs: 400_000, cacheTtlMs: 300_000 })).toBe('cold');
    expect(shouldCut({ tokens: 20_000, deltaTokens: 0, idleMs: 400_000, cacheTtlMs: 300_000 })).toBeNull();
  });

  it('property: offline dominates presence, then lock', () => {
    const arbPresence = fc.record({
      link: fc.constantFrom('live', 'catching_up', 'offline' as const),
      turn: fc.constantFrom('idle', 'listening', 'running' as const),
      agent: fc.constantFrom(null, 'working', 'needs_input', 'completed' as const),
      taint: fc.constantFrom('clean', 'tainted' as const),
      lock: fc.constantFrom('open', 'locked' as const),
    }) as fc.Arbitrary<PresenceInput>;
    fc.assert(
      fc.property(arbPresence, (i) => {
        const p = derivePresence(i);
        if (i.link === 'offline') expect(p).toBe('offline');
        else if (i.lock === 'locked') expect(p).toBe('locked');
        else if (i.turn === 'idle' && i.agent === null) expect(p).toBe(i.taint === 'tainted' ? 'careful' : 'resting');
      }),
    );
  });

  it('puts exactly Today, Spaces, Learn, Inbox and Lockdown in the rail', () => {
    expect(Object.entries(ROOMS).filter(([, r]) => r.rail).map(([k]) => k)).toEqual(['today', 'space', 'learn', 'inbox', 'lockdown']);
  });
});
