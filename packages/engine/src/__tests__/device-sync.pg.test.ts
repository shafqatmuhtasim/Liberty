import { describe, expect, it } from 'vitest';
import type { ActivityCategory, DayAggregate, DeviceId, Instant, IsoDate, StateVersion } from '@liberty/domain';
import { create } from '@liberty/domain';
import { mintDeviceAuth } from '../index';
import { cmd, committed, useEngine } from './harness';

const h = useEngine();
const today = new Date().toISOString().slice(0, 10) as IsoDate;
const seconds = (social: number, coding = 0): Record<ActivityCategory, number> => ({ coding, work: 0, social, gaming: 0, adult: 0, idle: 0, other: 0 });
const day = (device: string, social: number, coding = 0): DayAggregate => ({ device: device as DeviceId, day: today, seconds: seconds(social, coding) });

describe('DevicePort.aggregate', () => {
  it('replaces (device, day) on upsert, never double-counting a resend', async () => {
    const pc = h.engine.device(mintDeviceAuth('pc' as DeviceId));
    await pc.aggregate(day('pc', 600, 1200));
    await pc.aggregate(day('pc', 1800, 3600));
    expect(await h.q('SELECT 1 FROM day_aggregates WHERE device = $1', ['pc'])).toHaveLength(1);
    expect((await h.user.metric('distraction_minutes', 3)).points.at(-1)).toEqual({ day: today, value: 30 });
    expect((await h.user.metric('coding_minutes', 3)).points.at(-1)).toEqual({ day: today, value: 60 });

    const phone = h.engine.device(mintDeviceAuth('phone' as DeviceId));
    await phone.aggregate(day('phone', 600));
    const series = await h.user.metric('distraction_minutes', 3);
    expect(series.points.at(-1)).toEqual({ day: today, value: 40 });
    expect(series.missingDays).toBe(2);
  });

  it('refuses another device’s day', async () => {
    const pc = h.engine.device(mintDeviceAuth('pc' as DeviceId));
    await expect(pc.aggregate(day('phone', 1))).rejects.toThrow(/its own/);
  });
});

describe('DevicePort.report', () => {
  it('delivers a gated signal once across devices', async () => {
    const signal = { signal: 'urgent_card', card: crypto.randomUUID() } as const;
    const context = { activity: 'light', lastNudge: null, ignoredStreak: 0 } as const;
    const first = await h.engine.device(mintDeviceAuth('pc' as DeviceId)).report(signal as never, context);
    expect(first).toMatchObject({ cause: signal });
    expect(await h.engine.device(mintDeviceAuth('phone' as DeviceId)).report(signal as never, context)).toBeNull();
    expect(await h.engine.liber(first!).prefix()).toMatchObject({ session: first!.session });
    expect(await h.engine.device(mintDeviceAuth('pc' as DeviceId)).report({ signal: 'drift', category: 'social', minutes: 3 }, context)).toBeNull();
  });

  it('keeps one lockdown replica row', async () => {
    const pc = h.engine.device(mintDeviceAuth('pc' as DeviceId));
    const locked = { lock: { state: 'locked', preset: 'focus', startedAt: '2026-12-08T09:00:00Z', until: '2026-12-08T11:00:00Z', why: 'ship' }, gauntlet: null, integrity: 'ok', enforcers: [] } as never;
    await pc.replicateLockdown({ lock: { state: 'open' }, gauntlet: null, integrity: 'ok', enforcers: [] });
    await pc.replicateLockdown(locked);
    expect(await h.q('SELECT status FROM lockdown_replica')).toEqual([{ status: locked }]);
  });
});

describe('UserPort.changes', () => {
  it('collapses the feed to current rows and resets a cursor from the future', async () => {
    const [{ version }] = (await h.q<{ version: number }>('SELECT version::int FROM state_clock')) as [{ version: number }];
    const t = create('task', null, { title: 'Sync me', state: 'todo', size: 'normal', due: null, parent: null });
    const r = committed(await h.user.submit({ commandId: cmd(), ops: [t] }));
    committed(await h.user.undo(r.commandId, cmd()));
    const d = await h.user.changes(version as StateVersion);
    expect(d.to).toBe(version + 2);
    expect(d.upserts.filter((u) => u.e === 'item')).toEqual([{ e: 'item', v: expect.objectContaining({ id: t.id, lifecycle: 'archived', version: 2 }) }]);
    expect(d.upserts.filter((u) => u.e === 'receipt')).toHaveLength(2);
    expect(await h.user.changes(d.to)).toEqual({ to: d.to, upserts: [], purged: [], reset: false });

    const reset = await h.user.changes(1_000_000 as StateVersion);
    expect(reset.reset).toBe(true);
    expect(reset.upserts).toEqual(expect.arrayContaining([{ e: 'item', v: expect.objectContaining({ id: t.id }) }]));
  });

  it('queues remote tightening for the PC, clamped to 24h', async () => {
    const until = new Date(Date.now() + 72 * 3_600_000).toISOString() as Instant;
    expect(await h.user.relayTighten([{ edit: 'lock.extend', until }])).toBe('queued_for_pc');
    const [row] = await h.q<{ edits: { until: string }[] }>('SELECT edits FROM lockdown_relay');
    expect(Date.parse(row!.edits[0]!.until) - Date.now()).toBeLessThanOrEqual(24 * 3_600_000 + 1_000);
  });
});
