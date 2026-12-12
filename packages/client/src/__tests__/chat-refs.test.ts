import { describe, expect, it } from 'vitest';
import type { DeviceId } from '@liberty/domain';
import { createHttpTransport, createMemoryVault, createStore } from '../index';

describe('@ refs and /skill through the client', () => {
  it('sends them with the message, and sends neither when there are none', async () => {
    const sent: { input: Record<string, unknown> }[] = [];
    const fetchFn = async (_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as { input: Record<string, unknown> });
      return new Response('', { headers: { 'content-type': 'text/event-stream' } });
    };
    const transport = createHttpTransport({ origin: 'http://liberty.test', deviceId: 'test' as DeviceId, fetchFn });
    const store = createStore({ origin: 'http://liberty.test', vault: createMemoryVault(), transport: { ...transport, history: async () => [] }, autoConnect: false });
    const chat = store.chat({ stream: 'companion' });
    const refs = [{ kind: 'artifact', id: 'a1', label: 'Pricing' }] as const;

    for await (const ev of chat.send({ text: 'use this', via: 'typed', refs, skillId: 'weekly-review' })) expect(ev).toBeDefined();
    for await (const ev of chat.send({ text: 'plain', via: 'typed' })) expect(ev).toBeDefined();

    expect(sent[0]?.input).toMatchObject({ text: 'use this', refs, skillId: 'weekly-review' });
    expect(Object.keys(sent[1]!.input).sort()).toEqual(['clientMessageId', 'text', 'via']);
    store.dispose();
  });
});
