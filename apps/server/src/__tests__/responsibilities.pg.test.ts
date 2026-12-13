import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import type { PipelineRead, ResponsibilityView, ReviewItemView } from '@liberty/engine';
import { createEngine, migrate } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend } from '@liberty/liber';
import { createServerApp } from '../app';
import { createIntegrations } from '../integrations';
import { ensureDatabase } from '../pg-local';
import type { PushNotice } from '../push';
import type { FollowUpHandoffRequest } from '../responsibilities';
import { createResponsibilitiesRunner, readPipeline } from '../responsibilities';
import { createSettingsStore } from '../settings';
import { AGENT_KEY, settingsOf, startDashboard, type Dashboard } from './integrations-fixtures';

async function ownDatabase(): Promise<string> {
  const shared = new URL(inject('databaseUrl'));
  return ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_responsibilities_test');
}

const sent: PushNotice[] = [];
const push = {
  count: () => 1,
  send: async (notice: PushNotice) => {
    sent.push(notice);
    return { sent: 1, removed: 0 };
  },
};
const handoffs: FollowUpHandoffRequest[] = [];
let handoffFails = false;
let engine: ReturnType<typeof createEngine>;
let app: ReturnType<typeof createServerApp>;
let current: () => Promise<PipelineRead> = async () => ({ crm: { drafts_to_approve: 0, drafts_to_send: 0, follow_ups_due: [], calls_today: [] } });
const runner = () =>
  createResponsibilitiesRunner({ worker: engine.responsibilities.worker(), read: () => current(), push });
let run: ReturnType<typeof runner>;

beforeAll(async () => {
  const url = await ownDatabase();
  await migrate({ url });
  engine = createEngine({ url }, []);
  run = runner();
  app = createServerApp({
    engine,
    settings: createSettingsStore(),
    liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
    backendNames: ['local companion'],
    responsibilities: {
      service: engine.responsibilities,
      followUp: {
        propose: async (request) => {
          handoffs.push(request);
          if (handoffFails) throw new Error('decisions are offline');
          return { ref: `decision-${String(handoffs.length)}` };
        },
      },
    },
  });
});
afterAll(async () => {
  run.stop();
  await engine?.close();
});
afterEach(() => {
  sent.length = 0;
  handoffs.length = 0;
  handoffFails = false;
});

const HEADERS = { 'content-type': 'application/json', 'x-liberty-device': 'test-phone' };
const call = (path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: HEADERS });
async function send<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const res = await call(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  expect(res.status, await res.clone().text()).toBe(status);
  return (await res.json()) as T;
}
const read = (due: readonly string[]): PipelineRead => ({
  crm: { drafts_to_approve: 0, drafts_to_send: 0, follow_ups_due: due.map((id) => ({ id, business_name: `Client ${id}`, next_follow_up_at: '2026-12-14T00:00:00Z' })), calls_today: [] },
});
const propose = async (extra: Record<string, unknown> = {}) =>
  (await send<{ responsibility: ResponsibilityView }>('POST', '/api/v1/responsibilities', { tz: 'UTC', clientKey: randomUUID(), origin: { stream: 'companion' }, ...extra })).responsibility;
const act = async (id: string, action: string, body: unknown = {}, status = 200) => send<{ responsibility: ResponsibilityView }>('POST', `/api/v1/responsibilities/${id}/${action}`, body, status);
const openItems = async (id: string) => (await send<{ items: ReviewItemView[] }>('GET', `/api/v1/review-items?responsibility=${id}`)).items.filter((i) => i.status === 'open');
const view = async (id: string) => (await send<{ responsibilities: ResponsibilityView[] }>('GET', '/api/v1/responsibilities')).responsibilities.find((r) => r.id === id)!;

describe('responsibility routes', () => {
  it('proposes with the owner’s words, stays inactive until Accept, and is idempotent per client key', async () => {
    const key = randomUUID();
    const first = await propose({ clientKey: key, objective: 'Keep the sales pipeline moving.' });
    expect(first).toMatchObject({ status: 'proposed', proposedBy: 'owner', origin: { stream: 'companion' } });
    expect(first.terms.objective).toBe('Keep the sales pipeline moving.');
    expect((await propose({ clientKey: key })).id).toBe(first.id);
    expect(first.rules).toHaveLength(0);
    const accepted = await act(first.id, 'accept');
    expect(accepted.responsibility.status).toBe('active');
    expect(await act(first.id, 'accept', {}, 409)).toMatchObject({});
    await act(first.id, 'end', { reason: 'test over' });
  });

  it('refuses malformed input, unknown actions and bad ids without side effects', async () => {
    await send('POST', '/api/v1/responsibilities', { tz: 'Mars/Olympus' }, 422);
    await send('POST', `/api/v1/responsibilities/${randomUUID()}/explode`, {}, 404);
    await send('POST', `/api/v1/responsibilities/${randomUUID()}/pause`, {}, 404);
    await send('POST', '/api/v1/reminders', { title: 'x', rule: 'every friday' }, 422);
    await send('POST', '/api/v1/reminders', { title: 'Old', rule: { kind: 'once', date: '2020-01-01', time: '09:00', tz: 'UTC' } }, 422);
  });

  it('creates and cancels a standalone reminder without any responsibility', async () => {
    const rule = { kind: 'once', date: '2099-01-01', time: '09:00', tz: 'UTC' };
    const { reminder } = await send<{ reminder: { id: string; responsibilityId: string | null; status: string } }>('POST', '/api/v1/reminders', { title: 'Renew domain', rule, clientKey: randomUUID() });
    expect(reminder).toMatchObject({ responsibilityId: null, status: 'active' });
    expect((await send<{ reminders: { id: string }[] }>('GET', '/api/v1/reminders')).reminders.map((r) => r.id)).toContain(reminder.id);
    expect((await send<{ reminder: { status: string } }>('DELETE', `/api/v1/reminders/${reminder.id}`)).reminder.status).toBe('cancelled');
  });

  it('stores notification preferences', async () => {
    const prefs = { quietHours: { from: '22:00', to: '07:00', tz: 'UTC' }, quietAppliesToReminders: true, globalNotificationsPerDay: 5 };
    await send('PUT', '/api/v1/notification-prefs', prefs);
    expect((await send<{ prefs: unknown }>('GET', '/api/v1/notification-prefs')).prefs).toEqual(prefs);
    await send('PUT', '/api/v1/notification-prefs', { ...prefs, globalNotificationsPerDay: -1 }, 422);
    await send('PUT', '/api/v1/notification-prefs', { quietHours: null, quietAppliesToReminders: false, globalNotificationsPerDay: 12 });
  });
});

describe('runner against the dashboard', () => {
  it('reads through integrations.read, reports an unreadable CRM as failed, then recovers with no review noise', async () => {
    const dashboard: Dashboard = await startDashboard({ crm: 'none' });
    try {
      const { getConnectorSecret } = settingsOf({ ZITEMAKER_MCP_URL: `${dashboard.url}/mcp`, ZITEMAKER_AGENT_KEY: AGENT_KEY });
      const integrations = createIntegrations({ getConnectorSecret });
      const live = createResponsibilitiesRunner({ worker: engine.responsibilities.worker(), read: (signal) => readPipeline(integrations, signal), push });
      const r = await propose();
      await act(r.id, 'accept');
      expect(await live.step()).toMatchObject({ checks: 1 });
      expect(dashboard.calls.map((c) => c.name)).toContain('get_today');
      const down = await view(r.id);
      expect(down.health.state).toBe('failed');
      expect(down.health.lastFailure).toBeTruthy();
      expect(sent).toHaveLength(0);

      dashboard.options.crm = 'read';
      await act(r.id, 'check');
      expect(await live.step()).toMatchObject({ checks: 1 });
      expect((await view(r.id)).health).toMatchObject({ state: 'fresh', consecutiveFailures: 0 });
      await act(r.id, 'check');
      await live.step();
      expect(await openItems(r.id)).toHaveLength(0);
      await act(r.id, 'end');
    } finally {
      await dashboard.close();
    }
  });

  it('turns a new due lead into one decision item and one generic push, then stays silent on an unchanged read', async () => {
    const r = await propose();
    await act(r.id, 'accept');
    current = async () => read([]);
    await run.step();
    current = async () => read(['a']);
    await act(r.id, 'check');
    await run.step();
    const items = await openItems(r.id);
    expect(items.filter((i) => i.subjectKey === 'lead:a')).toHaveLength(1);
    expect(sent.filter((n) => n.url.includes(r.id))).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: 'Liber', body: 'Something needs your decision.' });
    expect(JSON.stringify(sent)).not.toContain('Client a');

    const before = sent.length;
    await act(r.id, 'check');
    await run.step();
    expect(await openItems(r.id)).toHaveLength(items.length);
    expect(sent.length).toBe(before);
  });

  it('discards a read that finishes after Pause, and launches nothing from it', async () => {
    const r = await propose();
    await act(r.id, 'accept');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    current = async () => {
      await gate;
      return read(['paused-lead']);
    };
    const pass = run.step();
    await new Promise((resolve) => setTimeout(resolve, 150));
    await act(r.id, 'pause');
    release();
    await pass;
    expect(await openItems(r.id)).toHaveLength(0);
    expect(sent.filter((n) => n.url.includes(r.id))).toHaveLength(0);
    expect((await view(r.id)).status).toBe('paused');

    current = async () => read(['paused-lead']);
    await act(r.id, 'resume');
    await run.step();
    expect((await openItems(r.id)).map((i) => i.subjectKey)).toContain('lead:paused-lead');
  });
});

describe('follow-up handoff', () => {
  async function dueItem(): Promise<{ r: ResponsibilityView; item: ReviewItemView }> {
    const r = await propose();
    await act(r.id, 'accept');
    current = async () => read([]);
    await run.step();
    current = async () => read(['h']);
    await act(r.id, 'check');
    await run.step();
    const item = (await openItems(r.id)).find((i) => i.subjectKey === 'lead:h')!;
    return { r, item };
  }

  it('hands the lead and the owner’s edited draft over once, and refuses a second handoff', async () => {
    const { item } = await dueItem();
    const draft = { subject: 'Quick follow-up', body: 'Hi, just checking in on the website proposal.' };
    const out = await send<{ item: ReviewItemView }>('POST', `/api/v1/review-items/${item.id}/follow-up`, draft);
    expect(out.item).toMatchObject({ status: 'resolved', followUp: { state: 'forwarded', ref: 'decision-1' } });
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({ lead: { id: 'h', name: 'Client h' }, draft, proposal: { kind: 'follow_up', operationKey: item.followUp?.operationKey } });
    await send('POST', `/api/v1/review-items/${item.id}/follow-up`, draft, 409);
    expect(handoffs).toHaveLength(1);
  });

  it('keeps the item retryable when the handoff fails, and rejects half a draft before spending anything', async () => {
    const { r, item } = await dueItem();
    await send('POST', `/api/v1/review-items/${item.id}/follow-up`, { subject: 'No body' }, 422);
    expect(handoffs).toHaveLength(0);
    handoffFails = true;
    await send('POST', `/api/v1/review-items/${item.id}/follow-up`, {}, 502);
    handoffFails = false;
    const retried = await send<{ item: ReviewItemView }>('POST', `/api/v1/review-items/${item.id}/follow-up`, {});
    expect(retried.item.followUp).toMatchObject({ state: 'forwarded', attempts: 2 });
    expect(handoffs.at(-1)?.draft).toBeNull();
    expect((await view(r.id)).usage.find((u) => u.metric === 'followUps')?.used).toBe(1);
  });

  it('answers 501 and spends nothing when no handoff is connected', async () => {
    const bare = createServerApp({ engine, settings: createSettingsStore(), liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }), backendNames: ['local'], responsibilities: { service: engine.responsibilities } });
    const { r, item } = await dueItem();
    const res = await bare.request(`/api/v1/review-items/${item.id}/follow-up`, { method: 'POST', headers: HEADERS, body: '{}' });
    expect(res.status).toBe(501);
    expect((await view(r.id)).usage.find((u) => u.metric === 'followUps')?.used).toBe(0);
  });
});

it('keeps monitoring active when prospecting is paused and resumed', async () => {
  const {id,terms} = await propose();
  await act(id, 'accept', { terms: { ...terms, scopes: { ...terms.scopes, actions: [...terms.scopes.actions, 'queue_research'] },
    limits: { ...terms.limits, prospectRunsPerWeek: 1 }, prospecting: { enabled:true, minActiveLeads:5, maxProspects:2, cooldownHours:24, query:'Find dentists in Leeds' } } });
  expect((await act(id,'prospecting/pause')).responsibility).toMatchObject({status:'active',prospectingPaused:true});
  expect((await act(id,'prospecting/resume')).responsibility.prospectingPaused).toBe(false);
  await act(id,'end');
});
