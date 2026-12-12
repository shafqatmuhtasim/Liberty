import { describe, expect, it } from 'vitest';
import {
  serializeChatDocument,
  type DeviceId,
  type Instant,
  type LedgerId,
  type LedgerMessage,
  type PresetId,
  type ReplyPart,
} from '@liberty/domain';
import { createHttpTransport, createMemoryVault, createStore } from '../index';

describe('@ refs, /skill, inline mentions, plan jobs, and confirms through the client', () => {
  it('sends refs, skillId, and inline mentions while populating optimistic inline on the user bubble', async () => {
    const sent: { input: Record<string, unknown> }[] = [];
    const snapshotsDuringFetch: (readonly LedgerMessage[])[] = [];
    let readMessages: (() => readonly LedgerMessage[]) | null = null;

    const fetchFn = async (_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as { input: Record<string, unknown> });
      if (readMessages) snapshotsDuringFetch.push([...readMessages()]);
      return new Response('', { headers: { 'content-type': 'text/event-stream' } });
    };
    const transport = createHttpTransport({ origin: 'http://liberty.test', deviceId: 'test' as DeviceId, fetchFn });
    const store = createStore({
      origin: 'http://liberty.test',
      vault: createMemoryVault(),
      transport: { ...transport, history: async () => [] },
      autoConnect: false,
    });
    const chat = store.chat({ stream: 'companion' });
    readMessages = () => chat.messages();

    const serialized = serializeChatDocument([
      { kind: 'skill', id: 'weekly-review', label: 'Weekly Review' },
      { kind: 'text', text: ' check ' },
      { kind: 'ref', ref: { kind: 'artifact', id: 'a1', label: 'Pricing' } },
    ]);

    for await (const ev of chat.send({
      text: serialized.text,
      via: 'typed',
      refs: serialized.refs,
      skillId: serialized.skillId,
      inline: serialized.inline,
    })) {
      expect(ev).toBeDefined();
    }

    expect(snapshotsDuringFetch[0]?.[0]?.parts[0]).toEqual({
      part: 'text',
      text: serialized.text,
      inline: serialized.inline,
    });

    for await (const ev of chat.send({ text: 'plain', via: 'typed' })) expect(ev).toBeDefined();

    expect(sent[0]?.input).toMatchObject({
      text: serialized.text,
      refs: serialized.refs,
      skillId: 'weekly-review',
      inline: serialized.inline,
    });
    expect(Object.keys(sent[1]!.input).sort()).toEqual(['clientMessageId', 'text', 'via']);
    store.dispose();
  });

  it('invokes onJobStarted when startPlan returns a started background job and updates confirm state', async () => {
    const calls: { url: string; body?: Record<string, unknown> }[] = [];
    const planLedgerId = '00000000-0000-4000-8000-000000000010' as LedgerId;
    const confirmLedgerId = '00000000-0000-4000-8000-000000000020' as LedgerId;

    const confirmIntent = {
      do: 'lock.tighten',
      edits: [
        {
          edit: 'lock.start',
          preset: 'focus' as PresetId,
          until: '2026-12-12T10:15:00.000Z' as Instant,
          why: 'focus block',
        },
      ],
    } as const;
    const confirmPart: ReplyPart = {
      part: 'confirm',
      intent: confirmIntent,
    };
    const seededHistory: LedgerMessage[] = [
      {
        id: confirmLedgerId,
        principal: 'assistant',
        label: 'assistant',
        at: '2026-12-12T10:00:00.000Z' as Instant,
        parts: [confirmPart],
        evidence: [],
        interrupted: false,
      },
    ];

    const fetchFn = async (url: unknown, init?: RequestInit) => {
      const urlStr = String(url);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url: urlStr, body });
      if (urlStr.endsWith('/api/v1/chat/start')) {
        return new Response(JSON.stringify({ started: true, job: 'job-plan-123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.endsWith('/api/v1/confirm/skip')) {
        return new Response(JSON.stringify({ skipped: true, status: 'skipped', alreadyResolved: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.endsWith('/api/v1/confirm')) {
        return new Response(JSON.stringify({ applied: true, status: 'confirmed', alreadyResolved: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.includes('/api/v1/changes')) {
        return new Response(JSON.stringify({ changes: [], cursor: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('', { headers: { 'content-type': 'text/event-stream' } });
    };

    const transport = createHttpTransport({ origin: 'http://liberty.test', deviceId: 'test' as DeviceId, fetchFn });
    const store = createStore({
      origin: 'http://liberty.test',
      vault: createMemoryVault(),
      transport: { ...transport, history: async () => seededHistory },
      autoConnect: false,
    });
    const chat = store.chat({ stream: 'companion' });
    await chat.reload();

    const startedJobs: string[] = [];
    for await (const ev of chat.start(planLedgerId, undefined, undefined, (jobId) => startedJobs.push(jobId))) {
      expect(ev).toBeDefined();
    }
    expect(startedJobs).toEqual(['job-plan-123']);

    const skipRes = await store.skipConfirm({ ledgerId: confirmLedgerId, partIndex: 0 }, 'Dismissed by owner');
    expect(skipRes).toMatchObject({ skipped: true, status: 'skipped', alreadyResolved: false });
    expect(chat.messages()[0]?.parts[0]).toMatchObject({
      part: 'confirm',
      status: 'skipped',
      summary: 'Dismissed by owner',
    });

    const confirmRes = await store.confirm(confirmIntent, { ledgerId: confirmLedgerId, partIndex: 0 }, 'Locked for 15m');
    expect(confirmRes).toMatchObject({ applied: true, status: 'confirmed', alreadyResolved: false });
    expect(chat.messages()[0]?.parts[0]).toMatchObject({
      part: 'confirm',
      status: 'confirmed',
      summary: 'Locked for 15m',
    });

    expect(calls.map((c) => c.url).filter((u) => !u.includes('/api/v1/changes'))).toEqual([
      'http://liberty.test/api/v1/chat/start',
      'http://liberty.test/api/v1/confirm/skip',
      'http://liberty.test/api/v1/confirm',
    ]);
    store.dispose();
  });
});
