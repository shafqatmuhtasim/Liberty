import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DrillId, Item, ItemId, Mastery } from '../index';
import {
  allowedMoves,
  assessmentGate,
  CORE_KINDS,
  claimSlot,
  DAY_MS,
  deriveMastery,
  drillState,
  frontier,
  fsrsReview,
  nextDrill,
  parseKindFields,
  permitReveal,
  retrievability,
} from '../index';
import { arbAttempts, arbDag, at, attempt, graph, item, reader, sid } from './fixtures';

const NOW = at(90 * DAY_MS);
const snapshot = (m: Mastery) => [...m].sort(([a], [b]) => (a < b ? -1 : 1));
const chain = graph(['a', 'b', 'c', 'd'], [['a', 'b', 0.9], ['b', 'c', 0.9], ['c', 'd', 0.9]]);

describe('fsrsReview', () => {
  it('seeds stability by grade and is 0.9 retrievable after `stability` days', () => {
    const m = fsrsReview(null, 'good', at(0));
    expect(m.stability).toBeCloseTo(3.173);
    expect(retrievability(m, at(m.stability * DAY_MS))).toBeCloseTo(0.9, 10);
    expect(fsrsReview(null, 'easy', at(0)).stability).toBeGreaterThan(fsrsReview(null, 'again', at(0)).stability);
  });

  it('grows stability on spaced success and shrinks it on a lapse', () => {
    const m = fsrsReview(null, 'good', at(0));
    const later = at(5 * DAY_MS);
    expect(fsrsReview(m, 'good', later).stability).toBeGreaterThan(m.stability);
    expect(fsrsReview(m, 'again', later).stability).toBeLessThan(m.stability);
    expect(fsrsReview(m, 'easy', later).stability).toBeGreaterThan(fsrsReview(m, 'hard', later).stability);
  });

  it('property: difficulty stays in [1, 10] and stability stays positive', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom('again', 'hard', 'good', 'easy' as const), fc.integer({ min: 0, max: 30 })), { maxLength: 30 }), (reviews) => {
        let m = null as ReturnType<typeof fsrsReview> | null;
        let t = 0;
        for (const [grade, gapDays] of reviews) {
          t += gapDays * DAY_MS;
          m = fsrsReview(m, grade, at(t));
          expect(m.difficulty).toBeGreaterThanOrEqual(1);
          expect(m.difficulty).toBeLessThanOrEqual(10);
          expect(m.stability).toBeGreaterThan(0);
        }
      }),
    );
  });
});

describe('deriveMastery', () => {
  it('climbs the explicit promotion ladder', () => {
    const level = (...as: Item<'attempt'>[]) => deriveMastery(chain, as, NOW).get(sid('a'))?.level;
    expect(level(attempt('1', 'a', 0, { help: 'after_reveal' }))).toBe(1);
    expect(level(attempt('1', 'a', 0, { help: 'hinted' }))).toBe(2);
    expect(level(attempt('1', 'a', 0))).toBe(3);
    expect(level(attempt('1', 'a', 0, { mode: 'applied' }))).toBe(4);
    expect(level(attempt('1', 'a', 0, { mode: 'diagnostic' }))).toBe(3);
    expect(level(attempt('1', 'a', 0, { mode: 'applied' }), attempt('2', 'a', 8 * DAY_MS, { edgeCase: true }))).toBe(5);
    expect(level(attempt('1', 'a', 0, { mode: 'applied' }), attempt('2', 'a', 6 * DAY_MS, { edgeCase: true }))).toBe(4);
    expect(level(attempt('1', 'a', 0), attempt('2', 'a', DAY_MS, { grade: 'again' }))).toBe(2);
    expect(level(attempt('1', 'a', 0, { help: 'hinted' }), attempt('2', 'a', DAY_MS, { grade: 'again' }))).toBe(2);
  });

  it('ignores attempts after now and on unknown subskills', () => {
    const m = deriveMastery(chain, [attempt('1', 'a', 100 * DAY_MS), attempt('2', 'zz', 0)], NOW);
    expect(m.get(sid('a'))).toEqual({ level: 0, memory: null, retrievability: null });
    expect(m.has(sid('zz'))).toBe(false);
  });

  it('FIRe: an unaided pass refreshes a seen prerequisite without promoting it', () => {
    const base = [attempt('1', 'c', 0, { help: 'hinted' })];
    const before = deriveMastery(chain, base, NOW).get(sid('c'));
    const after = deriveMastery(chain, [...base, attempt('2', 'd', 20 * DAY_MS)], NOW).get(sid('c'));
    expect(after?.level).toBe(before?.level);
    expect(after?.memory?.stability).toBeGreaterThan(before?.memory?.stability ?? Infinity);
    expect(after?.memory?.lastReview && before?.memory?.lastReview && after.memory.lastReview > before.memory.lastReview).toBe(true);
    expect(after?.memory?.difficulty).toBe(before?.memory?.difficulty);
  });

  it('FIRe: credit below 0.05 is dropped', () => {
    const weak = graph(['a', 'b', 'c', 'd'], [['a', 'b', 0.04]]);
    const base = [attempt('1', 'a', 0)];
    const before = deriveMastery(weak, base, NOW).get(sid('a'));
    expect(deriveMastery(weak, [...base, attempt('2', 'b', 10 * DAY_MS)], NOW).get(sid('a'))).toEqual(before);
  });

  it('property: order-independent — any shuffle of the attempts yields the identical mastery map', () => {
    fc.assert(
      fc.property(
        arbDag().chain((g) =>
          arbAttempts(g).chain((as) => fc.tuple(fc.constant(g), fc.constant(as), fc.shuffledSubarray(as, { minLength: as.length, maxLength: as.length }))),
        ),
        ([g, attempts, shuffled]) => {
          expect(snapshot(deriveMastery(g, shuffled, NOW))).toEqual(snapshot(deriveMastery(g, attempts, NOW)));
        },
      ),
      { numRuns: 300 },
    );
  });

  it('property: unseen subskills gain no knowledge by implication', () => {
    fc.assert(
      fc.property(arbDag().chain((g) => fc.tuple(fc.constant(g), arbAttempts(g))), ([g, attempts]) => {
        const seen = new Set(attempts.map((a) => a.fields.subskill));
        for (const [id, m] of deriveMastery(g, attempts, NOW)) {
          if (!seen.has(id)) expect(m).toEqual({ level: 0, memory: null, retrievability: null });
        }
      }),
      { numRuns: 300 },
    );
  });

  it('property: implicit FIRe credit never changes a level — levels depend only on own attempts', () => {
    fc.assert(
      fc.property(arbDag().chain((g) => fc.tuple(fc.constant(g), arbAttempts(g))), ([g, attempts]) => {
        const full = deriveMastery(g, attempts, NOW);
        for (const { id } of g.subskills) {
          const own = deriveMastery(g, attempts.filter((a) => a.fields.subskill === id), NOW);
          expect(full.get(id)?.level).toBe(own.get(id)?.level);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('property: every derived value is in range', () => {
    fc.assert(
      fc.property(arbDag().chain((g) => fc.tuple(fc.constant(g), arbAttempts(g))), ([g, attempts]) => {
        for (const m of deriveMastery(g, attempts, NOW).values()) {
          expect(m.level).toBeGreaterThanOrEqual(0);
          expect(m.level).toBeLessThanOrEqual(5);
          if (m.retrievability !== null) {
            expect(m.retrievability).toBeGreaterThan(0);
            expect(m.retrievability).toBeLessThanOrEqual(1);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe('frontier and assessment', () => {
  it('frontier = below 3 with every prerequisite at 3+', () => {
    expect(frontier(chain, deriveMastery(chain, [], NOW))).toEqual([sid('a')]);
    const m = deriveMastery(chain, [attempt('1', 'a', 0), attempt('2', 'b', DAY_MS, { help: 'hinted' })], NOW);
    expect(frontier(chain, m)).toEqual([sid('b')]);
  });

  it('assessmentGate lists everything missing, then opens', () => {
    const passAll = ['a', 'b', 'c', 'd'].map((s, i) => attempt(`p${i}`, s, i * DAY_MS));
    const gate = assessmentGate(chain, deriveMastery(chain, passAll.slice(0, 3), NOW), passAll.slice(0, 3));
    expect(gate).toEqual({ ready: false, missing: ['D is below level 3', 'an integrative final pass', 'a real-world rep'] });
    const all = [
      ...passAll,
      attempt('f', 'd', 10 * DAY_MS, { mode: 'integrative_final' }),
      attempt('r', 'd', 11 * DAY_MS, { mode: 'real_world_rep' }),
    ];
    expect(assessmentGate(chain, deriveMastery(chain, all, NOW), all)).toEqual({ ready: true });
  });
});

describe('Socratic drills', () => {
  const miss = (id: string, t: number) => attempt(id, 'a', t, { grade: 'again' });

  it('derives the drill state from its attempts', () => {
    expect(drillState([])).toEqual({ phase: 'asking', attempts: 0 });
    expect(drillState([miss('1', 0)])).toEqual({ phase: 'asking', attempts: 1 });
    expect(drillState([miss('2', 1), miss('1', 0)])).toEqual({ phase: 'struggling', attempts: 2 });
    expect(drillState([miss('1', 0), attempt('2', 'a', 1)])).toEqual({ phase: 'passed' });
    expect(drillState([miss('1', 0), miss('2', 1), attempt('3', 'a', 2, { help: 'after_reveal', grade: 'again' })])).toEqual({ phase: 'revealed' });
  });

  it('reveal is only on the menu, and only permitted, after two genuine attempts', () => {
    expect(allowedMoves({ phase: 'asking', attempts: 1 })).not.toContain('reveal');
    expect(allowedMoves({ phase: 'struggling', attempts: 2 })).toContain('reveal');
    expect(permitReveal('d1' as DrillId, { phase: 'struggling', attempts: 2 })).toEqual({ drill: 'd1' });
    expect(() => permitReveal('d1' as DrillId, { phase: 'struggling', attempts: 1 })).toThrow(RangeError);
    expect(() => permitReveal('d1' as DrillId, { phase: 'asking', attempts: 1 } as never)).toThrow(RangeError);
  });
});

describe('claimSlot', () => {
  const T = (n: number) => `track-${n}` as ItemId<'skill_track'>;
  const slotValue = fc.option(fc.integer({ min: 1, max: 4 }).map(T), { nil: null });

  it('property: never exceeds two slots and never places one track in both', () => {
    fc.assert(
      fc.property(
        fc.tuple(slotValue, slotValue).filter(([a, b]) => a === null || a !== b),
        fc.integer({ min: 1, max: 5 }).map(T),
        ([first, second], track) => {
          const slots = item('learn_slots', { first, second }, { version: 7 });
          const op = claimSlot(slots, track);
          if (op === 'full') {
            expect(first !== null && second !== null && first !== track && second !== track).toBe(true);
            return;
          }
          if (op.op !== 'patch' || op.kind !== 'learn_slots') throw new Error('expected a learn_slots patch');
          const next = { ...slots.fields, ...op.set };
          expect(parseKindFields(CORE_KINDS.learn_slots, next).ok).toBe(true);
          expect([next.first, next.second].filter((t) => t === track)).toHaveLength(1);
          expect(op.base.version).toBe(7);
          for (const [k, v] of Object.entries(op.base.preimage)) expect(v).toBe(slots.fields[k as 'first' | 'second']);
          if (first !== null && first !== track) expect(next.first).toBe(first);
          if (second !== null && second !== track) expect(next.second).toBe(second);
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('nextDrill', () => {
  const track = (id: string, phase: 'learning' | 'parked' = 'learning') =>
    item('skill_track', { goal: id, graph: chain, phase }, { id });
  const slots = (first: string | null, second: string | null = null) =>
    item('learn_slots', { first: first as ItemId<'skill_track'> | null, second: second as ItemId<'skill_track'> | null });

  it('only drills slotted, active tracks', () => {
    expect(nextDrill(reader([track('t1')]), NOW)).toBeNull();
    expect(nextDrill(reader([track('t1', 'parked'), slots('t1')]), NOW)).toBeNull();
    expect(nextDrill(reader([track('t1'), slots('t1')]), NOW)).toEqual({ track: 't1', target: 'a', refreshes: [], why: 'frontier' });
  });

  it('prefers a frontier node that refreshes fading prerequisites', () => {
    const t = track('t1');
    const history = [attempt('1', 'a', 0), attempt('2', 'b', DAY_MS)].map((a) => ({ ...a, fields: { ...a.fields, track: t.id } }));
    const plan = nextDrill(reader([t, slots('t1'), ...history]), NOW);
    expect(plan).toEqual({ track: 't1', target: 'c', refreshes: ['b', 'a'], why: 'frontier' });
  });
});
