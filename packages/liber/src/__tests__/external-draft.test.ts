import { describe, expect, it, vi } from 'vitest';
import type { BackendId, TurnEvent } from '@liberty/domain';
import type { TurnTicket } from '@liberty/engine/ports';
import type { ToolHost } from '../index';
import type { ModelBackend } from '../liber';
import { createLiber } from '../liber';
import { buildSystemPrompt } from '../prompt';
import { fakePort, ticket, world } from './fake-port';

function collect(events: readonly TurnEvent[]) {
  const parts = events.flatMap((e) => (e.ev === 'part' ? [e.part] : []));
  const steps = events.flatMap((e) => (e.ev === 'step' ? [e] : []));
  return { parts, steps };
}

function scriptedBackend(fn: (tools: ToolHost) => Promise<void>, replyText: string): ModelBackend {
  return {
    id: 'fake' as BackendId,
    trainingFree: true,
    available: async () => true,
    async *run(_request, tools) {
      await fn(tools);
      yield { ev: 'text', delta: replyText };
      yield { ev: 'end' };
    },
  };
}

describe('external_action draft tool', () => {
  it('routes external_action drafts to proposeExternalAction and emits external_decision without exposing auth or approval', async () => {
    const spy = vi.fn(async (t, input) => {
      expect(t.mode).toBe('chat');
      expect(input.toolCallId).toBe('tc-mail-1');
      expect(input.draft).toEqual({
        provider: 'gmail',
        operation: 'send_message',
        payload: { to: ['alex@acme.test'], subject: 'Q2 Sync', body: 'Tuesday 2pm works.' },
        reason: 'Follow up with Alex on scheduling',
        evidence: [{ label: 'Meeting thread', url: null, note: null }],
      });
      expect(input.cites).toEqual([{ kind: 'item', id: 'item-1' }]);
      return { kind: 'proposed' as const, id: 'dec-gmail-123', summary: 'Q2 Sync' };
    });

    const backend = scriptedBackend(
      async (tools) => {
        const res = await tools.call(
          'draft',
          {
            kind: 'external_action',
            provider: 'gmail',
            operation: 'send_message',
            payload: { to: ['alex@acme.test'], subject: 'Q2 Sync', body: 'Tuesday 2pm works.' },
            reason: 'Follow up with Alex on scheduling',
            evidence: [{ label: 'Meeting thread' }],
            cites: [{ kind: 'item', id: 'item-1' }],
          },
          'tc-mail-1',
        );
        expect(res).toContain('dec-gmail-123');
      },
      'Prepared your email to Alex — review it before it sends.',
    );

    const w = world();
    const liber = createLiber({
      open: () => fakePort(w, ['user: email Alex about Tuesday 2pm']),
      backends: [backend],
      proposeExternalAction: spy,
    });

    const chatTicket = { ...ticket(), mode: 'chat' as const } as TurnTicket;
    const events: TurnEvent[] = [];
    for await (const ev of liber.respond(chatTicket, new AbortController().signal)) events.push(ev);

    expect(spy).toHaveBeenCalledTimes(1);
    const { parts, steps } = collect(events);
    expect(parts).toContainEqual({ part: 'external_decision', id: 'dec-gmail-123' });
    expect(steps.some((s) => s.label === 'Drafting an approval card' && s.status === 'done')).toBe(true);
  });

  it('refuses external_action drafts in Plan mode without invoking proposer', async () => {
    const spy = vi.fn(async () => ({ kind: 'proposed' as const, id: 'should-not-exist' }));
    let toolOutput = '';
    const backend = scriptedBackend(
      async (tools) => {
        toolOutput = await tools.call(
          'draft',
          {
            kind: 'external_action',
            provider: 'gmail',
            operation: 'send_message',
            payload: { to: ['alex@acme.test'], subject: 'Hi', body: 'Plan mode test' },
          },
          'tc-plan-1',
        );
      },
      'Planned the draft without proposing an external send.',
    );

    const w = world();
    const liber = createLiber({
      open: () => fakePort(w, ['user: plan an email to Alex']),
      backends: [backend],
      proposeExternalAction: spy,
    });

    const planTicket = { ...ticket(), mode: 'plan' as const } as TurnTicket;
    const events: TurnEvent[] = [];
    for await (const ev of liber.respond(planTicket, new AbortController().signal)) events.push(ev);

    expect(spy).not.toHaveBeenCalled();
    expect(toolOutput).toContain('Plan mode');
    expect(collect(events).parts.some((p) => p.part === 'external_decision')).toBe(false);
  });

  it.each(['account','origin','taint','grantId','idempotency_key','operationKey','approved','approval'])('rejects model-supplied %s', async key => {
    const spy = vi.fn(async () => ({ kind: 'proposed' as const, id: 'dec-nope' }));
    let toolOutput = '';
    const backend = scriptedBackend(
      async (tools) => {
        toolOutput = await tools.call(
          'draft',
          {
            kind: 'external_action',
            provider: 'gmail',
            operation: 'send_message',
            payload: { to: ['alex@acme.test'], subject: 'Hi', body: 'Test' },
            [key]: 'forged',
          },
          'tc-bad-1',
        );
      },
      'Could not forge approval.',
    );

    const w = world();
    const liber = createLiber({
      open: () => fakePort(w, ['user: send email']),
      backends: [backend],
      proposeExternalAction: spy,
    });

    const chatTicket = { ...ticket(), mode: 'chat' as const } as TurnTicket;
    const events: TurnEvent[] = [];
    for await (const e of liber.respond(chatTicket, new AbortController().signal)) events.push(e);

    expect(spy).not.toHaveBeenCalled();
    expect(toolOutput).toContain('error:');
    expect(toolOutput).toContain('server-owned');
  });

  it('keeps a skill draft and an external approval working in the same turn', async () => {
    const spy = vi.fn(async () => ({ kind: 'proposed' as const, id: 'dec-both' }));
    const backend = scriptedBackend(
      async (tools) => {
        await tools.call('draft', { intent: { do: 'skill.draft', title: 'Tidy inbox', summary: 'Sort mail.', instructions: 'Group by sender.' } }, 'tc-skill');
        await tools.call('draft', { kind: 'external_action', provider: 'gmail', operation: 'send_message', payload: { to: ['alex@acme.test'], subject: 'Hi', body: 'Hello' } }, 'tc-send');
      },
      'Both are waiting for you.',
    );
    const w = world();
    const liber = createLiber({ open: () => fakePort(w, ['user: make a skill and email Alex']), backends: [backend], proposeExternalAction: spy });

    const events: TurnEvent[] = [];
    for await (const e of liber.respond({ ...ticket(), mode: 'chat' as const } as TurnTicket, new AbortController().signal)) events.push(e);

    const { parts, steps } = collect(events);
    expect(parts.map((p) => p.part)).toEqual(expect.arrayContaining(['skill_draft', 'external_decision']));
    expect(steps.map((s) => s.label)).toEqual(expect.arrayContaining(['Drafting a skill', 'Drafting an approval card']));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('documents external_action and skill drafts in the static system prompt', () => {
    expect(buildSystemPrompt()).toContain('external_action');
    expect(buildSystemPrompt()).toContain('skill.draft');
  });
});
