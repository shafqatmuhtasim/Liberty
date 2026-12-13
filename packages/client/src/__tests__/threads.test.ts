import { describe, expect, it } from 'vitest';
import type {
  Delta,
  Instant,
  LedgerId,
  LedgerMessage,
  StateVersion,
  TemporaryEvent,
  TemporaryLine,
  ThreadSummary,
  TurnEvent,
} from '@liberty/domain';
import { newItemId } from '@liberty/domain';
import { applyDelta, createMemoryVault, createStore, createTemporaryChat, emptyReplica, recentLines, sortThreads, type Transport } from '../index';

const at = (n: number) => new Date(Date.UTC(2026, 11, 12, 8, n)).toISOString() as Instant;
const ledger = () => newItemId() as unknown as LedgerId;

function summary(key: string, over: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    key,
    stream: key === 'companion' ? { stream: 'companion' } : { stream: 'thread', threadId: key.slice(7) as never, spaceId: null },
    kind: key === 'companion' ? 'main' : 'thread',
    title: null,
    spaceId: null,
    pinned: false,
    archived: false,
    origin: 'new',
    parentKey: null,
    originLedgerId: null,
    createdAt: at(0),
    lastAt: null,
    unread: 0,
    firstUnread: null,
    ...over,
  };
}

const delta = (to: number, over: Partial<Delta> = {}): Delta => ({ to: to as StateVersion, upserts: [], purged: [], reset: false, ...over });

describe('thread registry in the replica', () => {
  it('upserts and purges threads, passes refresh keys on, and never offers them to the vault', () => {
    const t = summary('thread:a', { title: 'Pricing' });
    const first = applyDelta(emptyReplica(), delta(1, { upserts: [{ e: 'thread', v: t }], refresh: ['thread:a'] }));
    expect(first.replica.threads.get('thread:a')?.title).toBe('Pricing');
    expect(first.persistWrites).toEqual([]);
    expect(first.refreshStreams).toEqual(['thread:a']);

    const gone = applyDelta(first.replica, delta(2, { purged: [{ e: 'thread', id: 'thread:a' }] }));
    expect(gone.replica.threads.size).toBe(0);
    expect(gone.purgedPersistIds).toEqual([]);

    const reset = applyDelta(first.replica, delta(3, { reset: true }));
    expect(reset.replica.threads.size).toBe(0);
  });

  it('orders Main chat, then pinned, then the most recent', () => {
    const order = sortThreads([
      summary('thread:old', { lastAt: at(1) }),
      summary('thread:new', { lastAt: at(9) }),
      summary('thread:pin', { pinned: true, lastAt: at(0) }),
      summary('companion'),
    ]).map((x) => x.key);
    expect(order).toEqual(['companion', 'thread:pin', 'thread:new', 'thread:old']);
  });
});

const refused = async (): Promise<never> => {
  throw new Error('unused');
};
const empty = <T,>(): AsyncIterable<T> => ({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) });

/** A transport that answers only what a test gives it. Anything else fails loudly. */
function fake(over: Partial<Transport>): Transport {
  const base: Partial<Transport> = {
    changes: async () => delta(0),
    lockdownStatus: async () => 'pc_offline',
    cards: async () => [],
    subscribeDeltas: () => () => {},
    startPlan: () => empty<TurnEvent>(),
  };
  return new Proxy({ ...base, ...over }, { get: (target, key) => (target as Record<string | symbol, unknown>)[key] ?? refused }) as Transport;
}

const message = (text: string): LedgerMessage => ({
  id: ledger(),
  principal: 'assistant',
  label: 'assistant',
  at: at(5),
  parts: [{ part: 'text', text }],
  evidence: [],
  interrupted: false,
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the store and conversations', () => {
  it('loads the registry once and keeps what the server says', async () => {
    let asked = 0;
    const transport = fake({ threads: async () => (asked++, [summary('companion'), summary('thread:a', { title: 'A', lastAt: at(2) })]) });
    const store = createStore({ origin: 'http://x', transport, vault: createMemoryVault(), autoConnect: true });
    await settle();
    await settle();
    expect(asked).toBe(1);
    expect(store.threads().map((x) => x.key)).toEqual(['companion', 'thread:a']);
    store.dispose();
  });

  it('reloads only a conversation that is open when another device answers in it', async () => {
    let calls = 0;
    const rows: LedgerMessage[] = [message('first')];
    let delivered: ((d: Delta) => void) | null = null;
    const transport = fake({
      history: async () => (calls++, [...rows]),
      subscribeDeltas: (_since, onDelta) => ((delivered = onDelta), () => {}),
    });
    const store = createStore({ origin: 'http://x', transport, vault: createMemoryVault() });
    await settle();
    await settle();
    const open = store.chat({ stream: 'companion' });
    await open.loadOlder();
    expect(open.messages()).toHaveLength(1);

    rows.push(message('from the other device'));
    delivered!(delta(7, { refresh: ['companion', 'thread:never-opened'] }));
    await settle();
    expect(open.messages().map((m) => (m.parts[0] as { text: string }).text)).toEqual(['first', 'from the other device']);
    expect(calls).toBe(2);
    store.dispose();
  });

  it('retries a message under the same id so the server counts it once', async () => {
    const seen: string[] = [];
    const transport = fake({
      history: async () => [],
      say: (_stream, input) => (seen.push(input.clientMessageId), empty<TurnEvent>()),
    });
    const store = createStore({ origin: 'http://x', transport, vault: createMemoryVault(), autoConnect: false });
    const chat = store.chat({ stream: 'companion' });
    const id = newItemId() as never;
    for (const attempt of [1, 2]) {
      for await (const _ of chat.send({ text: `hi ${String(attempt)}`, via: 'typed', clientMessageId: id })) void _;
    }
    expect(seen).toEqual([id, id]);
  });

  it('creates a thread with a client-chosen id and shows it before the next sync', async () => {
    let sent: { id: string; title: string } | null = null;
    const transport = fake({ createThread: async (t) => ((sent = t), summary(`thread:${t.id}`, { title: t.title })) });
    const store = createStore({ origin: 'http://x', transport, vault: createMemoryVault(), autoConnect: false });
    const made = await store.createThread('Pricing');
    expect(sent!.title).toBe('Pricing');
    expect(made.key).toBe(`thread:${sent!.id}`);
    expect(store.threads().map((x) => x.key)).toContain(made.key);
  });

  it('aborts an in-flight turn when stop() is called without throwing', async () => {
    let seenSignal: AbortSignal | undefined;
    let releaseStream: () => void = () => {};
    const transport = fake({
      history: async () => [],
      say: async function* (_stream, _input, signal) {
        seenSignal = signal;
        yield { ev: 'text', delta: 'Partial' };
        await new Promise<void>((resolve) => {
          releaseStream = resolve;
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
      },
    });
    const store = createStore({ origin: 'http://x', transport, vault: createMemoryVault(), autoConnect: false });
    const chat = store.chat({ stream: 'companion' });
    const received: TurnEvent[] = [];

    const run = (async () => {
      for await (const ev of chat.send({ text: 'hello', via: 'typed' })) {
        received.push(ev);
      }
    })();

    await settle();
    expect(chat.activeTurn().running).toBe(true);
    chat.stop();
    expect(seenSignal?.aborted).toBe(true);
    expect(chat.activeTurn().running).toBe(false);
    releaseStream();
    await run;

    expect(received).toEqual([
      { ev: 'text', delta: 'Partial' },
      { ev: 'interrupted', why: 'cancelled' },
    ]);
    expect(chat.activeTurn().running).toBe(false);
    store.dispose();
  });
});

describe('temporary chat', () => {
  const reply = (...text: string[]): Pick<Transport, 'temporary'> => ({
    temporary: async function* (): AsyncIterable<TemporaryEvent> {
      for (const delta of text) yield { ev: 'text', delta };
      yield { ev: 'done' };
    },
  });

  it('keeps the exchange in memory only and sends the lines so far with each ask', async () => {
    const sent: TemporaryLine[][] = [];
    const chat = createTemporaryChat({
      temporary: async function* (lines): AsyncIterable<TemporaryEvent> {
        sent.push([...lines]);
        yield { ev: 'text', delta: 'sure' };
        yield { ev: 'done' };
      },
    });
    await chat.send('first');
    await chat.send('second');
    expect(chat.state().lines.map((l) => `${l.role}:${l.text}`)).toEqual(['user:first', 'assistant:sure', 'user:second', 'assistant:sure']);
    expect(sent[1]).toHaveLength(3);
  });

  it('drops every line on close and ignores anything after', async () => {
    const chat = createTemporaryChat(reply('x'));
    await chat.send('a unique phrase');
    chat.close();
    expect(chat.state()).toMatchObject({ lines: [], streaming: '', closed: true });
    await chat.send('more');
    expect(chat.state().lines).toEqual([]);
  });

  it('marks a reply that did not finish as failed, keeps the owner’s line, and retries', async () => {
    let first = true;
    const chat = createTemporaryChat({
      temporary: async function* (): AsyncIterable<TemporaryEvent> {
        yield { ev: 'text', delta: 'half' };
        if (first) {
          first = false;
          yield { ev: 'interrupted', why: 'backend_lost' };
          return;
        }
        yield { ev: 'done' };
      },
    });
    await chat.send('hello');
    expect(chat.state()).toMatchObject({ failed: true, running: false });
    expect(chat.state().lines).toEqual([{ role: 'user', text: 'hello' }]);
    await chat.retry();
    expect(chat.state()).toMatchObject({ failed: false });
    expect(chat.state().lines.at(-1)).toEqual({ role: 'assistant', text: 'half' });
  });

  it('never reaches the server history, the registry or the vault, and a store close drops it', async () => {
    const touched: string[] = [];
    const transport = fake({
      ...reply('ok'),
      history: async () => (touched.push('history'), []),
      threads: async () => (touched.push('threads'), []),
    });
    const vault = createMemoryVault();
    const store = createStore({ origin: 'http://x', transport, vault, autoConnect: false });
    const chat = store.openTemporary();
    await chat.send('zephyr-unique-phrase');
    expect(touched).toEqual([]);
    store.dispose();
    expect(chat.state().closed).toBe(true);
    expect(JSON.stringify(await vault.readAll())).not.toContain('zephyr');
  });

  it('windows a long chat to what the server accepts, keeping the newest lines', () => {
    const lines: TemporaryLine[] = Array.from({ length: 90 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `line ${String(i)}` }));
    const kept = recentLines(lines);
    expect(kept).toHaveLength(40);
    expect(kept.at(-1)?.text).toBe('line 89');
    const huge: TemporaryLine[] = [{ role: 'user', text: 'a'.repeat(20_000) }, { role: 'assistant', text: 'b'.repeat(20_000) }, { role: 'user', text: 'tail' }];
    expect(recentLines(huge).map((l) => l.text.length)).toEqual([20_000, 4]);
  });
});
