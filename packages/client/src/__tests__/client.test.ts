import { describe, expect, it } from 'vitest';
import {
  create,
  edit,
  newItemId,
  type CommandId,
  type Delta,
  type Instant,
  type Item,
  type ItemVersion,
  type LedgerId,
  type LedgerMessage,
  type LockdownStatus,
  type Outcome,
  type SpaceId,
  type StateVersion,
  type TurnEvent,
} from '@liberty/domain';
import { applyDelta, createMemoryVault, createStore, emptyReplica, overlayItems, type Transport } from '../index';

const nextCommandId = (): CommandId => newItemId() as unknown as CommandId;
const nextLedgerId = (): LedgerId => newItemId() as unknown as LedgerId;

function makeTask(id = newItemId<'task'>(), title = 'Ship Liberty', state: 'todo' | 'doing' | 'done' | 'dropped' = 'todo'): Item<'task'> {
  return {
    id,
    kind: 'task',
    spaceId: null,
    version: 1 as ItemVersion,
    lifecycle: 'live',
    fields: { title, state, size: 'normal', due: null, parent: null },
    body: '',
    labels: {},
    needsReview: false,
  };
}

const refused = async (): Promise<never> => {
  throw new Error('unused');
};
const unusedThreadApi = {
  threads: refused,
  createThread: refused,
  patchThread: refused,
  deleteThread: refused,
  markRead: refused,
  splitThread: refused,
  recall: refused,
  saveDecision: refused,
  deleteDecision: refused,
  keepLines: refused,
  startPlan: (): AsyncIterable<TurnEvent> => ({ [Symbol.asyncIterator]: () => ({ next: refused }) }),
  temporary: () => ({ [Symbol.asyncIterator]: () => ({ next: refused }) }),
} satisfies Partial<Transport>;

describe('packages/client replica & anti-resurrection', () => {
  it('ignores stale/duplicate deltas and applies newer ones', () => {
    const task = makeTask();
    const d1: Delta = { to: 5 as StateVersion, upserts: [{ e: 'item', v: task }], purged: [], reset: false };
    const r1 = applyDelta(emptyReplica(), d1);
    expect(r1.changed).toBe(true);
    expect(r1.replica.confirmedItems.get(task.id)?.fields).toMatchObject({ title: 'Ship Liberty' });

    const stale = applyDelta(r1.replica, { to: 5 as StateVersion, upserts: [], purged: [], reset: false });
    expect(stale.changed).toBe(false);
    expect(stale.replica).toBe(r1.replica);
  });

  it('drops pending ops touching a purged entity so forgotten items cannot resurrect', () => {
    const task = makeTask();
    const r1 = applyDelta(emptyReplica(), {
      to: 1 as StateVersion,
      upserts: [{ e: 'item', v: task }],
      purged: [],
      reset: false,
    }).replica;

    const withPending = {
      ...r1,
      pending: [{ kind: 'change' as const, set: { commandId: nextCommandId(), ops: [edit(task, { state: 'done' })] as const }, settledAt: null }],
    };

    const optimistic = overlayItems(withPending.confirmedItems, withPending.pending);
    expect((optimistic.get(task.id) as Item<'task'>).fields.state).toBe('done');

    const afterPurge = applyDelta(withPending, {
      to: 2 as StateVersion,
      upserts: [],
      purged: [{ e: 'item', id: task.id }],
      reset: false,
    });
    expect(afterPurge.replica.confirmedItems.has(task.id)).toBe(false);
    expect(afterPurge.replica.pending).toHaveLength(0);
    expect(afterPurge.purgedPersistIds).toEqual([task.id]);
  });
});

describe('packages/client LibertyStore', () => {
  it('hydrates from LocalVault, applies optimistic submit, and streams Liber steps', async () => {
    const vault = createMemoryVault();
    const existingTask = makeTask(newItemId<'task'>(), 'Cached offline task');
    await vault.write([{ e: 'item', v: existingTask }], 3 as StateVersion);

    let version = 3;
    const serverItems = new Map([[existingTask.id, existingTask]]);
    const historyRows: LedgerMessage[] = [];

    const transport: Transport = {
      ...unusedThreadApi,
      async changes(since) {
        return {
          to: version as StateVersion,
          upserts: since < version ? [...serverItems.values()].map((v) => ({ e: 'item' as const, v })) : [],
          purged: [],
          reset: false,
        };
      },
      async submit(set): Promise<Outcome> {
        version += 1;
        const op = set.ops[0];
        if (op.op === 'create' && op.kind === 'task') {
          const created = makeTask(op.id, op.fields.title, op.fields.state);
          serverItems.set(created.id, created);
        }
        return {
          kind: 'committed',
          receipt: {
            commandId: set.commandId,
            actor: 'user',
            changes: [{ itemId: op.id, kind: op.kind, op: op.op, changes: [] }],
            at: version as StateVersion,
            undo: 'available',
          },
        };
      },
      async undo() {
        throw new Error('unused');
      },
      async decide() {
        throw new Error('unused');
      },
      async forget() {
        return { alreadyGone: false, erased: [], needsReview: [], cutSessions: [], at: version as StateVersion };
      },
      async resolveReview() {},
      async confirm() {
        return { applied: true };
      },
      async skipConfirm() {
        return { skipped: true, status: 'skipped' as const, alreadyResolved: false };
      },
      async history() {
        return [...historyRows];
      },
      async *say(_stream, input): AsyncIterable<TurnEvent> {
        const userMsg: LedgerMessage = {
          id: nextLedgerId(),
          principal: 'user',
          label: 'user',
          at: '2026-12-08T09:05:00.000Z' as Instant,
          parts: [{ part: 'text', text: input.text }],
          evidence: [],
          interrupted: false,
        };
        const replyMsg: LedgerMessage = {
          id: nextLedgerId(),
          principal: 'assistant',
          label: 'assistant',
          at: '2026-12-08T09:05:01.000Z' as Instant,
          parts: [{ part: 'text', text: 'Keeping today to three things.' }],
          evidence: [],
          interrupted: false,
        };
        historyRows.push(userMsg, replyMsg);
        yield { ev: 'step', id: 's1', label: 'Checked sleep log', status: 'done', source: 'Sleep log' };
        yield { ev: 'step', id: 's2', label: 'Checking today tasks', status: 'running', source: 'Today' };
        yield { ev: 'text', delta: 'Keeping today ' };
        yield { ev: 'text', delta: 'to three things.' };
        yield { ev: 'done', message: replyMsg };
      },
      async *capture(): AsyncIterable<TurnEvent> {},
      async pullCard() {},
      async cleanReset() {
        return 's-new' as never;
      },
      async metric(metric) {
        return { metric, points: [], missingDays: 0 };
      },
      async cards() {
        return [];
      },
      async syncMirror() {
        return { synced: 0, summarized: 0 };
      },
      async lockdownStatus(): Promise<LockdownStatus> {
        return { lock: { state: 'open' }, gauntlet: null, integrity: 'ok', enforcers: [] };
      },
      async lockdownTighten() {
        return 'applied';
      },
      subscribeDeltas() {
        return () => {};
      },
    };

    const store = createStore({ origin: 'http://localhost:4180', vault, transport, autoConnect: false });
    await store.syncNow();

    // Optimistic create shows up immediately before submit settles.
    const createOp = create('task', null as SpaceId | null, {
      title: 'Test live sync',
      state: 'todo',
      size: 'normal',
      due: null,
      parent: null,
    });
    const sub = store.submit(createOp);
    expect(store.get(createOp.id)?.fields.title).toBe('Test live sync');
    const outcome = await sub.settled;
    expect(outcome.kind).toBe('committed');
    expect(store.get(createOp.id)?.fields.title).toBe('Test live sync');

    // Chat channel streams animated steps and final reply.
    const chat = store.chat({ stream: 'companion' });
    const seenSteps: string[] = [];
    for await (const ev of chat.send({ text: 'Plan my morning', via: 'typed' })) {
      if (ev.ev === 'step') seenSteps.push(ev.label);
    }
    expect(seenSteps).toEqual(['Checked sleep log', 'Checking today tasks']);
    expect(chat.activeTurn().running).toBe(false);
    expect(chat.messages().at(-1)?.parts[0]).toEqual({ part: 'text', text: 'Keeping today to three things.' });

    // Stage 5 run + worker tracking + reconnect + steer + stop
    const runEvents: TurnEvent[] = [
      { ev: 'run', runId: 'run-live-1', mode: 'live_turn' },
      { ev: 'worker', workerId: 'w-1', label: 'CompA', status: 'queued' },
      { ev: 'worker', workerId: 'w-1', label: 'CompA', status: 'done', detail: '2 sources', runId: 'child-1' },
      { ev: 'text', delta: 'Done.' },
      {
        ev: 'done',
        message: {
          id: newItemId() as unknown as LedgerId,
          principal: 'assistant',
          label: 'assistant',
          at: new Date().toISOString() as Instant,
          parts: [{ part: 'text', text: 'Done.' }],
          evidence: [],
          interrupted: false,
        },
      },
    ];
    let steered: string | null = null;
    let stoppedRun: string | null = null;
    const replayStore = createStore({
      origin: 'http://localhost:4180',
      vault: createMemoryVault(),
      autoConnect: false,
      transport: {
        ...transport,
        activeRuns: async () => [
          { runId: 'run-live-1', stream: { stream: 'companion' }, status: 'running', lastSeq: 1, subscribers: 0, startedAt: new Date().toISOString() },
        ],
        async *streamRun() {
          for (const e of runEvents) yield e;
        },
        steerRun: async (_id, input) => {
          steered = input.text;
          return { replay: false };
        },
        stopRun: async (id) => {
          stoppedRun = id;
        },
      },
    });
    const replayChat = replayStore.chat({ stream: 'companion' });
    const reconnected: TurnEvent[] = [];
    let activeWorkersDuringStream = 0;
    for await (const ev of replayChat.reconnect!()) {
      reconnected.push(ev);
      if (ev.ev === 'worker') {
        activeWorkersDuringStream = replayChat.activeTurn().workers?.length ?? 0;
        await replayChat.steer!('focus on UK');
        if (ev.status === 'done') replayChat.stop();
      }
    }
    expect(reconnected.some((e) => e.ev === 'run' && e.runId === 'run-live-1')).toBe(true);
    expect(activeWorkersDuringStream).toBe(1);
    expect(steered).toBe('focus on UK');
    expect(stoppedRun).toBe('run-live-1');
    replayStore.dispose();

    store.dispose();
  });
});
