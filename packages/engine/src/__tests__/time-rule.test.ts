import { describe, expect, it } from 'vitest';
import type { TimeRule } from '../responsibilities/time-rule';
import { describeRule, inQuietHours, localDayKey, nextOccurrence, parseQuietHours, parseTimeRule, previousOccurrence, quietEnd, wallToMs } from '../responsibilities/time-rule';

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
const at = (s: string) => Date.parse(s);

describe('time rules', () => {
  it('keeps wall time across a daylight-saving change', () => {
    const rule: TimeRule = { kind: 'daily', times: ['09:00'], tz: 'America/New_York' };
    // 2026-03-08 is spring forward in New York: 09:00 is UTC-5 the day before and UTC-4 after.
    expect(iso(nextOccurrence(rule, at('2026-03-07T15:00:00Z')))).toBe('2026-03-08T13:00:00.000Z');
    expect(iso(nextOccurrence(rule, at('2026-03-08T13:00:00Z')))).toBe('2026-03-09T13:00:00.000Z');
    expect(iso(nextOccurrence(rule, at('2026-03-06T15:00:00Z')))).toBe('2026-03-07T14:00:00.000Z');
  });

  it('moves a time inside the spring-forward gap to the first instant after it', () => {
    expect(iso(wallToMs(2026, 3, 8, 2, 30, 'America/New_York'))).toBe('2026-03-08T07:30:00.000Z');
  });

  it('takes the first of a time that happens twice when clocks fall back', () => {
    // 2026-11-01 01:30 happens at 05:30Z (EDT) and 06:30Z (EST).
    expect(iso(wallToMs(2026, 11, 1, 1, 30, 'America/New_York'))).toBe('2026-11-01T05:30:00.000Z');
  });

  it('honours a zone with no daylight saving and a half-hour offset', () => {
    expect(iso(nextOccurrence({ kind: 'daily', times: ['09:00'], tz: 'Asia/Dhaka' }, at('2026-12-12T00:00:00Z')))).toBe('2026-12-12T03:00:00.000Z');
    expect(iso(nextOccurrence({ kind: 'daily', times: ['09:00'], tz: 'Asia/Kolkata' }, at('2026-12-12T00:00:00Z')))).toBe('2026-12-12T03:30:00.000Z');
  });

  it('finds the next weekday, skipping the weekend', () => {
    const rule: TimeRule = { kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], tz: 'Europe/London' };
    // Friday 2026-12-11 16:00 UTC -> next is Monday 2026-12-14 09:00 (GMT).
    expect(iso(nextOccurrence(rule, at('2026-12-11T16:00:00Z')))).toBe('2026-12-14T09:00:00.000Z');
    expect(iso(nextOccurrence(rule, at('2026-12-14T09:00:00Z')))).toBe('2026-12-14T15:00:00.000Z');
  });

  it('clamps a monthly day to the end of a short month', () => {
    const rule: TimeRule = { kind: 'monthly', day: 31, times: ['10:00'], tz: 'UTC' };
    expect(iso(nextOccurrence(rule, at('2026-02-01T00:00:00Z')))).toBe('2026-02-28T10:00:00.000Z');
    expect(iso(nextOccurrence(rule, at('2026-02-28T10:00:00Z')))).toBe('2026-03-31T10:00:00.000Z');
  });

  it('fires a one-off once and then has no next time', () => {
    const rule: TimeRule = { kind: 'once', date: '2026-12-18', time: '09:00', tz: 'Asia/Dhaka' };
    expect(iso(nextOccurrence(rule, at('2026-12-01T00:00:00Z')))).toBe('2026-12-18T03:00:00.000Z');
    expect(nextOccurrence(rule, at('2026-12-18T03:00:00Z'))).toBeNull();
    expect(previousOccurrence(rule, at('2026-12-17T00:00:00Z'))).toBeNull();
    expect(iso(previousOccurrence(rule, at('2026-12-30T00:00:00Z')))).toBe('2026-12-18T03:00:00.000Z');
  });

  it('finds the latest missed occurrence, so downtime coalesces into one', () => {
    const rule: TimeRule = { kind: 'daily', times: ['09:00'], tz: 'UTC' };
    expect(iso(previousOccurrence(rule, at('2026-12-12T11:30:00Z')))).toBe('2026-12-12T09:00:00.000Z');
    expect(iso(previousOccurrence(rule, at('2026-12-12T08:59:00Z')))).toBe('2026-12-11T09:00:00.000Z');
  });

  it('knows quiet hours that wrap midnight, in the owner zone', () => {
    const quiet = { from: '22:00', to: '07:00', tz: 'Asia/Dhaka' };
    expect(inQuietHours(at('2026-12-12T17:00:00Z'), quiet)).toBe(true); // 23:00 Dhaka
    expect(inQuietHours(at('2026-12-12T00:30:00Z'), quiet)).toBe(true); // 06:30 Dhaka, quiet until 07:00
    expect(inQuietHours(at('2026-12-12T01:00:00Z'), quiet)).toBe(false); // 07:00 Dhaka
    expect(inQuietHours(at('2026-12-11T23:30:00Z'), quiet)).toBe(true); // 05:30 Dhaka
    expect(iso(quietEnd(at('2026-12-12T17:00:00Z'), quiet))).toBe('2026-12-13T01:00:00.000Z');
    expect(quietEnd(at('2026-12-12T08:00:00Z'), quiet)).toBe(at('2026-12-12T08:00:00Z'));
    expect(inQuietHours(at('2026-12-12T08:00:00Z'), null)).toBe(false);
  });

  it('keys a budget day by the local calendar day', () => {
    expect(localDayKey(at('2026-12-12T20:00:00Z'), 'Asia/Dhaka')).toBe('2026-12-13');
    expect(localDayKey(at('2026-12-12T20:00:00Z'), 'UTC')).toBe('2026-12-12');
  });

  it('rejects malformed rules and names what is wrong', () => {
    expect(parseTimeRule({ kind: 'daily', times: ['9am'], tz: 'UTC' })).toHaveProperty('issues');
    expect(parseTimeRule({ kind: 'daily', times: ['09:00'], tz: 'Mars/Base' })).toHaveProperty('issues');
    expect(parseTimeRule({ kind: 'once', date: '2026-02-30', time: '09:00', tz: 'UTC' })).toHaveProperty('issues');
    expect(parseTimeRule({ kind: 'weekly', days: [7], times: ['09:00'], tz: 'UTC' })).toHaveProperty('issues');
    expect(parseTimeRule({ kind: 'sometimes', tz: 'UTC' })).toHaveProperty('issues');
    expect(parseTimeRule(null)).toHaveProperty('issues');
    const ok = parseTimeRule({ kind: 'weekly', days: [3, 1, 1], times: ['15:00', '09:00'], tz: 'UTC' });
    expect(ok).toEqual({ rule: { kind: 'weekly', days: [1, 3], times: ['09:00', '15:00'], tz: 'UTC' } });
    expect(parseQuietHours(null)).toEqual({ quiet: null });
    expect(parseQuietHours({ from: '22:00', to: 'x', tz: 'UTC' })).toHaveProperty('issues');
  });

  it('describes a rule in plain words', () => {
    expect(describeRule({ kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['09:00'], tz: 'UTC' })).toBe('Every weekday at 09:00');
    expect(describeRule({ kind: 'monthly', day: 2, times: ['08:00'], tz: 'UTC' })).toBe('The 2nd of each month at 08:00');
  });
});
