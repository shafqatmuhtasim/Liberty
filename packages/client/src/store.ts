import type {
  AnyItem,
  AnyOp,
  CardId,
  CardMeta,
  CardView,
  ChangeSet,
  CommandId,
  ConfirmDisposition,
  ConfirmRef,
  Confirmable,
  Decision,
  DecisionDraft,
  DecisionRecord,
  Delta,
  DeviceId,
  ForgetReport,
  ForgetTarget,
  Instant,
  Item,
  ItemId,
  ItemReader,
  KindName,
  LedgerId,
  LedgerMessage,
  LockdownBridge,
  LockdownStatus,
  MetricName,
  MetricSeries,
  NewThread,
  NonEmpty,
  Outcome,
  Proposal,
  ProposalId,
  Receipt,
  RecallHit,
  Rejection,
  ReplyPart,
  SpaceId,
  SplitRequest,
  StreamRef,
  SyncStatus,
  Taint,
  ThreadId,
  ThreadPatch,
  ThreadSummary,
  TighteningEdit,
  TurnEvent,
  UserInput,
  WorkerStatus,
} from '@liberty/domain';
import { newItemId } from '@liberty/domain';
import { applyDelta, emptyReplica, hydrateReplica, overlayItems, type PendingChange, type Replica } from './replica';
import { createTemporaryChat, type TemporaryChat } from './temporary';
import {
  createHttpTransport,
  type ConfirmOutcome,
  type DraftHandler,
  type FetchLike,
  type JobStartedHandler,
  type SkipConfirmResult,
  type Transport,
  type ViewContext,
} from './transport';
import { createIndexedDbVault, type LocalVault } from './vault';

const newCommandId = (): CommandId => newItemId() as unknown as CommandId;
const newThreadId = (): ThreadId => newItemId() as unknown as ThreadId;

export interface ActiveStep {
  readonly id: string;
  readonly label: string;
  readonly status: 'running' | 'done' | 'error';
  readonly source?: string;
  readonly detail?: string;
}

export interface ActiveWorker {
  readonly workerId: string;
  readonly label: string;
  readonly status: WorkerStatus;
  readonly detail?: string;
  readonly runId?: string;
}

export interface ActiveTurnState {
  readonly running: boolean;
  readonly steps: readonly ActiveStep[];
  readonly streamingText: string;
  readonly runId?: string | null;
  readonly workers?: readonly ActiveWorker[];
}

export interface Submission {
  readonly commandId: CommandId;
  readonly settled: Promise<Outcome>;
}

export interface ChatChannel {
  readonly stream: StreamRef;
  messages(): readonly LedgerMessage[];
  activeTurn(): ActiveTurnState;
  loadOlder(): Promise<void>;
  /**
   * Pass `clientMessageId` to retry a message under the same id, so the server counts it once. `refs` and `skillId`
   * go with the message as written: the server resolves them, and a skill that is off or unreviewed fails the send.
   */
  send(input: Omit<UserInput, 'clientMessageId'> & { readonly clientMessageId?: CommandId }, context?: ViewContext): AsyncIterable<TurnEvent>;
  /** Presses Start on a plan Liber wrote here. Streams nothing when the plan was already started, from any device. */
  start(plan: LedgerId, context?: ViewContext, openDraft?: DraftHandler, onJobStarted?: JobStartedHandler): AsyncIterable<TurnEvent>;
  /** Loads the latest messages again, such as after another device answered. */
  reload(): Promise<void>;
  pull(card: CardId): Promise<void>;
  capture(material: { readonly text: string; readonly url: string | null }): AsyncIterable<TurnEvent>;
  stop(): void;
  steer?(text: string): Promise<void>;
  reconnect?(): AsyncIterable<TurnEvent>;
  cleanReset(): Promise<void>;
  taint(): Taint;
}

export interface LibertyStore extends ItemReader {
  subscribe(listener: () => void): () => void;
  proposals(): readonly Proposal[];
  receipts(): readonly Receipt[];
  cards(spaceId?: SpaceId): readonly CardMeta[];
  /** RAM-only hydrated card views (sender, subject, summary as ExternalText). Never written to IndexedDB. */
  cardViews(spaceId?: SpaceId): readonly CardView[];
  syncMirror(): Promise<{ readonly synced: number; readonly summarized: number }>;
  status(): SyncStatus;
  lockdownState(): LockdownStatus | 'pc_offline';
  submit(...ops: NonEmpty<AnyOp>): Submission;
  undo(commandId: CommandId, only?: ItemId): Submission;
  decide(proposal: ProposalId, decision: Decision): Submission;
  forget(target: ForgetTarget): Promise<ForgetReport>;
  resolveReview(item: ItemId, choice: 'keep' | 'delete'): Promise<void>;
  confirm(intent: Confirmable, confirmRef?: ConfirmRef, summary?: string): Promise<ConfirmOutcome | Rejection>;
  skipConfirm(confirmRef?: ConfirmRef, summary?: string): Promise<SkipConfirmResult>;
  chat(stream: StreamRef): ChatChannel;
  /** Every conversation, pinned first and then most recently active. Main chat is always there. */
  threads(): readonly ThreadSummary[];
  thread(key: string): ThreadSummary | undefined;
  createThread(title: string, spaceId?: SpaceId | null): Promise<ThreadSummary>;
  patchThread(key: string, patch: ThreadPatch): Promise<ThreadSummary>;
  deleteThread(key: string): Promise<void>;
  /** Moves this device's read mark forward to a message. */
  markRead(key: string, through: LedgerId): Promise<void>;
  /** A new thread from chosen messages (or up to one), with a link back to where it came from. */
  splitThread(request: Omit<SplitRequest, 'id'>): Promise<ThreadSummary>;
  recall(query: string, scope?: StreamRef | null): Promise<readonly RecallHit[]>;
  saveDecision(draft: Omit<DecisionDraft, 'id'>): Promise<DecisionRecord>;
  deleteDecision(id: string): Promise<void>;
  /** Opens a chat that exists only in memory. Close it when the sheet closes. */
  openTemporary(): TemporaryChat;
  /** Keeps exactly these lines from a temporary chat in a conversation the owner chose. */
  keepLines(stream: StreamRef, lines: readonly string[]): Promise<void>;
  metric(metric: MetricName, days: number): Promise<MetricSeries>;
  syncNow(): Promise<void>;
  dispose(): void;
  readonly lockdown: LockdownBridge;
}

export interface CreateStoreOptions {
  readonly origin: string;
  readonly deviceId?: DeviceId;
  readonly shellBridge?: boolean;
  readonly vault?: LocalVault;
  readonly transport?: Transport;
  readonly token?: string;
  readonly fetchFn?: FetchLike;
  readonly autoConnect?: boolean;
}

function streamKey(stream: StreamRef): string {
  switch (stream.stream) {
    case 'companion':
      return 'companion';
    case 'space':
      return `space:${stream.spaceId}`;
    case 'thread':
      return `thread:${stream.threadId}`;
  }
}

const stamp = (value: string | null): number => (value === null ? 0 : Date.parse(value));

/** Main chat first, then pinned, then whatever moved last. A stable order, so a list does not jump while it is being read. */
export function sortThreads(threads: Iterable<ThreadSummary>): readonly ThreadSummary[] {
  const rank = (t: ThreadSummary) => (t.kind === 'main' ? 2 : t.pinned ? 1 : 0);
  return [...threads].sort(
    (a, b) =>
      rank(b) - rank(a) ||
      stamp(b.lastAt ?? b.createdAt) - stamp(a.lastAt ?? a.createdAt) ||
      a.key.localeCompare(b.key),
  );
}

interface InternalChatState {
  messages: LedgerMessage[];
  loaded: boolean;
  taint: Taint;
  activeTurn: ActiveTurnState;
}

const IDLE_TURN: ActiveTurnState = { running: false, steps: [], streamingText: '' };

export function createStore(options: CreateStoreOptions): LibertyStore {
  const deviceId = options.deviceId ?? ('web-local' as DeviceId);
  const vault = options.vault ?? createIndexedDbVault();
  const transport =
    options.transport ??
    createHttpTransport({
      origin: options.origin,
      deviceId,
      ...(options.token ? { token: options.token } : {}),
      fetchFn: options.fetchFn,
    });

  let replica: Replica = emptyReplica();
  let link: SyncStatus['link'] = 'catching_up';
  let lockdownCache: LockdownStatus | 'pc_offline' = {
    lock: { state: 'open' },
    gauntlet: null,
    integrity: 'ok',
    enforcers: [],
  };

  // Cached derived views for React useSyncExternalStore referential stability.
  let viewItems: ReadonlyMap<ItemId, AnyItem> = replica.confirmedItems;
  let cachedProposals: readonly Proposal[] = [];
  let cachedReceipts: readonly Receipt[] = [];
  let cachedCards: readonly CardMeta[] = [];
  let cachedCardViews: readonly CardView[] = [];
  let cachedThreads: readonly ThreadSummary[] = [];
  const reloaders = new Map<string, () => Promise<void>>();
  const temporaries = new Set<TemporaryChat>();
  const cardViewBySpaceCache = new Map<string, readonly CardView[]>();
  let cachedStatus: SyncStatus = { link, unsent: 0, at: replica.at };
  const listCache = new Map<string, readonly unknown[]>();

  const listeners = new Set<() => void>();
  const chats = new Map<string, InternalChatState>();
  const chatHandles = new Map<string, ChatChannel>();
  let stopEvents: (() => void) | null = null;
  let disposed = false;

  const rebuildCaches = () => {
    viewItems = overlayItems(replica.confirmedItems, replica.pending);
    cachedProposals = [...replica.proposals.values()].filter((p) => p.status === 'pending');
    cachedReceipts = [...replica.receipts.values()].sort((a, b) => b.at - a.at);
    cachedCards = [...replica.confirmedCards.values()];
    cachedThreads = sortThreads(replica.threads.values());
    cardViewBySpaceCache.clear();
    cachedStatus = { link, unsent: replica.pending.length, at: replica.at };
    listCache.clear();
  };

  const refreshCardViews = async () => {
    try {
      const next = await transport.cards();
      cachedCardViews = next;
      emit();
    } catch {
      // Offline: keep existing RAM views or empty; CardMeta stays available from IndexedDB.
    }
  };

  const emit = () => {
    rebuildCaches();
    for (const listener of listeners) listener();
  };

  const ingestDelta = (delta: Delta) => {
    const res = applyDelta(replica, delta);
    if (!res.changed) return;
    replica = res.replica;
    if (res.purgedLedgerIds.length > 0) {
      const dead = new Set(res.purgedLedgerIds);
      for (const state of chats.values()) {
        state.messages = state.messages.filter((m) => !dead.has(m.id));
      }
    }
    if (res.persistWrites.length > 0) {
      void vault.write(res.persistWrites, delta.to).catch(() => {});
    }
    if (res.purgedPersistIds.length > 0) {
      const dead = new Set(res.purgedPersistIds);
      cachedCardViews = cachedCardViews.filter((c) => !dead.has(c.id));
      void vault.purge(res.purgedPersistIds, delta.to).catch(() => {});
    }
    reloadMoved(res.refreshStreams);
    const cardTouched = delta.reset || delta.upserts.some((u) => u.e === 'card') || delta.purged.some((p) => p.e === 'card');
    emit();
    if (cardTouched) {
      void refreshCardViews();
    }
  };

  /** A conversation another device (or the background) added to is reloaded if this device has it open and is not mid-turn in it. */
  const reloadMoved = (keys: readonly string[]) => {
    for (const key of keys) {
      if (chats.get(key)?.activeTurn.running) continue;
      void reloaders.get(key)?.().catch(() => {});
    }
  };

  const remember = (thread: ThreadSummary) => {
    replica = { ...replica, threads: new Map(replica.threads).set(thread.key, thread) };
    emit();
    return thread;
  };

  /** The first call also tells the server this device exists, so what arrives after it counts as unread here. */
  const loadThreads = async () => {
    try {
      const all = await transport.threads();
      const next = new Map(replica.threads);
      for (const thread of all) next.set(thread.key, thread);
      replica = { ...replica, threads: next };
      emit();
    } catch {
      // Offline: the registry fills in from the change feed once the link is back.
    }
  };

  const refreshLockdown = async () => {
    const next = await transport.lockdownStatus();
    lockdownCache = next;
    emit();
    return next;
  };

  const syncNow = async () => {
    try {
      const delta = await transport.changes(replica.at);
      link = 'live';
      ingestDelta(delta);
    } catch {
      link = 'offline';
      emit();
    }
  };

  const bootstrap = async () => {
    try {
      const snap = await vault.readAll();
      if (!disposed && snap.entities.length > 0 && replica.at === 0) {
        replica = hydrateReplica(snap.entities, snap.at);
        emit();
      }
    } catch {
      // IndexedDB unavailable; stay in memory.
    }
    if (disposed) return;
    await syncNow();
    void loadThreads();
    void refreshCardViews();
    void refreshLockdown();
    if (!disposed && options.autoConnect !== false) {
      stopEvents = transport.subscribeDeltas(
        replica.at,
        (delta) => ingestDelta(delta),
        (nextLink) => {
          if (link !== nextLink) {
            link = nextLink;
            emit();
          }
        },
      );
    }
  };

  if (options.autoConnect !== false) {
    void bootstrap();
  }

  const getChatState = (key: string): InternalChatState => {
    let state = chats.get(key);
    if (!state) {
      state = { messages: [], loaded: false, taint: 'clean', activeTurn: IDLE_TURN };
      chats.set(key, state);
    }
    return state;
  };

  const markConfirmInChats = (confirmRef: ConfirmRef | undefined, status: ConfirmDisposition, summary?: string) => {
    if (!confirmRef) return;
    let updated = false;
    const resolvedAt = new Date().toISOString() as Instant;
    for (const state of chats.values()) {
      const idx = state.messages.findIndex((m) => m.id === confirmRef.ledgerId);
      if (idx < 0) continue;
      const msg = state.messages[idx]!;
      const target = msg.parts[confirmRef.partIndex];
      if (!target || target.part !== 'confirm') continue;
      const nextParts = msg.parts.map((part, partIndex) =>
        partIndex === confirmRef.partIndex && part.part === 'confirm'
          ? { ...part, status, resolvedAt, ...(summary !== undefined ? { summary } : {}) }
          : part,
      );
      const nextMessages = [...state.messages];
      nextMessages[idx] = { ...msg, parts: nextParts };
      state.messages = nextMessages;
      updated = true;
    }
    if (updated) emit();
  };

  const updateChatTurn = (state: InternalChatState, ev: TurnEvent) => {
    switch (ev.ev) {
      case 'run':
        state.activeTurn = {
          ...state.activeTurn,
          running: true,
          runId: ev.runId,
        };
        emit();
        break;
      case 'worker': {
        const workers = [...(state.activeTurn.workers ?? [])];
        const idx = workers.findIndex((w) => w.workerId === ev.workerId);
        const worker: ActiveWorker = {
          workerId: ev.workerId,
          label: ev.label,
          status: ev.status,
          ...(ev.detail ? { detail: ev.detail } : {}),
          ...(ev.runId ? { runId: ev.runId } : {}),
        };
        if (idx >= 0) workers[idx] = worker;
        else workers.push(worker);
        state.activeTurn = { ...state.activeTurn, running: true, workers };
        emit();
        break;
      }
      case 'step': {
        const steps = [...state.activeTurn.steps];
        const idx = steps.findIndex((s) => s.id === ev.id);
        const step: ActiveStep = {
          id: ev.id,
          label: ev.label,
          status: ev.status,
          source: ev.source,
          detail: ev.detail,
        };
        if (idx >= 0) steps[idx] = step;
        else steps.push(step);
        state.activeTurn = { ...state.activeTurn, running: true, steps };
        emit();
        break;
      }
      case 'text':
        state.activeTurn = {
          ...state.activeTurn,
          running: true,
          streamingText: state.activeTurn.streamingText + ev.delta,
        };
        emit();
        break;
      case 'done': {
        const exists = state.messages.some((m) => m.id === ev.message.id);
        if (!exists) {
          state.messages = [...state.messages, ev.message];
        }
        if (ev.message.label === 'external') {
          state.taint = 'tainted';
        }
        state.activeTurn = IDLE_TURN;
        emit();
        void syncNow();
        break;
      }
      case 'interrupted':
        state.activeTurn = IDLE_TURN;
        emit();
        break;
      case 'outcome':
        void syncNow();
        break;
      case 'artifact':
      case 'browser_frame':
      case 'backend':
      case 'part':
        break;
    }
  };

  const lockdown: LockdownBridge = {
    role: 'remote',
    status: () => refreshLockdown(),
    async tighten(edits: NonEmpty<TighteningEdit>) {
      const result = await transport.lockdownTighten(edits);
      await refreshLockdown();
      return result;
    },
  };

  const store: LibertyStore = {
    get<K extends KindName>(id: ItemId<K>): Item<K> | undefined {
      return viewItems.get(id) as Item<K> | undefined;
    },
    list<K extends KindName>(kind: K, spaceId?: SpaceId): readonly Item<K>[] {
      const key = `${kind}:${spaceId ?? '*'}`;
      const cached = listCache.get(key);
      if (cached) return cached as readonly Item<K>[];
      const out: Item<K>[] = [];
      for (const item of viewItems.values()) {
        if (item.kind !== kind) continue;
        if (item.lifecycle !== 'live') continue;
        if (spaceId !== undefined && item.spaceId !== spaceId) continue;
        out.push(item as Item<K>);
      }
      listCache.set(key, out);
      return out;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    proposals() {
      return cachedProposals;
    },
    receipts() {
      return cachedReceipts;
    },
    cards(spaceId?: SpaceId) {
      if (spaceId === undefined) return cachedCards;
      return cachedCards.filter((c) => c.spaceId === spaceId);
    },
    cardViews(spaceId?: SpaceId) {
      if (spaceId === undefined) return cachedCardViews;
      const key = String(spaceId);
      let filtered = cardViewBySpaceCache.get(key);
      if (!filtered) {
        filtered = cachedCardViews.filter((c) => c.spaceId === spaceId);
        cardViewBySpaceCache.set(key, filtered);
      }
      return filtered;
    },
    async syncMirror() {
      const res = await transport.syncMirror();
      await syncNow();
      await refreshCardViews();
      return res;
    },
    status() {
      return cachedStatus;
    },
    lockdownState() {
      return lockdownCache;
    },
    submit(...ops: NonEmpty<AnyOp>): Submission {
      const commandId = newCommandId();
      const set: ChangeSet = { commandId, ops };
      const pendingEntry: PendingChange = { kind: 'change', set, settledAt: null };
      replica = { ...replica, pending: [...replica.pending, pendingEntry] };
      emit();

      const settled = (async (): Promise<Outcome> => {
        try {
          const outcome = await transport.submit(set);
          if (outcome.kind === 'committed') {
            replica = {
              ...replica,
              pending: replica.pending.map((p) =>
                p.set.commandId === commandId ? { ...p, settledAt: outcome.receipt.at } : p,
              ),
            };
            await syncNow();
            // Guarantee removal if delta caught up or server returned latest version.
            replica = {
              ...replica,
              pending: replica.pending.filter((p) => p.set.commandId !== commandId),
            };
            emit();
          } else {
            replica = {
              ...replica,
              pending: replica.pending.filter((p) => p.set.commandId !== commandId),
            };
            emit();
            await syncNow();
          }
          return outcome;
        } catch {
          link = 'offline';
          emit();
          return { kind: 'rejected', rejection: { why: 'invalid', issues: ['Network offline — change queued locally'] } };
        }
      })();

      return { commandId, settled };
    },
    undo(targetCommandId, onlyItemId): Submission {
      const undoCommandId = newCommandId();
      const settled = (async (): Promise<Outcome> => {
        const outcome = await transport.undo(targetCommandId, undoCommandId, onlyItemId);
        await syncNow();
        return outcome;
      })();
      return { commandId: undoCommandId, settled };
    },
    decide(proposalId, decision): Submission {
      const commandId = newCommandId();
      const settled = (async (): Promise<Outcome> => {
        const outcome = await transport.decide(proposalId, decision);
        await syncNow();
        return outcome;
      })();
      return { commandId, settled };
    },
    async forget(target: ForgetTarget): Promise<ForgetReport> {
      // Hide locally immediately for zero-lag UX.
      if (target.kind === 'ledger') {
        for (const state of chats.values()) {
          state.messages = state.messages.filter((m) => m.id !== target.id);
        }
        emit();
      } else {
        const nextCards = new Map(replica.confirmedCards);
        nextCards.delete(target.id);
        replica = { ...replica, confirmedCards: nextCards };
        cachedCardViews = cachedCardViews.filter((c) => c.id !== target.id);
        void vault.purge([target.id], replica.at).catch(() => {});
        emit();
      }
      const report = await transport.forget(target);
      await syncNow();
      return report;
    },
    async resolveReview(itemId, choice) {
      await transport.resolveReview(itemId, choice);
      await syncNow();
    },
    async confirm(intent, confirmRef, summary) {
      const res = await transport.confirm(intent, confirmRef, summary);
      if ('applied' in res) {
        markConfirmInChats(confirmRef, res.status ?? 'confirmed', summary);
      }
      await syncNow();
      return res;
    },
    async skipConfirm(confirmRef, summary) {
      const res = await transport.skipConfirm(confirmRef, summary);
      markConfirmInChats(confirmRef, res.status, summary);
      await syncNow();
      return res;
    },
    chat(stream: StreamRef): ChatChannel {
      const key = streamKey(stream);
      const existing = chatHandles.get(key);
      if (existing) return existing;

      const state = getChatState(key);

      const loadHistory = async (before: LedgerMessage['id'] | null) => {
        const rows = await transport.history(stream, before);
        const existingIds = new Set(state.messages.map((m) => m.id));
        const fresh = rows.filter((r) => !existingIds.has(r.id));
        state.messages = before === null ? [...rows] : [...fresh, ...state.messages];
        state.loaded = true;
        emit();
      };

      reloaders.set(key, () => (state.loaded ? loadHistory(null) : Promise.resolve()));

      let activeAbort: AbortController | null = null;
      async function* streamTurn(openStream: (signal: AbortSignal) => AsyncIterable<TurnEvent>): AsyncIterable<TurnEvent> {
        activeAbort?.abort();
        const ctrl = new AbortController();
        activeAbort = ctrl;
        let terminal = false;
        try {
          for await (const ev of openStream(ctrl.signal)) {
            if (ev.ev === 'done' || ev.ev === 'interrupted') terminal = true;
            updateChatTurn(state, ev);
            yield ev;
          }
          if (ctrl.signal.aborted && !terminal) {
            const cancelled: TurnEvent = { ev: 'interrupted', why: 'cancelled' };
            updateChatTurn(state, cancelled);
            yield cancelled;
            void loadHistory(null).catch(() => {});
            return;
          }
          await loadHistory(null);
        } catch (err) {
          if (ctrl.signal.aborted) {
            if (!terminal) {
              const cancelled: TurnEvent = { ev: 'interrupted', why: 'cancelled' };
              updateChatTurn(state, cancelled);
              yield cancelled;
            }
            void loadHistory(null).catch(() => {});
            return;
          }
          throw err;
        } finally {
          if (activeAbort === ctrl) activeAbort = null;
          if (state.activeTurn.running) {
            state.activeTurn = IDLE_TURN;
            emit();
          }
        }
      }

      const channel: ChatChannel = {
        stream,
        messages: () => state.messages,
        activeTurn: () => state.activeTurn,
        reload: () => loadHistory(null),
        async loadOlder() {
          const oldest = state.messages[0]?.id ?? null;
          await loadHistory(oldest);
        },
        async *start(plan, context, openDraft, onJobStarted) {
          state.activeTurn = { running: true, steps: [], streamingText: '' };
          emit();
          yield* streamTurn((signal) => transport.startPlan(stream, plan, signal, context, openDraft, onJobStarted));
        },
        async *send({ clientMessageId: retryId, ...input }, context) {
          const clientMessageId = retryId ?? newCommandId();
          const fullInput: UserInput = { ...input, clientMessageId };
          const optimisticParts: ReplyPart[] = [
            ...(input.text !== '' || !input.images?.length
              ? [{ part: 'text' as const, text: input.text, ...(input.inline ? { inline: input.inline } : {}) }]
              : []),
            ...(input.images ?? []).map((img) => ({
              part: 'image' as const,
              name: img.name,
              mime: img.mime,
              data: img.data,
              size: img.size,
              ...(img.caption ? { caption: img.caption } : {}),
            })),
          ];
          // Optimistically show the user's message and images immediately.
          const optimisticMsg: LedgerMessage = {
            id: (`pending-${clientMessageId}` as unknown) as LedgerMessage['id'],
            principal: 'user',
            label: 'user',
            at: new Date().toISOString() as LedgerMessage['at'],
            parts: optimisticParts,
            evidence: [],
            interrupted: false,
          };
          state.messages = [...state.messages, optimisticMsg];
          state.activeTurn = { running: true, steps: [], streamingText: '' };
          emit();

          yield* streamTurn((signal) => transport.say(stream, fullInput, signal, context));
        },
        async pull(card) {
          await transport.pullCard(stream, card);
          state.taint = 'tainted';
          emit();
          await loadHistory(null);
        },
        async *capture(material) {
          state.taint = 'tainted';
          state.activeTurn = { running: true, steps: [], streamingText: '' };
          emit();
          yield* streamTurn((signal) => transport.capture(stream, material, signal));
        },
        stop() {
          const runId = state.activeTurn.runId;
          if (runId) {
            void transport.stopRun?.(runId).catch(() => {});
          }
          const ctrl = activeAbort;
          activeAbort = null;
          if (ctrl) ctrl.abort();
          if (state.activeTurn.running) {
            state.activeTurn = IDLE_TURN;
            emit();
          }
        },
        async steer(text) {
          const runId = state.activeTurn.runId;
          if (!runId || !transport.steerRun) return;
          await transport.steerRun(runId, { clientMessageId: newCommandId(), text });
        },
        async *reconnect() {
          if (!transport.activeRuns || !transport.streamRun) return;
          const active = await transport.activeRuns(stream);
          const head = active[0];
          if (!head) return;
          state.activeTurn = { running: true, steps: [], streamingText: '', runId: head.runId, workers: [] };
          emit();
          yield* streamTurn((signal) => transport.streamRun!(head.runId, 0, signal));
        },
        async cleanReset() {
          activeAbort?.abort();
          activeAbort = null;
          await transport.cleanReset(stream);
          state.taint = 'clean';
          state.messages = [];
          state.activeTurn = IDLE_TURN;
          emit();
        },
        taint: () => state.taint,
      };

      chatHandles.set(key, channel);
      return channel;
    },
    threads: () => cachedThreads,
    thread: (key) => replica.threads.get(key),
    async createThread(title, spaceId = null) {
      const request: NewThread = { id: newThreadId(), title, spaceId };
      return remember(await transport.createThread(request));
    },
    async patchThread(key, patch) {
      return remember(await transport.patchThread(key, patch));
    },
    async deleteThread(key) {
      await transport.deleteThread(key);
      const next = new Map(replica.threads);
      next.delete(key);
      replica = { ...replica, threads: next };
      chats.delete(key);
      chatHandles.delete(key);
      reloaders.delete(key);
      emit();
    },
    async markRead(key, through) {
      await transport.markRead(key, through);
    },
    async splitThread(request) {
      return remember(await transport.splitThread({ ...request, id: newThreadId() }));
    },
    recall: (query, scope = null) => transport.recall(query, scope),
    saveDecision: (draft) => transport.saveDecision({ ...draft, id: newItemId() }),
    deleteDecision: (id) => transport.deleteDecision(id),
    openTemporary() {
      const chat = createTemporaryChat(transport);
      temporaries.add(chat);
      return chat;
    },
    async keepLines(stream, lines) {
      await transport.keepLines(stream, lines);
      await reloaders.get(streamKey(stream))?.();
    },
    metric(name, days) {
      return transport.metric(name, days);
    },
    syncNow,
    dispose() {
      disposed = true;
      for (const chat of temporaries) chat.close();
      temporaries.clear();
      stopEvents?.();
      stopEvents = null;
      listeners.clear();
    },
    lockdown,
  };

  return store;
}
