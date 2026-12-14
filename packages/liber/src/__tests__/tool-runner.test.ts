import { describe, expect, it } from 'vitest';
import type { BatchCall } from '../tool-runner';
import { executeToolBatch, isParallelSafeCall } from '../tool-runner';

describe('tool-runner parallel fan-out', () => {
  it('identifies parallel-safe reads vs sequential writes', () => {
    expect(isParallelSafeCall('web', { op: 'search', queries: ['x'] })).toBe(true);
    expect(isParallelSafeCall('ls', { path: '/spaces' })).toBe(true);
    expect(isParallelSafeCall('artifact', { op: 'read', id: 'a1' })).toBe(true);
    expect(isParallelSafeCall('artifact', { op: 'list' })).toBe(true);
    expect(isParallelSafeCall('artifact', { op: 'write' })).toBe(false);
    expect(isParallelSafeCall('record', { stance: 'clear', ops: [] })).toBe(false);
    expect(isParallelSafeCall('exec', { runtime: 'node', code: '1' })).toBe(false);
  });

  it('executes contiguous read tools concurrently (cap 4) while serializing writes and preserving order', async () => {
    let active = 0;
    let peak = 0;
    const order: string[] = [];

    const calls: BatchCall<undefined>[] = [
      { id: 'r1', name: 'web', args: { op: 'search', queries: ['1'] }, meta: undefined },
      { id: 'r2', name: 'web', args: { op: 'search', queries: ['2'] }, meta: undefined },
      { id: 'r3', name: 'ls', args: { path: '/spaces' }, meta: undefined },
      { id: 'r4', name: 'sql', args: { query: 'SELECT 1' }, meta: undefined },
      { id: 'r5', name: 'cat', args: { path: '/spaces' }, meta: undefined },
      { id: 'w1', name: 'record', args: { stance: 'clear', ops: [] }, meta: undefined },
      { id: 'r6', name: 'artifact', args: { op: 'read', id: 'id1' }, meta: undefined },
    ];

    const out = await executeToolBatch(calls, async (call) => {
      active += 1;
      peak = Math.max(peak, active);
      order.push(`start:${call.id}`);
      await new Promise((r) => setTimeout(r, call.id === 'r1' ? 25 : 10));
      order.push(`end:${call.id}`);
      active -= 1;
      return `ok:${call.id}`;
    });

    expect(peak).toBe(4);
    // Write w1 must start only after all r1..r5 reads finish.
    const w1Start = order.indexOf('start:w1');
    for (const rId of ['r1', 'r2', 'r3', 'r4', 'r5']) {
      expect(order.indexOf(`end:${rId}`)).toBeLessThan(w1Start);
    }
    expect(order.indexOf('start:r6')).toBeGreaterThan(order.indexOf('end:w1'));
    expect(out.map((r) => r.output)).toEqual(['ok:r1', 'ok:r2', 'ok:r3', 'ok:r4', 'ok:r5', 'ok:w1', 'ok:r6']);
  });
});
