import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, inject } from 'vitest';
import type { BackendId, DeviceId, SpaceId, TurnEvent } from '@liberty/domain';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, createJobOutputStore, migrate, mintDeviceAuth, sourcesFromMarkdown } from '@liberty/engine';
import { createLiber, latestUserText, type ModelBackend, type ModelEvent } from '@liberty/liber';
import { createServerApp } from '../app';
import { verifyArtifactServer } from '../artifacts/verify';
import { createJobNotifier, createJobRunner, JobHub, type JobRunner } from '../jobs';
import { OperatorCapacity } from '../operator/capacity';
import { operatorSteps } from '../operator/steps';
import { ensureDatabase } from '../pg-local';
import { createPushStore, type PushNotice, type PushStore } from '../push';
import { FetchError, runDeepResearch, type FetchedPage, type PageFetcher } from '../research';
import type { SearchProvider } from '../research/search';
import { createServerRuntimeHost } from '../runtime/host';
import { createSettingsStore } from '../settings';
import { createWorkspace, createWorkspacePool, loadWorkspaceConfig, type WorkspacePool } from '../workspace';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const NOW = new Date('2026-12-14T19:00:00Z');
const HEADERS = { 'content-type': 'application/json', 'x-liberty-device': 'stage5-device' };

async function* parseSseTurnStream(body: ReadableStream<Uint8Array>): AsyncIterable<TurnEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split(/\r?\n\r?\n/);
      buf = blocks.pop() ?? '';
      for (const block of blocks) {
        const lines = block.split(/\r?\n/).filter((l) => l.startsWith('data:'));
        if (lines.length > 0) {
          yield JSON.parse(lines.map((l) => l.slice(5).trimStart()).join('\n')) as TurnEvent;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

const PAGES: Record<string, { readonly title: string; readonly html: string }> = {
  'https://comp-a.test/pricing': {
    title: 'CompA Pricing',
    html: '<html><head><title>CompA Pricing</title></head><body><h1>CompA</h1><p>CompA Starter is 29 GBP/mo, Pro is 79 GBP/mo.</p></body></html>',
  },
  'https://comp-b.test/pricing': {
    title: 'CompB Pricing',
    html: '<html><head><title>CompB Pricing</title></head><body><h1>CompB</h1><p>CompB Basic is 39 GBP/mo with API access.</p></body></html>',
  },
  'https://comp-c.test/pricing': {
    title: 'CompC Pricing',
    html: '<html><head><title>CompC Pricing</title></head><body><h1>CompC</h1><p>CompC Team tier costs 99 GBP/mo.</p></body></html>',
  },
  'https://comp-d.test/pricing': {
    title: 'CompD Pricing',
    html: '<html><head><title>CompD Pricing</title></head><body><h1>CompD</h1><p>CompD Core costs 19 GBP/mo.</p></body></html>',
  },
  'https://comp-e.test/pricing': {
    title: 'CompE Pricing',
    html: '<html><head><title>CompE Pricing</title></head><body><h1>CompE</h1><p>CompE Enterprise starts at 149 GBP/mo with SOC2.</p></body></html>',
  },
  'https://acmeco.test/': {
    title: 'AcmeCo Overview',
    html: '<html><head><title>AcmeCo Overview</title></head><body><h1>AcmeCo Platform</h1><p>Modern workflow automation for small teams.</p><a href="https://acmeco.test/pricing">Pricing Plans</a></body></html>',
  },
  'https://acmeco.test/pricing': {
    title: 'AcmeCo Pricing & SLA',
    html: '<html><head><title>AcmeCo Pricing & SLA</title></head><body><h1>AcmeCo Tiers</h1><p>Pricing starts at 45 GBP/mo with 99.9% SLA limits up to 50k ops.</p></body></html>',
  },
  'https://betacorp.test/': {
    title: 'BetaCorp Platform',
    html: '<html><head><title>BetaCorp Platform</title></head><body><h1>BetaCorp</h1><p>Fast cloud workspace for distributed engineers.</p><a href="https://betacorp.test/pricing">View Pricing</a></body></html>',
  },
  'https://betacorp.test/pricing': {
    title: 'BetaCorp Pricing Tiers',
    html: '<html><head><title>BetaCorp Pricing Tiers</title></head><body><h1>BetaCorp Pricing</h1><p>Pro costs 65 GBP/mo with 99.95% SLA limit and SSO.</p></body></html>',
  },
  'https://guide-hop.test/': {
    title: 'Guide Home',
    html: '<html><head><title>Guide Home</title></head><body><h1>Product Overview</h1><p>Summary of modern developer tools.</p><a href="https://guide-hop.test/pricing">Detailed Pricing</a></body></html>',
  },
  'https://guide-hop.test/pricing': {
    title: 'Guide Detailed Pricing',
    html: '<html><head><title>Guide Detailed Pricing</title></head><body><h1>Detailed Pricing</h1><p>Tiered breakdown starts at 25 GBP per seat.</p></body></html>',
  },
};

describe('Liber v2 Stage 5: Durable Runs, Parallel Delegate Subagents, & Multi-Hop Research', () => {
  let engine: LibertyEngine;
  let workspacePool: WorkspacePool;
  let app: ReturnType<typeof createServerApp>;
  let push: PushStore;
  let jobRunner: JobRunner;
  let jobNotifier: ReturnType<typeof createJobNotifier>;
  const capturedPushes: PushNotice[] = [];

  let slowGate = deferred();
  let steerGate = deferred();
  let stopGate = deferred();
  let fetchedUrls: string[] = [];
  let onWebFetchHook: (() => Promise<void>) | null = null;
  let childRefusalsObserved: string[] = [];
  let stopSignalObserved = false;

  const pageFetcher: PageFetcher = {
    async fetchPage(url, signal): Promise<FetchedPage> {
      signal.throwIfAborted();
      fetchedUrls.push(url);
      if (onWebFetchHook) await onWebFetchHook();
      signal.throwIfAborted();
      const entry = PAGES[url];
      if (!entry) throw new FetchError('http_status', `HTTP 404 for ${url}`);
      return {
        requestedUrl: url,
        finalUrl: url,
        status: 200,
        contentType: 'text/html',
        body: entry.html,
        truncated: false,
        redirects: [],
        observedAt: NOW.toISOString(),
      };
    },
  };

  const mockSearchProvider: SearchProvider = {
    id: 'mock-web',
    label: 'Mock Web Search',
    supports: () => null,
    async discover(query) {
      const q = query.query.toLowerCase();
      const hits: Array<{ name: string; website: string; address: null; brand: null; sourceUrl: string }> = [];
      const words = new Set(q.split(/[^a-z0-9-]+/).filter(Boolean));
      for (const comp of ['a', 'b', 'c', 'd', 'e']) {
        if (words.has(`comp-${comp}`) || words.has(`comp${comp}`)) {
          const url = `https://comp-${comp}.test/pricing`;
          hits.push({ name: `Comp${comp.toUpperCase()} Pricing`, website: url, address: null, brand: null, sourceUrl: url });
        }
      }
      if (q.includes('acmeco')) {
        hits.push({ name: 'AcmeCo Overview', website: 'https://acmeco.test/', address: null, brand: null, sourceUrl: 'https://acmeco.test/' });
      }
      if (q.includes('betacorp')) {
        hits.push({ name: 'BetaCorp Platform', website: 'https://betacorp.test/', address: null, brand: null, sourceUrl: 'https://betacorp.test/' });
      }
      if (q.includes('guide-hop') || q.includes('developer tools')) {
        hits.push({ name: 'Guide Home', website: 'https://guide-hop.test/', address: null, brand: null, sourceUrl: 'https://guide-hop.test/' });
      }
      return {
        providerId: 'mock-web',
        providerLabel: 'Mock Web Search',
        sourceLabel: 'Mock Search',
        attribution: 'Test Search',
        observedAt: NOW.toISOString(),
        dataAsOf: null,
        resolvedPlace: null,
        hits,
        truncated: false,
      };
    },
  };

  beforeAll(async () => {
    const shared = new URL(inject('databaseUrl'));
    const url = await ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_v2_stage5_test');
    await migrate({ url });
    engine = createEngine({ url, jobOutputs: createJobOutputStore() }, []);

    const settings = createSettingsStore();
    push = createPushStore({
      sender: async (_sub, payload) => {
        capturedPushes.push(JSON.parse(payload) as PushNotice);
      },
    });
    push.subscribe({ endpoint: 'https://push.test/device-1', keys: { p256dh: 'k1', auth: 'a1' } }, 'test-phone');

    const capacity = new OperatorCapacity(settings);
    const workspaceConfig = loadWorkspaceConfig({});
    const workspace = createWorkspace(workspaceConfig);
    await workspace.refresh();
    workspacePool = createWorkspacePool({ config: workspaceConfig, workspaceService: workspace });

    const scriptedBackend: ModelBackend = {
      id: 'pc_agy_acp' as BackendId,
      trainingFree: true,
      available: async () => true,
      async *run(request, tools, signal): AsyncGenerator<ModelEvent> {
        const prompt = latestUserText(request.prefix);

        // Read-only child subagent worker script
        if (request.system.includes('strictly read-only research and analysis worker')) {
          const idMatch = /Comp([A-E])/i.exec(prompt);
          const letter = (idMatch?.[1] ?? 'a').toLowerCase();
          if (letter === 'a') {
            childRefusalsObserved.push(await tools.call('record', { stance: 'clear', ops: [] }, 'c-rec'));
            childRefusalsObserved.push(await tools.call('draft', { kind: 'external_action', provider: 'gmail', operation: 'send_message', payload: {} }, 'c-draft'));
            childRefusalsObserved.push(await tools.call('exec', { runtime: 'node', code: 'console.log(1)' }, 'c-exec'));
            childRefusalsObserved.push(await tools.call('artifact', { op: 'write', kind: 'document', title: 'Illegal', body: 'hi' }, 'c-art'));
            childRefusalsObserved.push(await tools.call('delegate', { tasks: [{ label: 'Nested', goal: 'Loop' }] }, 'c-del'));
          }
          const fetched = await tools.call('web', { op: 'fetch', urls: [`https://comp-${letter}.test/pricing`] }, `c-web-${letter}`);
          yield { ev: 'text', delta: `Verified Comp${letter.toUpperCase()} pricing from official page [1]: ${fetched.slice(0, 120)}` };
          yield { ev: 'end' };
          return;
        }

        if (prompt.startsWith('[stage5:quick]')) {
          yield { ev: 'text', delta: 'Quick reply delivered live.' };
          yield { ev: 'end' };
          return;
        }

        if (prompt.startsWith('[stage5:slow-detach]')) {
          yield { ev: 'thought', delta: 'Working on slow analysis' };
          await slowGate.promise;
          yield { ev: 'text', delta: 'Detached turn finished completely.' };
          yield { ev: 'end' };
          return;
        }

        if (prompt.startsWith('[stage5:steered]')) {
          onWebFetchHook = async () => {
            await steerGate.promise;
          };
          const out = await tools.call('web', { op: 'fetch', urls: ['https://comp-a.test/pricing'] }, 's1');
          onWebFetchHook = null;
          expect(out).toContain('[owner steering received mid-turn');
          expect(out).toContain('Focus strictly on UK GBP pricing');
          yield { ev: 'text', delta: 'Adapted mid-turn to UK GBP pricing.' };
          yield { ev: 'end' };
          return;
        }

        if (prompt.startsWith('[stage5:stoppable]')) {
          signal.addEventListener('abort', () => {
            stopSignalObserved = true;
            stopGate.resolve();
          }, { once: true });
          yield { ev: 'thought', delta: 'Running stoppable task' };
          await stopGate.promise;
          yield { ev: 'text', delta: 'Should not finish cleanly' };
          yield { ev: 'end' };
          return;
        }

        if (prompt.startsWith('[stage5:fanout-5]')) {
          const delegated = await tools.call(
            'delegate',
            {
              tasks: ['A', 'B', 'C', 'D', 'E'].map((ch) => ({
                label: `Comp${ch}`,
                goal: `Analyze Comp${ch} pricing from official page`,
              })),
            },
            'parent-del',
          );
          expect(delegated).toContain('Delegated 5 worker(s): 5 succeeded, 0 failed');
          expect(delegated).toContain('5 verified source(s)');

          const reportBody = [
            '# Five-Competitor Pricing Comparison',
            '',
            '- CompA Starter 29 GBP/mo, Pro 79 GBP/mo [1]',
            '- CompB Basic 39 GBP/mo [2]',
            '- CompC Team 99 GBP/mo [3]',
            '- CompD Core 19 GBP/mo [4]',
            '- CompE Enterprise 149 GBP/mo [5]',
            '',
            '## Sources',
            '- [1] [CompA Pricing](https://comp-a.test/pricing)',
            '- [2] [CompB Pricing](https://comp-b.test/pricing)',
            '- [3] [CompC Pricing](https://comp-c.test/pricing)',
            '- [4] [CompD Pricing](https://comp-d.test/pricing)',
            '- [5] [CompE Pricing](https://comp-e.test/pricing)',
          ].join('\n');

          const sources = ['a', 'b', 'c', 'd', 'e'].map((ch) => ({
            url: `https://comp-${ch}.test/pricing`,
            title: `Comp${ch.toUpperCase()} Pricing`,
            status: 'read' as const,
            observedAt: NOW.toISOString(),
          }));

          const artRes = await tools.call(
            'artifact',
            { op: 'write', kind: 'document', title: '5-Competitor Report', body: reportBody, sources },
            'parent-art',
          );
          expect(artRes).toContain('created document');
          yield { ev: 'text', delta: '5-competitor verified report created.' };
          yield { ev: 'end' };
          return;
        }

        yield { ev: 'text', delta: 'Default answer.' };
        yield { ev: 'end' };
      },
    };

    const backends = [scriptedBackend] as const;
    const liber = createLiber({
      open: (t) => engine.liber(t),
      backends,
      createRuntimeHost: createServerRuntimeHost({
        workspacePool,
        backends: () => backends,
        searchSettings: () => settings.get().search,
        searchProviders: () => [mockSearchProvider],
        pageFetcher,
        jobsRuntime: engine.jobs.runtime?.(),
      }),
    });

    const jobHub = new JobHub();
    const jobSteps = operatorSteps({
      integrations: {
        lookup: async () => 'unknown',
        read: async () => ({ status: 'unavailable' as const, reason: 'unused' }),
      } as unknown as Parameters<typeof operatorSteps>[0]['integrations'],
      capacity: {
        enabled: () => false,
        analyze: async (goal) => `Synthesis for ${goal}`,
      },
      workspace,
      artifacts: engine.artifacts(mintDeviceAuth('operator-worker' as DeviceId)),
      research: { fetcher: pageFetcher, providers: [mockSearchProvider], now: () => NOW },
      search: () => settings.get().search,
    });
    jobNotifier = createJobNotifier({ worker: engine.jobs.worker(), push, enabled: () => true });
    jobRunner = createJobRunner({
      worker: engine.jobs.worker(),
      steps: { research: jobSteps.research },
      workerId: 'stage5-test-runner',
      maxFailures: 1,
      capacityRetryMs: 60_000,
      onChange: () => jobHub.poke(),
      onCompleted: async () => {
        await jobNotifier.drain();
      },
    });

    app = createServerApp({
      engine,
      liber,
      settings,
      capacity,
      push,
      runsPushEnabled: () => true,
      artifacts: engine.artifacts,
      jobs: { service: engine.jobs, kinds: () => ['research'], admit: () => true, runner: jobRunner, hub: jobHub },
      pollMs: 25,
      keepaliveMs: 100,
    });
  });

  afterAll(async () => {
    await workspacePool?.dispose?.().catch(() => undefined);
    await engine?.close();
  });

  beforeEach(() => {
    capturedPushes.length = 0;
    fetchedUrls = [];
    childRefusalsObserved = [];
    onWebFetchHook = null;
    stopSignalObserved = false;
    slowGate = deferred();
    steerGate = deferred();
    stopGate = deferred();
  });

  it('survives client disconnect mid-turn, replays on reconnect, and sends Web Push only when detached', async () => {
    // 1) Normal connected turn does NOT trigger Web Push.
    const quickRes = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        stream: { stream: 'companion' },
        input: { text: '[stage5:quick]', via: 'typed', clientMessageId: randomUUID() },
      }),
    });
    expect(quickRes.status).toBe(200);
    const quickEvents: TurnEvent[] = [];
    for await (const ev of parseSseTurnStream(quickRes.body!)) quickEvents.push(ev);
    expect(quickEvents.some((e) => e.ev === 'run' && e.mode === 'live_turn')).toBe(true);
    expect(quickEvents.some((e) => e.ev === 'done')).toBe(true);
    expect(capturedPushes).toHaveLength(0);

    // 2) Detached turn survives reader abort, persists result, replays all buffered events, and pushes once.
    const detachRes = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        stream: { stream: 'companion' },
        input: { text: '[stage5:slow-detach]', via: 'typed', clientMessageId: randomUUID() },
      }),
    });
    expect(detachRes.status).toBe(200);
    const reader = detachRes.body!.getReader();
    const decoder = new TextDecoder();
    let runId = '';
    let buf = '';
    while (!runId) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split(/\r?\n\r?\n/);
      buf = blocks.pop() ?? '';
      for (const b of blocks) {
        const dataLines = b.split(/\r?\n/).filter((l) => l.startsWith('data:'));
        if (dataLines.length === 0) continue;
        const parsed = JSON.parse(dataLines.map((l) => l.slice(5).trimStart()).join('\n')) as TurnEvent;
        if (parsed.ev === 'run') runId = parsed.runId;
      }
    }
    expect(runId).toMatch(/^[0-9a-f-]{36}$/i);

    // Client closes connection mid-turn.
    await reader.cancel();
    for (let i = 0; i < 20; i += 1) {
      const statusRes = await app.request(`/api/v1/runs/${runId}`, { headers: HEADERS });
      const body = (await statusRes.json()) as { run: { status: string; runMode: string }; live: { subscribers: number } };
      if (body.live.subscribers === 0 && body.run.status === 'running') break;
      await new Promise((r) => setTimeout(r, 15));
    }

    const activeList = (await (await app.request('/api/v1/runs/active', { headers: HEADERS })).json()) as {
      runs: Array<{ runId: string; status: string }>;
    };
    expect(activeList.runs.some((r) => r.runId === runId)).toBe(true);

    // Let backend finish while detached.
    slowGate.resolve();
    let finalRunStatus = '';
    for (let i = 0; i < 40; i += 1) {
      const statusRes = await app.request(`/api/v1/runs/${runId}`, { headers: HEADERS });
      const body = (await statusRes.json()) as { run: { status: string; runMode: string } };
      finalRunStatus = body.run.status;
      if (finalRunStatus === 'done') break;
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(finalRunStatus).toBe('done');
    expect(capturedPushes).toHaveLength(1);
    expect(capturedPushes[0]!.tag).toBe(`run-${runId}`);

    // History stored the completed reply cleanly.
    const histRes = await app.request('/api/v1/history?stream=companion', { headers: HEADERS });
    const hist = (await histRes.json()) as { messages: Array<{ parts: Array<{ part: string; text?: string }>; interrupted: boolean }> };
    expect(hist.messages.some((m) => !m.interrupted && m.parts.some((p) => p.text?.includes('Detached turn finished completely.')))).toBe(true);

    // Reconnecting replays full event stream through `done`.
    const replayRes = await app.request(`/api/v1/runs/${runId}/stream?after=0`, { headers: HEADERS });
    expect(replayRes.status).toBe(200);
    const replayed: TurnEvent[] = [];
    for await (const ev of parseSseTurnStream(replayRes.body!)) replayed.push(ev);
    expect(replayed.some((e) => e.ev === 'run' && e.runId === runId)).toBe(true);
    expect(replayed.some((e) => e.ev === 'done')).toBe(true);
  });

  it('supports mid-turn steering persisted in Postgres and explicit stop without spurious push', async () => {
    const steerRes = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        stream: { stream: 'companion' },
        input: { text: '[stage5:steered]', via: 'typed', clientMessageId: randomUUID() },
      }),
    });
    expect(steerRes.status).toBe(200);
    const eventsPromise = (async () => {
      const evs: TurnEvent[] = [];
      let runId = '';
      for await (const ev of parseSseTurnStream(steerRes.body!)) {
        evs.push(ev);
        if (ev.ev === 'run' && !runId) {
          runId = ev.runId;
          // Wait briefly until web fetch enters steerGate, then inject mid-turn steering.
          for (let i = 0; i < 30 && !fetchedUrls.includes('https://comp-a.test/pricing'); i += 1) {
            await new Promise((r) => setTimeout(r, 10));
          }
          const postSteer = await app.request(`/api/v1/runs/${runId}/steer`, {
            method: 'POST',
            headers: HEADERS,
            body: JSON.stringify({ clientMessageId: randomUUID(), text: 'Focus strictly on UK GBP pricing' }),
          });
          expect(postSteer.status).toBe(200);
          steerGate.resolve();
        }
      }
      return { evs, runId };
    })();

    const { evs, runId } = await eventsPromise;
    expect(evs.some((e) => e.ev === 'step' && e.label === 'Applied owner steering')).toBe(true);
    expect(evs.some((e) => e.ev === 'done')).toBe(true);
    const runDetail = (await (await app.request(`/api/v1/runs/${runId}`, { headers: HEADERS })).json()) as {
      run: { revision: number; status: string };
    };
    expect(runDetail.run.revision).toBe(2);
    expect(runDetail.run.status).toBe('done');

    // Explicit Stop aborts backend AbortSignal cleanly with zero Web Push.
    capturedPushes.length = 0;
    const stopStream = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        stream: { stream: 'companion' },
        input: { text: '[stage5:stoppable]', via: 'typed', clientMessageId: randomUUID() },
      }),
    });
    let stopRunId = '';
    let stopSent = false;
    const stoppedEvents: TurnEvent[] = [];
    for await (const ev of parseSseTurnStream(stopStream.body!)) {
      stoppedEvents.push(ev);
      if (ev.ev === 'run' && !stopRunId) {
        stopRunId = ev.runId;
      }
      if (!stopSent && stopRunId && ev.ev === 'step' && ev.id === 'thinking') {
        stopSent = true;
        const stopRes = await app.request(`/api/v1/runs/${stopRunId}/stop`, {
          method: 'POST',
          headers: HEADERS,
          body: '{}',
        });
        expect(stopRes.status).toBe(200);
      }
    }
    expect(stopSignalObserved).toBe(true);
    expect(stoppedEvents.some((e) => e.ev === 'interrupted' && e.why === 'cancelled')).toBe(true);
    const stoppedRow = (await (await app.request(`/api/v1/runs/${stopRunId}`, { headers: HEADERS })).json()) as {
      run: { status: string };
    };
    expect(stoppedRow.run.status).toBe('stopped');
    expect(capturedPushes).toHaveLength(0);
  });

  it('delegates 5 parallel read-only subagents with Postgres lineage, write-containment, and verified Artifact citations', async () => {
    const authUser = engine.user(mintDeviceAuth('stage5-check' as DeviceId));
    const beforeState = await authUser.changes(0 as never);
    const beforeTaskCount = beforeState.upserts.filter((u) => u.e === 'item' && u.v.kind === 'task').length;

    const res = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        stream: { stream: 'companion' },
        input: { text: '[stage5:fanout-5]', via: 'typed', clientMessageId: randomUUID() },
      }),
    });
    expect(res.status).toBe(200);

    const events: TurnEvent[] = [];
    for await (const ev of parseSseTurnStream(res.body!)) events.push(ev);

    const runEvent = events.find((e): e is Extract<TurnEvent, { ev: 'run' }> => e.ev === 'run');
    expect(runEvent).toBeDefined();

    // All 5 workers streamed queued/running/done events.
    const doneWorkers = events.filter((e): e is Extract<TurnEvent, { ev: 'worker' }> => e.ev === 'worker' && e.status === 'done');
    expect(doneWorkers).toHaveLength(5);

    // Every forbidden mutation/exec/draft/artifact-write/nested-delegate call inside child subagents was strictly refused.
    expect(childRefusalsObserved).toHaveLength(5);
    for (const r of childRefusalsObserved) expect(r).toMatch(/^refused:/);
    const afterState = await authUser.changes(0 as never);
    const afterTaskCount = afterState.upserts.filter((u) => u.e === 'item' && u.v.kind === 'task').length;
    expect(afterTaskCount).toBe(beforeTaskCount);

    // Postgres persisted all 5 child runs under parent_job_id and shared fanout_group_id.
    const runDetail = (await (await app.request(`/api/v1/runs/${runEvent!.runId}`, { headers: HEADERS })).json()) as {
      run: { status: string; runMode: string };
      children: Array<{ parentJobId: string; fanoutGroupId: string; runMode: string; status: string }>;
    };
    expect(runDetail.run.status).toBe('done');
    expect(runDetail.run.runMode).toBe('live_turn');
    expect(runDetail.children).toHaveLength(5);
    const fanoutGroups = new Set(runDetail.children.map((c) => c.fanoutGroupId));
    expect(fanoutGroups.size).toBe(1);
    for (const child of runDetail.children) {
      expect(child.parentJobId).toBe(runEvent!.runId);
      expect(child.runMode).toBe('subagent');
      expect(child.status).toBe('done');
    }

    // Verified parent comparative Artifact saved with 5/5 verified sources.
    const artEv = events.find((e): e is Extract<TurnEvent, { ev: 'artifact' }> => e.ev === 'artifact');
    expect(artEv).toBeDefined();
    const artView = await engine.artifacts(mintDeviceAuth('stage5-check' as DeviceId)).get(artEv!.artifactId);
    expect(artView).not.toBeNull();
    expect(artView!.sources).toHaveLength(5);
    expect(verifyArtifactServer({ kind: 'document', body: artView!.body, sources: artView!.sources }).ok).toBe(true);
  });

  it('runs iterative multi-hop Deep Research (Hop 2 gap check) and pushes Web Push on background /research completion', async () => {
    const deep = await runDeepResearch(
      { goal: 'Compare AcmeCo pricing and SLA limits vs BetaCorp pricing', maxHops: 2, maxPagesPerHop: 4 },
      { providers: [mockSearchProvider], pageFetcher },
      new AbortController().signal,
    );

    expect(deep.ok).toBe(true);
    expect(deep.hops).toHaveLength(2);
    expect(deep.hops[0]!.phase).toBe('initial');
    expect(deep.hops[1]!.phase).toBe('gap_followup');
    expect(fetchedUrls).toContain('https://acmeco.test/');
    expect(fetchedUrls).toContain('https://betacorp.test/');
    expect(fetchedUrls).toContain('https://acmeco.test/pricing');
    expect(fetchedUrls).toContain('https://betacorp.test/pricing');
    // Zero duplicate fetches across hops.
    expect(new Set(fetchedUrls).size).toBe(fetchedUrls.length);

    expect(deep.sources.filter((s) => s.status === 'read')).toHaveLength(4);
    expect(verifyArtifactServer({ kind: 'document', body: deep.markdown, sources: deep.sources }).ok).toBe(true);
    expect(sourcesFromMarkdown(deep.markdown)).toHaveLength(4);

    // Background `/research` job uses Hop 2 subpage follow-up and sends Web Push on completion.
    fetchedUrls = [];
    capturedPushes.length = 0;
    const submitRes = await app.request('/api/v1/jobs', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        clientMessageId: randomUUID(),
        stream: { stream: 'companion' },
        spaceId: null as SpaceId | null,
        kind: 'research',
        text: 'Research modern developer tools and find detailed pricing tiers',
      }),
    });
    expect(submitRes.status).toBe(200);
    const { job } = (await submitRes.json()) as { job: { id: string } };

    for (let i = 0; i < 15; i += 1) {
      const processed = await jobRunner.runOnce();
      const row = await engine.jobs.user(mintDeviceAuth('stage5-check' as DeviceId)).get(job.id as never);
      if (row?.status === 'done') break;
      if (!processed) break;
    }

    const doneJob = await engine.jobs.user(mintDeviceAuth('stage5-check' as DeviceId)).get(job.id as never);
    expect(doneJob?.status).toBe('done');
    expect(doneJob?.result?.artifactId).toBeTruthy();
    const art = await engine.artifacts(mintDeviceAuth('stage5-check' as DeviceId)).get(doneJob!.result!.artifactId!);
    expect(art?.body).toContain('25 GBP per seat');
    expect(art?.sources.some((s) => s.url === 'https://guide-hop.test/pricing' && s.status === 'read')).toBe(true);
    expect(capturedPushes).toHaveLength(1);
    expect(capturedPushes[0]!.tag).toBe(`job-${job.id}`);
  });
});
