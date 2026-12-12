import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { CommandId, DeviceId, SpaceId } from '@liberty/domain';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, migrate, mintDeviceAuth } from '@liberty/engine';
import { createChatProposer, createDecisionAccounts, createDecisionService, type ChatProposer, type DecisionService } from '../decisions';
import type { EffectRequest, EffectResult, Integrations } from '../integrations';
import { ensureDatabase } from '../pg-local';

const GMAIL = 'gmail:owner@liberty.test';

/** The provider side, under the test's control. No message leaves this process. */
const sent: EffectRequest[] = [];
const integrations = {
  capabilities: () => [
    { provider: 'gmail', configured: true, operations: ['send_message', 'create_draft'] },
    { provider: 'discord', configured: true, operations: ['post_message'] },
  ],
  accountOf: async (provider: string) => (provider === 'gmail' ? GMAIL : 'discord:bot-1'),
  dispatch: (request: EffectRequest): Promise<EffectResult> => {
    sent.push(request);
    return Promise.resolve({ status: 'done', receipt: { provider: 'gmail', operation: request.operation, id: 'message-1', account: GMAIL, detail: {} } });
  },
  reconcile: () => Promise.resolve({ status: 'unknown', message: 'nothing found', retrySafe: false }),
  lookup: async () => 'new',
  read: async () => {
    throw new Error('unexpected read');
  },
} as unknown as Integrations;

let engine: LibertyEngine;
let service: DecisionService;
let propose: ChatProposer;

beforeAll(async () => {
  const shared = new URL(inject('databaseUrl'));
  const url = await ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_chat_decisions_test');
  await migrate({ url });
  const accounts = createDecisionAccounts(integrations, { getConnectorSecret: () => '' });
  engine = createEngine({ url, decisions: { accounts: () => accounts.accounts() } }, []);
  service = createDecisionService({ engine, integrations, accounts, quietMs: 0 });
  propose = createChatProposer({ decisions: service, accounts });
});
afterAll(() => engine?.close());
beforeEach(() => {
  sent.length = 0;
});

const owner = () => mintDeviceAuth('phone' as DeviceId);
const turn = (mode?: 'plan') => {
  const spaceId = randomUUID() as SpaceId;
  return engine
    .user(owner())
    .say({ stream: 'space', spaceId }, { clientMessageId: randomUUID() as CommandId, text: 'Email Sam the update', via: 'typed', ...(mode ? { mode } : {}) })
    .then((ticket) => ({ ticket, ref: `stream:${JSON.stringify({ stream: 'space', spaceId })}` }));
};
const email = { operation: 'send_message', payload: { to: ['sam@example.test'], subject: 'Update', body: 'The latest.' } };

describe('a request drafted in chat', () => {
  it('waits for the owner even under a standing grant, remembers where it came from and sends once when allowed', async () => {
    await propose((await turn()).ticket, { toolCallId: 'warm-up', draft: email, cites: [] });
    const grant = await service.createGrant(owner(), {
      account: GMAIL,
      operation: 'send_message',
      recipients: ['sam@example.test'],
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      note: 'Follow-ups',
    });
    expect(grant.kind).toBe('created');

    const { ticket, ref } = await turn();
    const outcome = await propose(ticket, { toolCallId: 'call-1', draft: email, cites: [] });
    if (outcome.kind !== 'proposed') throw new Error(outcome.why);
    const view = await service.get(owner(), outcome.id);
    expect(view).toMatchObject({ status: 'pending', approval: null, origin: { kind: 'liber', taint: 'tainted', ref } });
    await service.tick();
    expect(sent).toHaveLength(0);

    await service.approve(owner(), outcome.id, view!.hash);
    await Promise.all([service.tick(), service.tick()]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ operation: 'send_message', payload: { to: ['sam@example.test'], subject: 'Update' } });
  });

  it('returns the same card when the backend repeats the tool call', async () => {
    const { ticket } = await turn();
    const first = await propose(ticket, { toolCallId: 'call-2', draft: email, cites: [] });
    const again = await propose(ticket, { toolCallId: 'call-2', draft: email, cites: [] });
    expect(first).toMatchObject({ kind: 'proposed', replayed: false });
    expect(again).toMatchObject({ kind: 'proposed', replayed: true, id: (first as { id: string }).id });
    expect(sent).toHaveLength(0);
  });

  it('refuses in Plan mode, without a connected account, and for a reply that has ended', async () => {
    const plan = await turn('plan');
    expect(await propose(plan.ticket, { toolCallId: 'p', draft: email, cites: [] })).toMatchObject({ kind: 'refused', why: expect.stringContaining('Plan mode') });

    const { ticket } = await turn();
    const unknown = await propose(ticket, { toolCallId: 'g', draft: { operation: 'create_issue', payload: { repo: 'a/b', title: 'x' } }, cites: [] });
    expect(unknown).toMatchObject({ kind: 'refused', why: expect.stringContaining('connect') });
    const stray = await propose({ ...ticket, turn: randomUUID() as typeof ticket.turn }, { toolCallId: 's', draft: email, cites: [] });
    expect(stray.kind).toBe('refused');
    const missing = await propose(ticket, { toolCallId: 'm', draft: { operation: 'send_message', payload: { subject: 'No one' } }, cites: [] });
    expect(missing.kind).toBe('refused');
    expect(sent).toHaveLength(0);
  });
});
