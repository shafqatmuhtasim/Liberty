import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { encompassCredit, isSkillGraph, parseSkillGraph } from '../index';
import { arbDag, bruteForceCredit, graph, sid } from './fixtures';

const raw = (n: number, edges: readonly (readonly [number, number, number])[]) => ({
  subskills: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `S${i}` })),
  edges: edges.map(([a, b, encompass]) => ({ from: `s${a}`, to: `s${b}`, encompass })),
});

describe('parseSkillGraph', () => {
  it('accepts a valid DAG and brands it', () => {
    const g = parseSkillGraph(raw(4, [[0, 1, 0.5], [1, 2, 1], [2, 3, 0]]));
    expect(isSkillGraph(g)).toBe(true);
  });

  it('reports every issue at once', () => {
    const g = parseSkillGraph({
      subskills: [{ id: 'a', name: 'A' }, { id: 'a', name: 'A2' }],
      edges: [{ from: 'a', to: 'ghost', encompass: 2 }],
    });
    expect(g).toEqual(
      expect.arrayContaining([
        'graph: needs at least 4 subskills, got 2',
        'subskills: duplicate id a',
        'edges: unknown subskill ghost',
        'edges: encompass a→ghost must be within [0, 1]',
      ]),
    );
  });

  it('rejects malformed payloads without throwing', () => {
    for (const bad of [null, 42, 'graph', [], { subskills: 'x', edges: [] }, { subskills: [{ id: '' , name: 'x' }], edges: [] }]) {
      expect(isSkillGraph(parseSkillGraph(bad))).toBe(false);
    }
  });

  it('property: rejects every cyclic graph', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 4, max: 8 }).chain((n) =>
          fc.tuple(fc.constant(n), fc.shuffledSubarray(Array.from({ length: n }, (_, i) => i), { minLength: 2 })),
        ),
        ([n, cycle]) => {
          const edges = cycle.map((node, i) => [node, cycle[(i + 1) % cycle.length] as number, 0.5] as const);
          const g = parseSkillGraph(raw(n, edges));
          expect(g).toEqual(['edges: prerequisite cycle']);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('property: rejects every graph with fewer than 4 subskills', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3 }), (n) => {
        expect(isSkillGraph(parseSkillGraph(raw(n, [])))).toBe(false);
      }),
    );
  });

  it('property: rejects every out-of-range or non-finite encompass', () => {
    const outOfRange = fc.oneof(
      fc.double({ max: -Number.MIN_VALUE, noNaN: true }),
      fc.double({ min: 1 + Number.EPSILON, noNaN: true }),
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    fc.assert(
      fc.property(fc.integer({ min: 4, max: 8 }), outOfRange, (n, w) => {
        expect(isSkillGraph(parseSkillGraph(raw(n, [[0, 1, w]])))).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it('property: accepts every random DAG with in-range weights', () => {
    fc.assert(
      fc.property(arbDag(4, 9), (g) => {
        expect(isSkillGraph(g)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});

describe('encompassCredit', () => {
  it('takes the best path through a diamond, never the sum', () => {
    const g = graph(['a', 'b', 'c', 'd'], [['a', 'b', 0.8], ['a', 'c', 0.6], ['b', 'd', 1], ['c', 'd', 1]]);
    const credit = encompassCredit(g, sid('d'));
    expect(credit.get(sid('a'))).toBeCloseTo(0.8);
    expect(credit.get(sid('b'))).toBe(1);
    expect(credit.get(sid('c'))).toBe(1);
    expect(credit.has(sid('d'))).toBe(false);
  });

  it('gives nothing to non-ancestors', () => {
    const g = graph(['a', 'b', 'c', 'd'], [['a', 'b', 0.5], ['c', 'd', 0.5]]);
    expect([...encompassCredit(g, sid('b')).keys()]).toEqual([sid('a')]);
  });

  it('property: equals the max-product over all paths and stays within [0, 1] on random DAGs', () => {
    fc.assert(
      fc.property(arbDag(4, 8), fc.nat(), (g, pick) => {
        const from = g.subskills[pick % g.subskills.length]?.id ?? sid('s0');
        const fast = encompassCredit(g, from);
        const slow = bruteForceCredit(g, from);
        expect([...fast.keys()].sort()).toEqual([...slow.keys()].sort());
        for (const [p, c] of fast) {
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
          expect(c).toBeCloseTo(slow.get(p) ?? Number.NaN, 12);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('property: stacking parallel diamonds never pushes credit above the best single path', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 6 }), fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 6, maxLength: 6 }), (width, ws) => {
        const mids = Array.from({ length: width }, (_, i) => `m${i}`);
        const edges = mids.flatMap((m, i) => [['top', m, ws[i] ?? 1] as const, [m, 'bottom', 1] as const]);
        const g = graph(['top', 'bottom', ...mids], edges);
        const best = Math.max(...mids.map((_, i) => ws[i] ?? 1));
        expect(encompassCredit(g, sid('bottom')).get(sid('top'))).toBeCloseTo(best, 12);
      }),
      { numRuns: 300 },
    );
  });
});
