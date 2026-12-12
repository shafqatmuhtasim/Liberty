import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandId, DeviceId, SpaceId } from '@liberty/domain';
import type { AccountConfig, DecisionsAgentPort, DecisionsOwnerPort, LibertyEngine } from '../index';
import { createEngine, mintDeviceAuth } from '../index';
import type { TurnProposalInput } from '../decisions/propose';
import { useEngine } from './harness';

const h = useEngine();
const T0 = new Date('2026-12-12T10:00:00.000Z');
const GM = 'gmail:owner@liberty.test';

const accounts: readonly AccountConfig[] = [
  { id: GM, provider: 'gmail', label: 'Owner Gmail', operations: ['send_message'] },
];

let engine: LibertyEngine;
let owner: DecisionsOwnerPort;
let agent: DecisionsAgentPort;

beforeAll(() => {
  engine = createEngine({ url: h.url, decisions: { accounts: () => accounts, now: () => T0 } }, []);
  owner = engine.decisions.owner(mintDeviceAuth('phone' as DeviceId));
  agent = engine.decisions.agent();
});
afterAll(() => engine.close());

describe('turn-scoped and review-required proposals', () => {
  it('keeps clean standard-risk proposals pending when requireReview is true even with a covering grant', async () => {
    const grant = await owner.createGrant({
      account: GM,
      operation: 'send_message',
      recipients: ['alice@example.com'],
      expiresAt: new Date(T0.getTime() + 7 * 24 * 60 * 60_000).toISOString(),
      note: 'Allow Alice follow-ups',
    });
    expect(grant.kind).toBe('created');

    const base: TurnProposalInput = {
      requestId: `req-${randomUUID()}`,
      account: GM,
      operation: 'send_message',
      payload: { to: ['alice@example.com'], subject: 'Hi', body: 'Hello Alice' },
      reason: 'Draft for review',
      origin: { kind: 'pipeline', taint: 'clean' },
      requireReview: true,
    };
    const res = await agent.propose(base);
    expect(res).toMatchObject({
      kind: 'created',
      decision: { status: 'pending', state: { key: 'needs_decision' }, approval: null },
    });
  });

  it('derives origin stream ref and taint from live turn/session and refuses plan or inactive turns', async () => {
    const spaceId = randomUUID() as SpaceId;
    const chatTicket = await h.say('Draft an email to Sam', { stream: 'space', spaceId });
    const planTicket = await h.user.say({ stream: 'companion' }, { clientMessageId: randomUUID() as CommandId, text: 'Think through email', via: 'typed', mode: 'plan' });
    const endedTicket = await h.say('Old message', { stream: 'companion' });
    await h.q('UPDATE sessions SET ended_at = now() WHERE id = $1', [endedTicket.session]);

    const emailPayload = { to: ['sam@example.com'], subject: 'Update', body: 'Here is the latest update.' };

    const chatInput: TurnProposalInput = {
      requestId: `turn-${chatTicket.turn}:tc-1`,
      account: GM,
      operation: 'send_message',
      payload: emailPayload,
      origin: { kind: 'liber', taint: 'clean', ref: 'stream:{"stream":"companion"}' },
      requireReview: true,
      turn: { turnId: chatTicket.turn, sessionId: chatTicket.session },
    };
    const ok = await agent.propose(chatInput);
    expect(ok).toMatchObject({
      kind: 'created',
      decision: {
        status: 'pending',
        origin: { kind: 'liber', taint: 'tainted', ref: `stream:${JSON.stringify({ stream: 'space', spaceId })}` },
      },
    });

    const planInput: TurnProposalInput = {
      requestId: `turn-${planTicket.turn}:tc-2`,
      account: GM,
      operation: 'send_message',
      payload: emailPayload,
      origin: { kind: 'liber', taint: 'tainted' },
      requireReview: true,
      turn: { turnId: planTicket.turn, sessionId: planTicket.session },
    };
    expect(await agent.propose(planInput)).toMatchObject({ kind: 'refused', why: 'not_allowed' });

    const endedInput: TurnProposalInput = {
      requestId: `turn-${endedTicket.turn}:tc-3`,
      account: GM,
      operation: 'send_message',
      payload: emailPayload,
      origin: { kind: 'liber', taint: 'tainted' },
      requireReview: true,
      turn: { turnId: endedTicket.turn, sessionId: endedTicket.session },
    };
    expect(await agent.propose(endedInput)).toMatchObject({ kind: 'refused', why: 'not_allowed' });

    const missingInput: TurnProposalInput = {
      requestId: `turn-${randomUUID()}:tc-4`,
      account: GM,
      operation: 'send_message',
      payload: emailPayload,
      origin: { kind: 'liber', taint: 'tainted' },
      requireReview: true,
      turn: { turnId: randomUUID(), sessionId: randomUUID() },
    };
    expect(await agent.propose(missingInput)).toMatchObject({ kind: 'refused', why: 'missing' });
  });
});
