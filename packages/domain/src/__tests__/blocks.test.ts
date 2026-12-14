import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AnyItem, BlockSpec, CoreBlockName, IsoDate, ItemId, SpaceId } from '../index';
import { bound, CORE_BLOCKS, CORE_KINDS, f, parseBlock, parseFields, parseKindFields } from '../index';
import { at, graph, item, reader } from './fixtures';

const S1 = 'space-1' as SpaceId;
const HOUR = 3_600_000;

describe('registries', () => {
  it('has exactly the 17 core kinds and 25 core blocks', () => {
    expect(Object.keys(CORE_KINDS)).toHaveLength(17);
    expect(Object.keys(CORE_BLOCKS)).toHaveLength(25);
    const byData = (d: BlockSpec['data']) => Object.values(CORE_BLOCKS).filter((b: BlockSpec) => b.data === d).length;
    expect([byData('bound'), byData('measured'), byData('authored')]).toEqual([15, 2, 8]);
    for (const b of Object.values(CORE_BLOCKS) as BlockSpec[]) expect(typeof b.select === 'function').toBe(b.data === 'bound');
  });

  it('append-only kinds are exactly the evidence kinds', () => {
    const appendOnly = Object.entries(CORE_KINDS).filter(([, k]) => k.appendOnly).map(([n]) => n);
    expect(appendOnly.sort()).toEqual(['attempt', 'habit_log', 'observation']);
  });
});

describe('field validation', () => {
  it('parses a full task and rejects unknown or mistyped fields', () => {
    const ok = parseKindFields(CORE_KINDS.task, { title: 'Ship', state: 'todo', size: 'micro', due: '2026-12-09', parent: null });
    expect(ok.ok).toBe(true);
    const bad = parseKindFields(CORE_KINDS.task, { title: 3, state: 'overdue', size: 'micro', due: '2026-02-30', smuggled: 1 });
    expect(bad).toEqual({
      ok: false,
      issues: ['smuggled: unknown field', 'title: expected text', 'state: expected one of todo, doing, done, dropped', 'due: expected YYYY-MM-DD'],
    });
  });

  it('parses memory fields, categories, and nullable supersededBy refs', () => {
    const valid = parseKindFields(CORE_KINDS.memory, {
      topic: 'Zitemaker pricing',
      category: 'project',
      pinned: true,
      confidence: 'stated',
      validFrom: '2026-12-14',
      supersededBy: null,
    });
    expect(valid.ok).toBe(true);

    const invalid = parseKindFields(CORE_KINDS.memory, {
      topic: 'Bad',
      category: 'ephemeral',
      pinned: true,
      confidence: 'guessed',
      validFrom: '2026-12-14',
      supersededBy: 'mem-2',
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.issues).toEqual([
        'category: expected one of core, person, project, preference, commitment, procedure, pattern',
        'confidence: expected one of stated, observed',
      ]);
    }
  });

  it('runs the kind invariant on the merged state', () => {
    const t = 'track-1';
    expect(parseKindFields(CORE_KINDS.learn_slots, { first: t, second: t })).toEqual({ ok: false, issues: ['same track in both slots'] });
    expect(parseKindFields(CORE_KINDS.learn_slots, { first: t, second: null }).ok).toBe(true);
  });

  it('validates doc fields through their schemas', () => {
    const plan = (priorities: unknown) => parseKindFields(CORE_KINDS.day_plan, { on: '2026-12-07', priorities });
    expect(plan(['t1', 't2', 't3']).ok).toBe(true);
    expect(plan([]).ok).toBe(false);
    expect(plan(['t1', 't2', 't3', 't4']).ok).toBe(false);
    expect(plan(['t1', 't1']).ok).toBe(false);
    const track = (g: unknown) => parseKindFields(CORE_KINDS.skill_track, { goal: 'x', graph: g, phase: 'learning' });
    expect(track({ subskills: [{ id: 'a', name: 'A' }], edges: [] })).toEqual({ ok: false, issues: ['graph: graph: needs at least 4 subskills, got 1'] });
    const layout = (l: unknown) => parseKindFields(CORE_KINDS.space, { name: 'Z', accentHue: 40, texture: 'grain', effect: null, layout: l });
    expect(layout([{ block: 'task_board', slot: 'main', order: 0, params: {} }, { block: 'github/pulls', slot: 'side', order: 1, params: {} }]).ok).toBe(true);
    expect(layout([{ block: 'not_a_block', slot: 'main', order: 0, params: {} }]).ok).toBe(false);
  });

  it('property: parseFields never throws on arbitrary input', () => {
    fc.assert(
      fc.property(fc.constantFrom(...Object.values(CORE_KINDS)), fc.anything(), (kind, raw) => {
        const r = parseFields(kind.fields, raw);
        expect(typeof r.ok).toBe('boolean');
      }),
      { numRuns: 1000 },
    );
  });
});

describe('parseBlock', () => {
  const moduleBlocks = { 'releases/checklist': bound({ spaceId: f.ref('space') }, () => []) } satisfies Record<string, BlockSpec>;

  it('accepts valid core and module blocks, from objects or JSON', () => {
    expect(parseBlock({ type: 'day_timeline', params: { on: '2026-12-07' } }, {})).toEqual({ type: 'day_timeline', params: { on: '2026-12-07' } });
    expect(parseBlock({ type: 'action_choices', params: { prompt: 'Next move?', choices: [{ label: 'Plan day', reply: 'Plan my day' }] } }, {})).toEqual({
      type: 'action_choices',
      params: { prompt: 'Next move?', choices: [{ label: 'Plan day', reply: 'Plan my day' }] },
    });
    expect(parseBlock({ type: 'lockdown_card', params: { preset: 'focus', minutes: 90, why: 'Ship checkout' } }, {})).toEqual({
      type: 'lockdown_card',
      params: { preset: 'focus', minutes: 90, why: 'Ship checkout' },
    });
    expect(parseBlock({ type: 'space_overview', params: { spaceId: 's1' } }, {})).toEqual({ type: 'space_overview', params: { spaceId: 's1' } });
    expect(parseBlock({ type: 'day_brief', params: { on: '2026-12-07' } }, {})).toEqual({ type: 'day_brief', params: { on: '2026-12-07' } });
    expect(parseBlock({ type: 'check_in_card', params: { on: '2026-12-07' } }, {})).toEqual({ type: 'check_in_card', params: { on: '2026-12-07' } });
    expect(parseBlock('{"type":"metric_chart","params":{"metric":"mood","days":7}}', {})).toEqual({
      type: 'metric_chart',
      params: { metric: 'mood', days: 7 },
    });
    expect(parseBlock({ type: 'releases/checklist', params: { spaceId: 's' } }, moduleBlocks)).toEqual({ type: 'releases/checklist', params: { spaceId: 's' } });
  });

  it.each([
    ['not JSON', '{nope'],
    ['expected { type, params }', [1, 2]],
    ['unknown block evil', { type: 'evil', params: {} }],
    ['unknown block __proto__', { type: '__proto__', params: {} }],
    ['unknown block unverified', { type: 'unverified', params: {} }],
    ['unknown block github/pulls', { type: 'github/pulls', params: {} }],
    ['unexpected keys: html', { type: 'first_step', params: {}, html: '<script>' }],
    ['metric: expected one of sleep_hours, mood, coding_minutes, distraction_minutes, habit_hit_rate, tasks_done', { type: 'metric_chart', params: { metric: 'rm -rf', days: 7 } }],
  ])('returns unverified: %s', (reason, raw) => {
    const b = parseBlock(raw, moduleBlocks);
    expect(b.type).toBe('unverified');
    if (b.type === 'unverified') expect(b.reason).toContain(reason);
  });

  it('property: never throws, and anything not unverified re-parses to itself', () => {
    const blockish = fc.record({ type: fc.oneof(fc.constantFrom(...(Object.keys(CORE_BLOCKS) as CoreBlockName[])), fc.string()), params: fc.anything() });
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.string(), fc.json(), blockish), (raw) => {
        const b = parseBlock(raw, moduleBlocks);
        if (b.type === 'unverified') expect(typeof b.raw).toBe('string');
        else expect(parseBlock(JSON.parse(JSON.stringify(b)), moduleBlocks)).toEqual(b);
      }),
      { numRuns: 2000 },
    );
  });
});

describe('bound selects read live items only', () => {
  const task = (title: string, over: { parent?: ItemId<'task'> | null; id?: string; lifecycle?: 'live' | 'archived' } = {}) =>
    item('task', { title, state: 'todo', size: 'normal', due: null, parent: over.parent ?? null }, { spaceId: S1, id: over.id ?? title, lifecycle: over.lifecycle ?? 'live' });
  const ids = (xs: readonly AnyItem[]) => xs.map((x) => x.id);

  it('day_timeline orders the day’s events by start', () => {
    const ev = (id: string, h: number) => item('event', { title: id, start: at(6 * 24 * HOUR + h * HOUR), minutes: 30, flex: 'fixed' }, { id });
    const r = reader([ev('late', 15), ev('early', 9), ev('tomorrow', 30)]);
    expect(ids(CORE_BLOCKS.day_timeline.select({ on: '2026-12-07' as IsoDate }, r))).toEqual(['early', 'late']);
  });

  it('priority_stack keeps plan order and leaves gaps for forgotten tasks', () => {
    const plan = item('day_plan', { on: '2026-12-07' as IsoDate, priorities: ['b', 'gone', 'a'] as never });
    const r = reader([plan, task('a'), task('b')]);
    expect(ids(CORE_BLOCKS.priority_stack.select({ on: '2026-12-07' as IsoDate }, r))).toEqual(['b', 'a']);
  });

  it('roadmap walks descendants and survives a parent cycle', () => {
    const r = reader([task('root'), task('c1', { parent: 'root' as ItemId<'task'> }), task('c2', { parent: 'c1' as ItemId<'task'> }), task('x', { lifecycle: 'archived', parent: 'root' as ItemId<'task'> })]);
    expect(ids(CORE_BLOCKS.roadmap.select({ root: 'root' as ItemId<'task'> }, r))).toEqual(['root', 'c1', 'c2']);
    const loop = reader([task('p', { parent: 'q' as ItemId<'task'> }), task('q', { parent: 'p' as ItemId<'task'> })]);
    expect(ids(CORE_BLOCKS.roadmap.select({ root: 'p' as ItemId<'task'> }, loop))).toEqual(['p', 'q']);
  });

  it('habit_rhythm windows logs to `days` ending at the newest log', () => {
    const habit = item('habit', { title: 'Run', direction: 'build', perWeek: 3 }, { id: 'h' });
    const log = (on: string) => item('habit_log', { habit: 'h' as ItemId<'habit'>, on: on as IsoDate, result: 'done' }, { id: on });
    const r = reader([habit, log('2026-12-01'), log('2026-12-05'), log('2026-12-07')]);
    expect(ids(CORE_BLOCKS.habit_rhythm.select({ habit: 'h' as ItemId<'habit'>, days: 3 }, r))).toEqual(['h', '2026-12-07', '2026-12-05']);
  });

  it('socratic_drill returns the track and that drill’s attempts in fold order', () => {
    const g = graph(['a', 'b', 'c', 'd'], []);
    const track = item('skill_track', { goal: 'g', graph: g, phase: 'learning' }, { id: 'track-1' });
    const att = (id: string, drill: string, ms: number) =>
      item('attempt', { track: 'track-1' as ItemId<'skill_track'>, subskill: 'a' as never, drill: drill as never, mode: 'applied', grade: 'good', help: 'unaided', edgeCase: false, at: at(ms) }, { id });
    const r = reader([track, att('2', 'd1', 5), att('1', 'd1', 5), att('3', 'd2', 1)]);
    const out = CORE_BLOCKS.socratic_drill.select({ track: 'track-1' as ItemId<'skill_track'>, subskill: 'a' as never, drill: 'd1' as never, question: 'q' }, r);
    expect(ids(out)).toEqual(['track-1', '1', '2']);
  });
});
