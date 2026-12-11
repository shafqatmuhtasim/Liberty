import { describe, expect, it, vi } from 'vitest';
import type { BackendId } from '@liberty/domain';
import type { ModelBackend, ModelRequest } from '@liberty/liber';
import { createSettingsStore } from '../settings';
import { CapacityPause, OperatorCapacity, quotaForModel } from '../operator/capacity';

const group = (weekly: number) => [{
  name: 'Gemini Models',
  models: ['Gemini 4 Hydrogen', 'Gemini 4 Carbon'],
  buckets: [
    { id: 'weekly', window: 'weekly', remaining: weekly, resetsAt: null },
    { id: 'session', window: '5h', remaining: 0.9, resetsAt: null },
  ],
}];

function harness(run: ModelBackend['run']) {
  const settings = createSettingsStore({ env: {} });
  settings.updateSettings({ ai: { agyAcp: { model: 'gemini-4-hydrogen' } } });
  const primary: ModelBackend = { id: 'pc_agy_acp' as BackendId, trainingFree: true, available: async () => true, run };
  const fallback = vi.fn();
  const agyUsage = vi.fn(async () => ({ '.liberty-acp': group(0.6) }));
  const manager = new OperatorCapacity({ get: settings.get, agyUsage, backends: () => [primary, { ...primary, run: fallback }] });
  return { settings, agyUsage, manager, fallback };
}

describe('background reasoning', () => {
  it('uses the tightest matching model limit and refuses unrelated groups', () => {
    expect(quotaForModel(group(0.15), 'gemini-4-hydrogen')).toBe(0.15);
    expect(quotaForModel(group(0.5), 'gemini-4')).toBeNull();
    expect(quotaForModel(null, 'gemini-4-hydrogen')).toBeNull();
  });

  it('defers for quota, then resumes in an isolated session with no account context', async () => {
    const seen: ModelRequest[] = [];
    const { agyUsage, manager, settings } = harness(async function* (request, tools) {
      seen.push(request);
      await expect(tools.call('ls', { path: '/spaces' }, 'read')).rejects.toThrow('cannot use tools');
      yield { ev: 'text', delta: 'One result' };
      yield { ev: 'end' };
    });
    agyUsage.mockResolvedValueOnce({ '.liberty-acp': group(0.25) }).mockRejectedValueOnce(new Error('offline'));
    const run = () => manager.analyze('Compare sites', 'A public observation', new AbortController().signal);
    await expect(run()).rejects.toThrow('reserved');
    await expect(run()).rejects.toThrow('quota reading');
    expect(seen).toHaveLength(0);
    await expect(run()).resolves.toBe('One result');
    expect(seen[0]).toMatchObject({ isolated: true, background: true, gear: 'fast' });
    expect(seen[0]?.prefix.history).toHaveLength(1);
    settings.updateSettings({ ai: { agyAcp: { background: false } } });
    await expect(run()).rejects.toThrow('off');
    expect(seen).toHaveLength(1);
  });

  it('interrupts an active step for chat and never publishes a partial result', async () => {
    let started!: () => void;
    const begin = new Promise<void>((resolve) => { started = resolve; });
    const { manager, fallback } = harness(async function* (_request, _tools, signal) {
      yield { ev: 'text', delta: 'partial' };
      started();
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
      yield { ev: 'end' };
    });
    const run = manager.analyze('Analyze', 'input', new AbortController().signal);
    await begin;
    manager.foreground(true);
    await expect(run).rejects.toBeInstanceOf(CapacityPause);
    await expect(manager.check()).rejects.toThrow('live chat');
    manager.foreground(false);
    await expect(manager.check()).resolves.toBeUndefined();
    expect(fallback).not.toHaveBeenCalled();
  });
});
