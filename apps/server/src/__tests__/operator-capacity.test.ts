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
    await expect(manager.check()).resolves.toMatchObject({ ready: true, model: 'gemini-4-hydrogen' });
    expect(fallback).not.toHaveBeenCalled();
  });
});

const hydrogen = { id: 'models/gemini-4-h-v2', name: 'Gemini 4 Hydrogen' };
const carbon = { id: 'models/gemini-4-c-v2', name: 'Gemini 4 Carbon' };
const lists = (...names: string[]) => (remaining: number) => [{
  name: 'Gemini Models', models: names, buckets: [{ id: 'weekly', window: 'weekly', remaining, resetsAt: null }],
}];

function discovering(options: { models?: readonly { id: string; name: string }[]; usage?: Record<string, unknown>; model?: string; backgroundModel?: string }) {
  const settings = createSettingsStore({ env: {} });
  settings.updateSettings({ ai: { agyAcp: { model: options.model ?? hydrogen.id, backgroundModel: options.backgroundModel ?? '' } } });
  const seen: ModelRequest[] = [];
  const backend: ModelBackend = {
    id: 'pc_agy_acp' as BackendId, trainingFree: true, available: async () => true,
    async *run(request) {
      seen.push(request);
      const label = options.models?.find((m) => m.id === request.model)?.name;
      request.onSelected?.({ provider: 'Antigravity', model: request.model ?? '', ...(label ? { label } : {}) });
      yield { ev: 'text', delta: 'Reading' };
      yield { ev: 'end' };
    },
  };
  const agyUsage = vi.fn(async () => (options.usage ?? {}) as never);
  const manager = new OperatorCapacity({ get: settings.get, agyUsage, backends: () => [backend, backend], agyModels: () => options.models ?? [] });
  return { manager, seen, agyUsage, settings };
}

describe('model names and quota readings', () => {
  it('matches a display-name usage list through agy\'s own model list, and only when that is unambiguous', () => {
    const named = lists('Gemini 4 Hydrogen')(0.4);
    expect(quotaForModel(named, hydrogen.id)).toBeNull();
    expect(quotaForModel(named, hydrogen.id, [hydrogen, carbon])).toBe(0.4);
    expect(quotaForModel(named, 'Gemini 4 Hydrogen', [hydrogen, carbon])).toBe(0.4);
    // Two listed models sharing one display name cannot be told apart by it.
    const twin = { id: 'models/gemini-4-h-v3', name: 'Gemini 4 Hydrogen' };
    expect(quotaForModel(named, hydrogen.id, [hydrogen, twin])).toBeNull();
    expect(quotaForModel(named, 'Gemini 4 Hydrogen', [hydrogen, twin])).toBe(0.4);
    // Partial names are never guessed.
    expect(quotaForModel(named, 'gemini-4', [hydrogen, carbon])).toBeNull();
  });

  it('keeps work paused when usage is missing, and says what to do about it', async () => {
    const none = discovering({ models: [hydrogen], usage: { '.liberty-acp': null } });
    await expect(none.manager.analyze('Compare', 'Evidence', new AbortController().signal)).rejects.toMatchObject({
      code: 'capacity', why: 'unavailable', message: expect.stringContaining('Turn off Background reasoning'),
    });
    const unlisted = discovering({ models: [hydrogen], usage: { '.liberty-acp': lists('Gemini 4 Carbon')(0.9) } });
    await expect(unlisted.manager.check()).rejects.toMatchObject({ why: 'unlisted', message: expect.stringContaining('Gemini 4 Hydrogen') });
    expect([none.seen, unlisted.seen].flat()).toHaveLength(0);
  });

  it('resumes on a label-only usage list, and reports the model that answered', async () => {
    const { manager, seen } = discovering({ models: [hydrogen, carbon], usage: { '.liberty-acp': lists('Gemini 4 Hydrogen')(0.8) } });
    const sources: string[] = [];
    await expect(manager.analyze('Compare', 'Evidence', new AbortController().signal, (source) => sources.push(source))).resolves.toBe('Reading');
    expect(seen[0]).toMatchObject({ model: hydrogen.id, isolated: true, background: true });
    expect(sources).toEqual(['Antigravity · Gemini 4 Hydrogen']);
  });

  it('uses the owner\'s authorized background model and spends its quota, not the chat model\'s', async () => {
    const usage = { '.liberty-acp': [...lists('Gemini 4 Hydrogen')(0.05), ...lists('Gemini 4 Carbon')(0.9)] };
    const { manager, seen, settings } = discovering({ models: [hydrogen, carbon], usage, backgroundModel: 'Gemini 4 Carbon' });
    await expect(manager.analyze('Compare', 'Evidence', new AbortController().signal)).resolves.toBe('Reading');
    expect(seen[0]?.model).toBe(carbon.id);
    // Live chat still reads the chat model from settings; nothing about it moved.
    expect(settings.get().ai.agyAcp.model).toBe(hydrogen.id);
    // The chat model alone would be reserved for chat.
    settings.updateSettings({ ai: { agyAcp: { backgroundModel: '' } } });
    await expect(manager.check()).rejects.toMatchObject({ why: 'reserved' });
  });

  it('ignores a background model the profile does not offer', async () => {
    const usage = { '.liberty-acp': lists('Gemini 4 Hydrogen')(0.8) };
    const { manager, seen } = discovering({ models: [hydrogen, carbon], usage, backgroundModel: 'Some Other Model' });
    await expect(manager.check()).resolves.toMatchObject({ model: hydrogen.id, note: expect.stringContaining('not offered') });
    await manager.analyze('Compare', 'Evidence', new AbortController().signal);
    expect(seen[0]?.model).toBe(hydrogen.id);
  });

  it('stores the background model and shows readiness without starting agy', () => {
    const settings = createSettingsStore({ env: {} });
    settings.updateSettings({ ai: { agyAcp: { backgroundModel: ' gemini-4-carbon ' } } });
    expect(settings.publicView().ai.agyAcp.backgroundModel).toBe('gemini-4-carbon');
    expect(settings.publicView().environment.agyBackground).toMatchObject({ model: 'gemini-4-carbon', label: 'Gemini 4 Carbon' });
    settings.updateSettings({ ai: { agyAcp: { backgroundModel: '' } } });
    expect(settings.publicView().ai.agyAcp.backgroundModel).toBe('');
  });
});

it('keeps the active ACP session after optional provider removal without paid retry', async () => {
  const { settings, manager, fallback, agyUsage } = harness(async function* () {
    yield {ev:'text',delta:'ACP only'};
    yield {ev:'end'};
  });
  for (const name of ['anthropic','gemini','openaiCompatible']) {
    settings.updateSettings({ai:{[name]:{apiKey:'fixture-only'}}});
    settings.updateSettings({ai:{[name]:{apiKey:''}}});
    agyUsage.mockResolvedValueOnce({'.liberty-acp':group(0)});
    await expect(manager.check()).rejects.toBeInstanceOf(CapacityPause);
    await expect(manager.analyze('Synthetic','',AbortSignal.timeout(5000))).resolves.toBe('ACP only');
  }
  await expect(manager.analyze('Synthetic','',AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'});
  expect(fallback).not.toHaveBeenCalled();
});

it('discards analysis made stale by a changed active profile', async () => {
  const {manager,settings,fallback} = harness(async function* () {
    settings.updateSettings({ai:{agyAcp:{model:'different'}}});
    yield {ev:'text',delta:'stale'};
    yield {ev:'end'};
  });
  await expect(manager.analyze('Synthetic','',AbortSignal.timeout(5000))).rejects.toBeInstanceOf(CapacityPause);
  expect(fallback).not.toHaveBeenCalled();
});
