import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Stance, Taint } from '../index';
import { archive, create, downgradeByHedgeLexicon, edit, joinTaint, sealExternalText, unsealExternalText, WRITE_POLICY } from '../index';
import { item } from './fixtures';

const STANCES = ['clear', 'reversal', 'self_report', 'hedged', 'implied', 'vent'] as const satisfies readonly Stance[];
/** commit < propose < diary: how much a disposition holds back. */
const caution = (s: Stance, t: Taint) => ({ commit: 0, propose: 1, diary: 2 })[WRITE_POLICY[s][t].do];

describe('op constructors capture CAS evidence', () => {
  const task = item('task', { title: 'Ship', state: 'todo', size: 'normal', due: null, parent: null }, { version: 4, body: 'old' });

  it('edit records the preimage of exactly the fields it changes', () => {
    expect(edit(task, { state: 'done' })).toEqual({
      op: 'patch',
      kind: 'task',
      id: task.id,
      set: { state: 'done' },
      base: { version: 4, preimage: { state: 'todo' } },
    });
  });

  it('edit with a body records the body seen under the reserved key', () => {
    expect(edit(task, {}, 'new')).toMatchObject({ body: 'new', base: { version: 4, preimage: { body: 'old' } } });
  });

  it('archive records the lifecycle it saw', () => {
    expect(archive(task)).toEqual({ op: 'archive', kind: 'task', id: task.id, base: { version: 4, preimage: { lifecycle: 'live' } } });
  });

  it('create mints a fresh uuidv7 id each time', () => {
    const fields = { title: 'x', state: 'todo', size: 'micro', due: null, parent: null } as const;
    const a = create('task', null, fields);
    const b = create('task', null, fields);
    expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a.id).not.toBe(b.id);
    expect(a).toMatchObject({ op: 'create', kind: 'task', spaceId: null, fields, body: '' });
  });
});

describe('downgradeByHedgeLexicon', () => {
  it.each([
    ['clear', 'Move launch to Friday', 'clear'],
    ['reversal', 'Actually move the launch to Friday', 'reversal'],
    ['clear', 'I think maybe Friday?', 'hedged'],
    ['reversal', 'probably push it to Monday', 'hedged'],
    ['clear', 'Friday-ish works', 'hedged'],
    ['clear', 'maybe I’ll kill the startup', 'vent'],
    ['clear', 'screw it, drop everything', 'vent'],
    ['self_report', 'maybe gamed till 3am', 'self_report'],
    ['hedged', 'definitely Friday', 'hedged'],
    ['vent', 'Move launch to Friday', 'vent'],
    ['implied', 'I think John hates serifs', 'implied'],
  ] as const)('%s + %j → %s', (reported, text, expected) => {
    expect(downgradeByHedgeLexicon(reported, text)).toBe(expected);
  });

  const hedgy = fc.constantFrom('maybe', 'i think', 'probably', 'not sure', 'kinda', 'i give up', 'screw it', 'fml', '', 'friday', 'done');
  const text = fc.oneof(fc.string(), fc.array(hedgy, { maxLength: 6 }).map((ws) => ws.join(' ')), fc.string({ unit: 'grapheme' }));

  it('property: strictly monotonic — never relaxes the write disposition, in either taint column', () => {
    fc.assert(
      fc.property(fc.constantFrom(...STANCES), text, fc.constantFrom<Taint>('clean', 'tainted'), (reported, userText, taint) => {
        const out = downgradeByHedgeLexicon(reported, userText);
        expect(caution(out, taint)).toBeGreaterThanOrEqual(caution(reported, taint));
      }),
      { numRuns: 2000 },
    );
  });

  it('property: only clear/reversal move, only toward hedged/vent, and the result is a fixed point', () => {
    fc.assert(
      fc.property(fc.constantFrom(...STANCES), text, (reported, userText) => {
        const out = downgradeByHedgeLexicon(reported, userText);
        if (reported === 'clear' || reported === 'reversal') expect([reported, 'hedged', 'vent']).toContain(out);
        else expect(out).toBe(reported);
        expect(downgradeByHedgeLexicon(out, userText)).toBe(out);
      }),
      { numRuns: 2000 },
    );
  });
});

describe('WRITE_POLICY', () => {
  it('a tainted session never commits and vents never leave the diary', () => {
    for (const s of STANCES) {
      expect(WRITE_POLICY[s].tainted.do).not.toBe('commit');
      if (s === 'vent') expect(WRITE_POLICY[s]).toEqual({ clean: { do: 'diary' }, tainted: { do: 'diary' } });
    }
  });
});

describe('trust', () => {
  it('property: taint is a join-semilattice with tainted absorbing', () => {
    const t = fc.constantFrom<Taint>('clean', 'tainted');
    fc.assert(
      fc.property(t, t, t, (a, b, c) => {
        expect(joinTaint(a, b)).toBe(joinTaint(b, a));
        expect(joinTaint(a, joinTaint(b, c))).toBe(joinTaint(joinTaint(a, b), c));
        expect(joinTaint(a, a)).toBe(a);
        expect(joinTaint(a, 'tainted')).toBe('tainted');
      }),
    );
  });

  it('property: external text never leaks through coercion, only through the fenced unseal', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (raw) => {
        const ext = sealExternalText(raw);
        expect(`${ext}`).toBe('[external text]');
        expect(JSON.stringify({ ext })).toBe('{"ext":"[external text]"}');
        expect(Object.keys(ext)).toEqual([]);
        expect(Object.isFrozen(ext)).toBe(true);
        expect(unsealExternalText(ext)).toBe(raw);
      }),
    );
  });
});
