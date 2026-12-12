import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, migrate } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend } from '@liberty/liber';
import { createServerApp } from '../app';
import { ensureDatabase } from '../pg-local';
import { createSettingsStore } from '../settings';
import { createWorkspace, DEFAULT_SCRIPT_LIMITS, loadWorkspaceConfig } from '../workspace';
import type { CapabilityReport, ScriptRequest, WorkspaceResult, WorkspaceService } from '../workspace';
import { bodyCap } from '../workspace/routes';

async function ownDatabase(): Promise<string> {
  const shared = new URL(inject('databaseUrl'));
  return ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_workspace_test');
}

const report = (state: 'ready' | 'disabled' | 'untested', reason: string | null = null): CapabilityReport => ({
  state,
  script: { state, reason },
  render: { state: 'untested', reason: 'no browser is configured' },
  checkedAt: null,
});

/** A service that never touches a host. `runScript` is whatever the test needs it to be. */
function fakeService(initial: CapabilityReport) {
  const state = { report: initial };
  const calls: ScriptRequest[] = [];
  const service = {
    run: vi.fn(async (request: ScriptRequest, _options?: { signal?: AbortSignal }): Promise<WorkspaceResult<never>> => {
      calls.push(request);
      return { ok: false, error: { code: 'internal', message: 'unset' } };
    }),
    refresh: vi.fn(async () => state.report),
  };
  const workspace: WorkspaceService = {
    capability: () => state.report,
    refresh: service.refresh,
    selfTest: async () => ({ ok: false, error: { code: 'internal', message: 'not used' } }),
    runScript: service.run as unknown as WorkspaceService['runScript'],
    renderPage: async () => ({ ok: false, error: { code: 'disabled', message: 'not used' } }),
  };
  return { workspace, service, calls, state };
}

let engine: LibertyEngine;
let fake: ReturnType<typeof fakeService>;
let app: ReturnType<typeof createServerApp>;
let guarded: ReturnType<typeof createServerApp>;
let real: ReturnType<typeof createServerApp>;

const base = () => ({
  engine,
  settings: createSettingsStore(),
  liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
  backendNames: ['local companion'],
});

beforeAll(async () => {
  const url = await ownDatabase();
  await migrate({ url });
  engine = createEngine({ url }, []);
  fake = fakeService(report('ready'));
  const workspace = { workspace: fake.workspace, limits: DEFAULT_SCRIPT_LIMITS, minRefreshMs: 60_000 };
  app = createServerApp({ ...base(), workspace });
  guarded = createServerApp({ ...base(), workspace, authToken: 'secret-token' });
  // The real service on a host that is not Linux: it must refuse to run anything, whatever the request says.
  const config = loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: '/srv/liberty-workspace' });
  const unavailable = createWorkspace(config, { platform: 'win32', uid: 1000 });
  await unavailable.refresh();
  real = createServerApp({ ...base(), workspace: { workspace: unavailable, limits: config.script } });
});
afterAll(async () => {
  await engine?.close();
});

const post = (target: ReturnType<typeof createServerApp>, path: string, body: unknown) =>
  target.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const script = (body: Record<string, unknown> = {}) => ({ requestId: randomUUID(), script: 'console.log(1)', ...body });
const RUN = '/api/v1/library/workspace/script';

describe('workspace API', () => {
  it('reports the capability and the ceilings, and needs the shared token when one is set', async () => {
    fake.state.report = report('ready');
    const res = await app.request('/api/v1/library/workspace');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { capability: CapabilityReport; limits: Record<string, number>; running: boolean };
    expect(body.capability.script.state).toBe('ready');
    expect(body.limits).toMatchObject({ wallMs: DEFAULT_SCRIPT_LIMITS.wallMs, maxInputBytes: DEFAULT_SCRIPT_LIMITS.maxInputBytes });
    expect(body.running).toBe(false);

    expect((await guarded.request('/api/v1/library/workspace')).status).toBe(401);
    expect((await post(guarded, RUN, script())).status).toBe(401);
    expect(fake.calls).toHaveLength(0);
  });

  it('refuses to run, without reading the body, until the script feature is ready', async () => {
    fake.state.report = report('untested', 'the self-test has not been run on this host');
    const huge = await app.request(RUN, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(bodyCap(DEFAULT_SCRIPT_LIMITS) + 1) }, body: '{}' });
    expect(huge.status).toBe(503);
    expect(await huge.json()).toEqual({ error: { code: 'not_ready', message: 'the self-test has not been run on this host' } });
    fake.state.report = report('disabled', 'the workspace is not enabled');
    expect(((await (await post(app, RUN, script())).json()) as { error: { code: string } }).error.code).toBe('disabled');
    expect(fake.service.run).not.toHaveBeenCalled();
    fake.state.report = report('ready');
  });

  it('fails closed with the real service on a host that cannot isolate', async () => {
    const res = await post(real, RUN, script());
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('unavailable');
    const view = (await (await real.request('/api/v1/library/workspace')).json()) as { capability: CapabilityReport };
    expect(view.capability.script.state).toBe('unavailable');
  });

  it('returns outputs with checksums and forwards only the fields it knows', async () => {
    const bytes = new TextEncoder().encode('total,42\n');
    fake.service.run.mockImplementationOnce(async (request) => {
      fake.calls.push(request);
      return {
        ok: true,
        value: { requestId: request.requestId ?? null, stdout: 'done\n', stderr: '', durationMs: 12, outputs: [{ name: 'total.csv', bytes, sha256: createHash('sha256').update(bytes).digest('hex') }] },
      } as never;
    });
    fake.calls.length = 0;
    const input = { name: 'sales.csv', content: 'a,b\n1,2\n' };
    const res = await post(app, RUN, { ...script({ inputs: [input], limits: { wallMs: 5000 } }), command: 'rm -rf /', argv: ['--inspect'], nodePermission: false });
    expect(res.status).toBe(200);
    const { result } = (await res.json()) as { result: { outputs: { name: string; sha256: string; size: number; base64: string }[] } };
    expect(result.outputs[0]).toMatchObject({ name: 'total.csv', size: 9, base64: Buffer.from(bytes).toString('base64') });
    expect(result.outputs[0]?.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(Object.keys(fake.calls[0] ?? {}).sort()).toEqual(['inputs', 'limits', 'requestId', 'script']);
  });

  it('refuses a body over the cap, a missing run id, and malformed JSON', async () => {
    const tooBig = await post(app, RUN, script({ script: 'x'.repeat(bodyCap(DEFAULT_SCRIPT_LIMITS)) }));
    expect(tooBig.status).toBe(400);
    expect(((await tooBig.json()) as { error: string }).error).toMatch(/too large/);
    expect((await post(app, RUN, { script: 'console.log(1)' })).status).toBe(400);
    expect((await post(app, RUN, script({ requestId: 'run-1' }))).status).toBe(400);
    const bad = await app.request(RUN, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    expect(bad.status).toBe(400);
  });

  it('maps a failed run to its own status and message', async () => {
    const cases = [
      ['invalid', 400],
      ['timeout', 422],
      ['resource_limit', 422],
      ['script_failed', 422],
      ['internal', 500],
    ] as const;
    for (const [code, status] of cases) {
      fake.service.run.mockResolvedValueOnce({ ok: false, error: { code, message: `${code} happened` } });
      const res = await post(app, RUN, script());
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: { code, message: `${code} happened` } });
    }
  });

  it('runs one script at a time and lets the owner cancel it by its run id', async () => {
    let release: (value: WorkspaceResult<never>) => void = () => undefined;
    let aborted = false;
    fake.service.run.mockImplementationOnce(
      (_request, options) =>
        new Promise((resolve) => {
          release = resolve;
          options?.signal?.addEventListener('abort', () => {
            aborted = true;
            resolve({ ok: false, error: { code: 'cancelled', message: 'the run was cancelled' } });
          });
        }),
    );
    const requestId = randomUUID();
    const first = post(app, RUN, script({ requestId }));
    await vi.waitFor(async () => {
      expect(((await (await app.request('/api/v1/library/workspace')).json()) as { running: boolean }).running).toBe(true);
    });

    const second = await post(app, RUN, script());
    expect(second.status).toBe(429);
    expect(second.headers.get('retry-after')).toBe('2');

    expect((await app.request(`/api/v1/library/workspace/script/${randomUUID()}/cancel`, { method: 'POST' })).status).toBe(404);
    expect((await app.request(`/api/v1/library/workspace/script/${requestId}/cancel`, { method: 'POST' })).status).toBe(200);
    const done = await first;
    expect(done.status).toBe(409);
    expect(aborted).toBe(true);
    release({ ok: false, error: { code: 'cancelled', message: 'late' } });

    // The slot is free again once the run has ended.
    fake.service.run.mockResolvedValueOnce({ ok: false, error: { code: 'script_failed', message: 'x' } });
    expect((await post(app, RUN, script())).status).toBe(422);
  });

  it('re-checks the host at most once per interval, and shares a check already under way', async () => {
    fake.service.refresh.mockClear();
    const [a, b] = await Promise.all([post(app, '/api/v1/library/workspace/refresh', {}), post(app, '/api/v1/library/workspace/refresh', {})]);
    expect([a.status, b.status]).toEqual([200, 200]);
    await post(app, '/api/v1/library/workspace/refresh', {});
    expect(fake.service.refresh).toHaveBeenCalledTimes(1);
  });
});
