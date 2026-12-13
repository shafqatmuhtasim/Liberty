import { describe, expect, it, vi } from 'vitest';
import { createIntegrations } from '../integrations';
import type { JobStepInput } from '../jobs';
import { CapacityPause } from '../operator/capacity';
import { operatorSteps } from '../operator/steps';

const input: JobStepInput = {
  id: 'fixture', text: 'Read https://example.org/report', stream: { stream: 'companion' }, spaceId: null,
  checkpoint: null, checkpointRevision: null, revision: 1, signal: new AbortController().signal,
};

function harness() {
  const integrations = createIntegrations({ getConnectorSecret: () => '' });
  const analyze = vi.fn(async (_instruction: string, _material: string, _signal: AbortSignal, _onSource?: (source: string) => void) => 'A reading of the evidence.');
  const enabled = vi.fn(() => true);
  const fetchPage = vi.fn(async (url: string) => ({
    requestedUrl: url, finalUrl: url, status: 200, contentType: 'text/html', body: '<title>Report</title><p>Quarterly visitor numbers doubled.</p>',
    truncated: false, redirects: [], observedAt: '2026-12-12T00:00:00Z',
  }));
  const steps = operatorSteps({ integrations, capacity: { analyze, enabled }, research: { fetcher: { fetchPage } } });
  return { steps, analyze, enabled, fetchPage };
}

describe('operator step registry', () => {
  it('keeps general research steerable when no general search source is available', async () => {
    const { steps, fetchPage } = harness();
    const text = 'Find a better acquisition strategy';
    expect(await steps.research({ ...input, text })).toMatchObject({ state: 'waiting_capacity', progress: expect.stringContaining('Steer') });
    const steered = await steps.research({ ...input, revision: 2, text: text + '\nSteering (revision 2): https://example.org/report' });
    expect(steered.state).toBe('progress');
    expect(fetchPage).toHaveBeenCalledOnce();
  });
  it('pauses synthesis for live chat and resumes from the read without re-fetching', async () => {
    const { steps, analyze, fetchPage } = harness();
    analyze.mockRejectedValueOnce(new CapacityPause('Live chat'));
    const read = await steps.research(input);
    if (read.state !== 'progress') throw new Error('Expected a saved page');
    const next = { ...input, checkpoint: read.checkpoint, checkpointRevision: 1 };
    expect(await steps.research(next)).toMatchObject({ state: 'waiting_capacity' });
    const summary = await steps.research(next);
    if (summary.state !== 'progress') throw new Error('Expected a saved analysis');
    expect(await steps.research({ ...next, checkpoint: summary.checkpoint })).toMatchObject({
      state: 'done', body: expect.stringContaining('A reading of the evidence.'),
    });
    expect(analyze.mock.calls[0]?.[1]).toContain('Quarterly visitor numbers doubled');
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('carries the provider and model that read the evidence to the finished job', async () => {
    const { steps, analyze } = harness();
    analyze.mockImplementationOnce(async (_instruction, _material, _signal, onSource) => {
      onSource?.('Antigravity · Gemini 4 Carbon');
      return 'A reading of the evidence.';
    });
    const read = await steps.research(input);
    if (read.state !== 'progress') throw new Error('Expected a saved page');
    const summary = await steps.research({ ...input, checkpoint: read.checkpoint });
    if (summary.state !== 'progress') throw new Error('Expected a saved analysis');
    expect(summary.progress).toContain('Antigravity · Gemini 4 Carbon');
    expect(await steps.research({ ...input, checkpoint: summary.checkpoint })).toMatchObject({
      state: 'done', progress: 'Finished. Model reading by Antigravity · Gemini 4 Carbon.',
    });
  });

  it('shows the owner why the model is waiting, with what to do, and keeps the saved page', async () => {
    const { steps, analyze } = harness();
    analyze.mockRejectedValueOnce(new CapacityPause('No quota reading is available. Turn off Background reasoning in Settings.', 'unavailable'));
    const read = await steps.research(input);
    if (read.state !== 'progress') throw new Error('Expected a saved page');
    expect(await steps.research({ ...input, checkpoint: read.checkpoint })).toEqual({
      state: 'waiting_capacity', progress: 'No quota reading is available. Turn off Background reasoning in Settings. Progress is saved.',
    });
  });

  it('keeps supplied page research available with background reasoning off', async () => {
    const { steps, analyze, enabled } = harness();
    enabled.mockReturnValue(false);
    const read = await steps.research(input);
    if (read.state !== 'progress') throw new Error('Expected a saved page');
    expect(await steps.research({ ...input, checkpoint: read.checkpoint })).toMatchObject({ state: 'done' });
    expect(analyze).not.toHaveBeenCalled();
  });

  it('never reports success for a missing dashboard connection', async () => {
    const { steps, analyze } = harness();
    await expect(steps.pipeline(input)).rejects.toMatchObject({ code: 'not_configured' });
    expect(analyze).not.toHaveBeenCalled();
  });

  it('keeps the format with the output, defers on low quota and honors cancellation', async () => {
    const { steps, analyze } = harness();
    const ask = { ...input, text: 'Build a pricing calculator' };
    analyze.mockRejectedValueOnce(new CapacityPause('Reserved')).mockResolvedValueOnce('<html>Quote</html>');
    expect(await steps.artifact(ask)).toEqual({ state: 'waiting_capacity', progress: 'Reserved' });
    expect(await steps.artifact(ask)).toMatchObject({ state: 'done', format: 'prototype', body: '<html>Quote</html>' });
    await expect(steps.artifact({ ...ask, signal: AbortSignal.abort(new Error('Stop')) })).rejects.toThrow('Stop');
    expect(analyze).toHaveBeenCalledTimes(2);
  });

  it('names the provider and model that drafted a file', async () => {
    const { steps, analyze } = harness();
    analyze.mockImplementationOnce(async (_instruction, _material, _signal, onSource) => {
      onSource?.('Antigravity · Gemini 4 Hydrogen');
      return '<html>Quote</html>';
    });
    expect(await steps.artifact({ ...input, text: 'Build a pricing calculator' })).toMatchObject({
      state: 'done', format: 'prototype', progress: 'Finished. Drafted by Antigravity · Gemini 4 Hydrogen.',
    });
  });
});

import { createSettingsStore } from '../settings';
import { configuredSearch, testSearch } from '../research/config';
it('resolves local and general search priority from live masked settings', async () => {
  const store = createSettingsStore({ env: { LIBERTY_TAVILY_API_KEY: 'first-key' } });
  const sources = (local: boolean) => configuredSearch(store.get().search, local).map(source => source.id);
  expect(sources(false)).toEqual(['tavily','openstreetmap']);
  const view = store.updateSettings({ search: { searxngUrl: 'https://search.test', serperApiKey: 'long-secret', braveApiKey: 'key' } });
  expect(JSON.stringify(view.search)).not.toContain('long-secret');
  store.updateSettings({ search: { ...view.search, braveApiKey: '' } });
  expect(store.get().search).toMatchObject({ serperApiKey: 'long-secret', braveApiKey: 'key' });
  expect(sources(true)).toEqual(['serper','searxng','tavily','brave','openstreetmap']);
  expect(sources(false)).toEqual(['searxng','tavily','serper','brave','openstreetmap']);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('long-secret'); }));
  try {
    expect(await testSearch(store.get().search, 'serper', input.signal)).toMatchObject({ ok: false, message: 'capacity' });
  } finally { vi.unstubAllGlobals(); }
});
