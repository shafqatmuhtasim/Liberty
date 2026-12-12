import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import type { DeviceId, StreamRef } from '@liberty/domain';
import type { JobWire, LibertyEngine } from '@liberty/engine';
import { createEngine, migrate, mintDeviceAuth } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend } from '@liberty/liber';
import { createServerApp } from '../app';
import { createJobNotifier, createJobRunner, JobHub, type JobRunner, type JobStepInput, type JobStepOutput, type JobSteps } from '../jobs';
import { ensureDatabase } from '../pg-local';
import type { PushNotice } from '../push';
import { createSettingsStore } from '../settings';

/** Its own database: the main server suite resets its workspace, which would wipe these jobs mid-test. */
async function ownDatabase(): Promise<string> {
  const shared = new URL(inject('databaseUrl'));
  return ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_jobs_test');
}

type Behavior = (input: JobStepInput, call: number) => Promise<JobStepOutput>;
let behavior: Behavior = async () => ({ state: 'done', title: 'unused', body: 'unused' });
let calls = 0;
const steps: JobSteps = { test: (input) => behavior(input, ++calls) };
const sent: PushNotice[] = [];
let pushDevices = 1;
const push = {
  count: () => pushDevices,
  send: async (notice: PushNotice) => {
    sent.push(notice);
    return { sent: pushDevices, removed: 0 };
  },
};

let engine: LibertyEngine;
let app: ReturnType<typeof createServerApp>;
let guarded: ReturnType<typeof createServerApp>;
let runner: JobRunner;
let admit = true;
const hub = new JobHub();

const runnerOf = (workerId: string, extra: { leaseMs?: number; heartbeatMs?: number } = {}) =>
  createJobRunner({
    worker: engine.jobs.worker(),
    steps,
    workerId,
    maxFailures: 2,
    capacityRetryMs: 60_000,
    onChange: () => hub.poke(),
    onCompleted: async () => {
      await notifier.drain();
    },
    ...extra,
  });
let notifier: ReturnType<typeof createJobNotifier>;

beforeAll(async () => {
  const url = await ownDatabase();
  await migrate({ url });
  await migrate({ url });
  engine = createEngine({ url }, []);
  notifier = createJobNotifier({ worker: engine.jobs.worker(), push });
  runner = runnerOf('runner-a');
  const deps = {
    engine,
    settings: createSettingsStore(),
    liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
    backendNames: ['local companion'],
    pollMs: 30,
    keepaliveMs: 100,
    jobs: { service: engine.jobs, kinds: () => Object.keys(steps), admit: () => admit, runner, hub },
  };
  app = createServerApp(deps);
  guarded = createServerApp({ ...deps, authToken: 'secret-token' });
});
afterAll(async () => {
  await engine?.close();
});

/** No test leaves runnable work behind for the next one to claim. */
afterEach(async () => {
  const user = engine.jobs.user(mintDeviceAuth('cleanup' as DeviceId));
  for (const job of (await user.changes(0)).jobs) await user.stop(job.id);
  behavior = async () => ({ state: 'done', title: 'unused', body: 'unused' });
  calls = 0;
  sent.length = 0;
  pushDevices = 1;
  admit = true;
});

const HEADERS = { 'content-type': 'application/json', 'x-liberty-device': 'test-phone' };
const call = (path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });
async function post<T>(path: string, body: unknown, status = 200): Promise<T> {
  const res = await call(path, { method: 'POST', body: JSON.stringify(body) });
  expect(res.status, await res.clone().text()).toBe(status);
  return (await res.json()) as T;
}
const getJob = async (id: string) => ((await (await call(`/api/v1/jobs/${id}`)).json()) as { job: JobWire }).job;

const companion: StreamRef = { stream: 'companion' };
const submit = (text: string, extra: Record<string, unknown> = {}) => ({ clientMessageId: randomUUID(), stream: companion, kind: 'test', text, ...extra });
const accept = async (text: string, extra: Record<string, unknown> = {}) => (await post<{ job: JobWire; replay: boolean }>('/api/v1/jobs', submit(text, extra))).job;

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => boolean | Promise<boolean>, ms = 3_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out');
    await sleep(15);
  }
}

describe('submitting', () => {
  it('accepts once per client message ID and rejects reuse with other words', async () => {
    const body = submit('Read these three pages');
    const first = await post<{ job: JobWire; replay: boolean }>('/api/v1/jobs', body);
    expect(first).toMatchObject({ replay: false, job: { status: 'queued', kind: 'test', revision: 1 } });
    const again = await post<{ job: JobWire; replay: boolean }>('/api/v1/jobs', body);
    expect(again).toMatchObject({ replay: true, job: { id: first.job.id } });
    expect(await post('/api/v1/jobs', { ...body, text: 'Different words' }, 409)).toEqual({ error: 'different_content' });
  });

  it('refuses a kind with no registered step, and everything while admission is off', async () => {
    expect(await post('/api/v1/jobs', submit('x', { kind: 'research' }), 400)).toMatchObject({ error: expect.stringContaining('unknown job kind') });
    admit = false;
    expect(await post('/api/v1/jobs', submit('x'), 503)).toMatchObject({ error: expect.any(String) });
  });

  it('keeps bearer auth in front of the job routes', async () => {
    const res = await guarded.request('/api/v1/jobs', { headers: HEADERS });
    expect(res.status).toBe(401);
    const ok = await guarded.request('/api/v1/jobs', { headers: { ...HEADERS, authorization: 'Bearer secret-token' } });
    expect(ok.status).toBe(200);
  });
});

describe('running', () => {
  it('saves each step, publishes once and sends one generic deep-linked notification', async () => {
    behavior = async (input, n) =>
      n === 1 ? { state: 'progress', progress: 'Read page 1 of 3', checkpoint: { pages: 1 } } : { state: 'done', title: 'Brief', body: `from ${JSON.stringify(input.checkpoint)}` };
    const threadId = randomUUID();
    const job = await accept('Research', { stream: { stream: 'thread', threadId, spaceId: null } });
    expect(await runner.runOnce()).toBe(true);
    expect(await getJob(job.id)).toMatchObject({ status: 'queued', progress: 'Read page 1 of 3', stepsDone: 1 });
    expect(await runner.runOnce()).toBe(true);
    const done = await getJob(job.id);
    expect(done).toMatchObject({ status: 'done', result: { title: 'Brief', body: 'from {"pages":1}' } });
    expect(sent).toEqual([{ title: 'Liber', body: 'Your background work is ready.', url: `/?room=liber&panel=activity&job=${job.id}&thread=${threadId}`, tag: `job-${job.id}` }]);
    expect(await notifier.drain()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('keeps Activity as the record when push is off or the result was already opened', async () => {
    pushDevices = 0;
    behavior = async () => ({ state: 'done', title: 'Quiet', body: 'no devices' });
    const quiet = await accept('No push');
    await runner.runOnce();
    expect(sent).toHaveLength(0);
    expect((await getJob(quiet.id)).status).toBe('done');
    pushDevices = 1;
    expect(await notifier.drain()).toBe(0);
    const listed = (await (await call('/api/v1/jobs?after=0')).json()) as { jobs: JobWire[] };
    expect(listed.jobs.map((j) => j.id)).toContain(quiet.id);
  });

  it('recovers a step after the worker stops renewing its lease, and the late worker cannot commit', async () => {
    const hung = deferred<JobStepOutput>();
    const started = deferred<void>();
    behavior = async (_input, n) => {
      if (n === 1) {
        started.resolve();
        return hung.promise;
      }
      return { state: 'done', title: 'Recovered', body: 'by the new worker' };
    };
    const job = await accept('Survive a restart');
    const crashed = runnerOf('crashed', { leaseMs: 200, heartbeatMs: 60_000 });
    const lateRun = crashed.runOnce();
    await started.promise;
    await sleep(300);
    const restarted = runnerOf('restarted');
    expect(await restarted.runOnce()).toBe(true);
    hung.resolve({ state: 'done', title: 'Late', body: 'stale worker' });
    await lateRun;
    const done = await getJob(job.id);
    expect(done).toMatchObject({ status: 'done', attempt: 2, result: { title: 'Recovered' } });
  });

  it('aborts the step in flight on Stop and leaves the job stopped', async () => {
    let aborted = false;
    behavior = (input) =>
      new Promise((resolve) => {
        input.signal.addEventListener('abort', () => {
          aborted = true;
          resolve({ state: 'done', title: 'too late', body: '' });
        });
      });
    const job = await accept('Stop me');
    const running = runner.runOnce();
    await until(async () => (await getJob(job.id)).status === 'running');
    expect((await post<{ job: JobWire }>(`/api/v1/jobs/${job.id}/stop`, {})).job.status).toBe('stopped');
    await running;
    expect(aborted).toBe(true);
    expect(await getJob(job.id)).toMatchObject({ status: 'stopped', result: null });
    expect((await post<{ job: JobWire }>(`/api/v1/jobs/${job.id}/retry`, {})).job.status).toBe('stopped');
    expect(await runner.runOnce()).toBe(false);
  });

  it('discards a result computed before steering and reruns on the new words', async () => {
    const gate = deferred<void>();
    const seen: string[] = [];
    behavior = async (input, n) => {
      seen.push(input.text);
      if (n === 1) await gate.promise;
      return { state: 'done', title: `rev ${String(input.revision)}`, body: input.text };
    };
    const job = await accept('Find practices');
    const first = runner.runOnce();
    await until(() => seen.length === 1);
    const steered = await post<{ job: JobWire }>(`/api/v1/jobs/${job.id}/steer`, { clientMessageId: randomUUID(), text: 'only with booking problems' });
    expect(steered.job.revision).toBe(2);
    gate.resolve();
    await first;
    expect(await getJob(job.id)).toMatchObject({ status: 'queued', result: null });
    await runner.runOnce();
    expect(await getJob(job.id)).toMatchObject({ status: 'done', result: { title: 'rev 2' } });
    expect(seen[1]).toBe('Find practices\n\nSteering (revision 2): only with booking problems');
  });

  it('requeues a thrown step with a backoff instead of retrying at once', async () => {
    behavior = async () => {
      throw new Error('source timed out');
    };
    const job = await accept('Flaky');
    await runner.runOnce();
    const retrying = await getJob(job.id);
    expect(retrying).toMatchObject({ status: 'queued', error: 'source timed out' });
    expect(Date.parse(retrying.runAfter)).toBeGreaterThan(Date.now());
    expect(await runner.runOnce()).toBe(false);
  });

  it('waits for capacity without holding a lease, and rejects malformed output', async () => {
    behavior = async () => ({ state: 'waiting_capacity', progress: 'Waiting for model quota' });
    const job = await accept('Needs quota');
    await runner.runOnce();
    expect(await getJob(job.id)).toMatchObject({ status: 'waiting_capacity', progress: 'Waiting for model quota' });

    behavior = async () => ({ state: 'done', title: 7 }) as unknown as JobStepOutput;
    const bad = await accept('Malformed');
    await runner.runOnce();
    expect(await getJob(bad.id)).toMatchObject({ status: 'queued', error: 'title must be a string' });
  });

  it('keeps what handled the work as the finished job\'s line, and the last line when none is given', async () => {
    behavior = async (_input, step) =>
      step === 1 ? { state: 'progress', progress: 'Read 3 pages', checkpoint: null } : { state: 'done', title: 'Brief', body: 'Body', progress: 'Finished. Model reading by Antigravity · Gemini 4 Carbon.' };
    const named = await accept('Named');
    await runner.runOnce();
    await runner.runOnce();
    expect(await getJob(named.id)).toMatchObject({ status: 'done', progress: 'Finished. Model reading by Antigravity · Gemini 4 Carbon.' });

    behavior = async (_input, step) => (step === 1 ? { state: 'progress', progress: 'Read 3 pages', checkpoint: null } : { state: 'done', title: 'Brief', body: 'Body' });
    calls = 0;
    const plain = await accept('Plain');
    await runner.runOnce();
    await runner.runOnce();
    expect(await getJob(plain.id)).toMatchObject({ status: 'done', progress: 'Read 3 pages' });

    behavior = async () => ({ state: 'done', title: 'Brief', body: 'Body', progress: 7 }) as unknown as JobStepOutput;
    const bad = await accept('Malformed progress');
    await runner.runOnce();
    expect(await getJob(bad.id)).toMatchObject({ status: 'queued', error: 'progress must be a string' });
  });
});

describe('following', () => {
  it('streams job snapshots and later changes', async () => {
    const res = await call('/api/v1/jobs/events?after=0', { headers: { accept: 'text/event-stream' } });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const nextEvent = async () => {
      for (;;) {
        const blocks = text.split('\n\n');
        const index = blocks.findIndex((b) => b.includes('event: jobs'));
        if (index >= 0) {
          text = blocks.slice(index + 1).join('\n\n');
          return JSON.parse(blocks[index]!.split('\n').find((l) => l.startsWith('data:'))!.slice(5)) as { cursor: number; jobs: JobWire[] };
        }
        const { value } = await reader.read();
        text += decoder.decode(value, { stream: true });
      }
    };
    const snapshot = await nextEvent();
    const job = await accept('Watch me');
    const change = await nextEvent();
    expect(change.cursor).toBeGreaterThan(snapshot.cursor);
    expect(change.jobs.map((j) => j.id)).toContain(job.id);
    await reader.cancel();
  });

  it('marks a result seen for every device', async () => {
    behavior = async () => ({ state: 'done', title: 'Seen', body: 'b' });
    const job = await accept('Open me');
    pushDevices = 0;
    await runner.runOnce();
    expect((await post<{ job: JobWire }>(`/api/v1/jobs/${job.id}/seen`, {})).job.seen).toBe(true);
  });
});
