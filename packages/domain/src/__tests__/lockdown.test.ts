import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { BlockRule, Instant, LooseningEdit, NonEmpty, PresetId, TighteningEdit } from '../index';
import { clampRemoteTighten, instantFromMs, instantMs, MAX_REMOTE_LOCK_MS, parseTighteningEdits } from '../index';

const DAY = 86_400_000;
const P = 'deep' as PresetId;
const rule: BlockRule = { kind: 'domain', value: 'youtube.com' };
const arbNow = fc.integer({ min: Date.parse('2026-01-01T00:00:00Z'), max: Date.parse('2030-01-01T00:00:00Z') });

const arbTightening = (nowMs: number): fc.Arbitrary<TighteningEdit> => {
  const until = fc.integer({ min: -10 * DAY, max: 30 * DAY }).map((d) => instantFromMs(nowMs + d));
  return fc.oneof(
    fc.record({ edit: fc.constant('lock.start' as const), preset: fc.constant(P), until, why: fc.string() }),
    fc.record({ edit: fc.constant('lock.extend' as const), until }),
    fc.constant({ edit: 'block.add' as const, preset: P, rule }),
    fc.constant({ edit: 'allow.remove' as const, preset: P, rule }),
    fc.constant({ edit: 'schedule.add' as const, schedule: { preset: P, days: [1, 2], from: '09:00', to: '17:00' } }),
    fc.record({ edit: fc.constant('gauntlet.tighten' as const), rules: fc.record({ cooldownSec: fc.nat(), holdSec: fc.nat() }, { requiredKeys: [] }) }),
  );
};
const arbLoosening = (nowMs: number): fc.Arbitrary<LooseningEdit> =>
  fc.oneof(
    fc.constant({ edit: 'lock.shorten' as const, until: instantFromMs(nowMs) }),
    fc.constant({ edit: 'lock.release' as const }),
    fc.constant({ edit: 'block.remove' as const, preset: P, rule }),
    fc.constant({ edit: 'allow.add' as const, preset: P, rule }),
    fc.constant({ edit: 'schedule.remove' as const, schedule: { preset: P, days: [1], from: '09:00', to: '17:00' } }),
    fc.constant({ edit: 'gauntlet.loosen' as const, rules: { cooldownSec: 0 } }),
  );
const nonEmpty = <T>(a: fc.Arbitrary<T>): fc.Arbitrary<NonEmpty<T>> =>
  fc.tuple(a, fc.array(a, { maxLength: 7 })).map(([head, tail]): NonEmpty<T> => [head, ...tail]);

describe('clampRemoteTighten', () => {
  it('caps a week-long remote lock at 24h', () => {
    const now = '2026-12-07T12:00:00.000Z' as Instant;
    const [e] = clampRemoteTighten([{ edit: 'lock.start', preset: P, until: '2026-12-14T12:00:00.000Z' as Instant, why: 'exam week' }], now);
    expect(e).toEqual({ edit: 'lock.start', preset: P, until: '2026-12-08T12:00:00.000Z', why: 'exam week' });
  });

  it('property: every lock.start/extend ends ≤ now + 24h; everything else passes through untouched', () => {
    fc.assert(
      fc.property(arbNow.chain((n) => fc.tuple(fc.constant(n), nonEmpty(arbTightening(n)))), ([nowMs, edits]) => {
        const out = clampRemoteTighten(edits, instantFromMs(nowMs));
        expect(out).toHaveLength(edits.length);
        out.forEach((e, i) => {
          const original = edits[i] as TighteningEdit;
          if (e.edit === 'lock.start' || e.edit === 'lock.extend') {
            expect(instantMs(e.until)).toBeLessThanOrEqual(nowMs + MAX_REMOTE_LOCK_MS);
            if (original.edit === e.edit && instantMs(original.until) <= nowMs + MAX_REMOTE_LOCK_MS) expect(e).toBe(original);
            else expect({ ...e, until: original.edit === e.edit ? original.until : null }).toEqual(original);
          } else {
            expect(e).toBe(original);
          }
        });
        expect(clampRemoteTighten(out, instantFromMs(nowMs))).toEqual(out);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('parseTighteningEdits', () => {
  it('property: every valid tightening batch round-trips', () => {
    fc.assert(
      fc.property(arbNow.chain((n) => nonEmpty(arbTightening(n))), (edits) => {
        expect(parseTighteningEdits(JSON.parse(JSON.stringify(edits)))).toEqual(edits);
      }),
      { numRuns: 500 },
    );
  });

  it('property: a batch containing any loosening edit never decodes', () => {
    fc.assert(
      fc.property(
        arbNow.chain((n) => fc.tuple(fc.array(arbTightening(n), { maxLength: 4 }), arbLoosening(n), fc.nat())),
        ([tight, loose, pos]) => {
          const batch: unknown[] = [...tight];
          batch.splice(pos % (tight.length + 1), 0, loose);
          expect(parseTighteningEdits(batch)).toHaveProperty('issues');
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('rejects empty batches and smuggled fields', () => {
    expect(parseTighteningEdits([])).toHaveProperty('issues');
    expect(parseTighteningEdits([{ edit: 'lock.extend', until: '2026-12-08T00:00:00Z', release: true }])).toHaveProperty('issues');
    expect(parseTighteningEdits([{ edit: 'lock.extend', until: 'tomorrow' }])).toHaveProperty('issues');
  });
});
