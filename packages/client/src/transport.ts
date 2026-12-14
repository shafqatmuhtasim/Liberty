import { sealExternalText } from '@liberty/domain';
import type {
  ArtifactKind,
  CardId,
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
  ItemId,
  LedgerId,
  LedgerMessage,
  LockdownStatus,
  MetricName,
  MetricSeries,
  NewThread,
  NonEmpty,
  Outcome,
  ProposalId,
  RecallHit,
  Rejection,
  SessionId,
  SpaceId,
  SplitRequest,
  StateVersion,
  StreamRef,
  TemporaryEvent,
  TemporaryLine,
  ThreadPatch,
  ThreadSummary,
  TighteningEdit,
  TurnEvent,
  UserInput,
} from '@liberty/domain';

export type FetchLike = typeof fetch;

/** What the user is currently looking at in Liberty, forwarded cleanly to Liber's user-context layer. */
export type DraftHandler = (page: 'responsibilities' | 'automations', prompt: string) => void;
export type JobStartedHandler = (jobId: string) => void;

export interface ConfirmOutcome {
  readonly applied: true;
  readonly status?: ConfirmDisposition;
  readonly alreadyResolved?: boolean;
}

export interface SkipConfirmResult {
  readonly skipped: boolean;
  readonly status: ConfirmDisposition;
  readonly alreadyResolved: boolean;
}

export interface ViewContext {
  readonly room: string;
  readonly spaceId?: string | null;
  readonly spaceName?: string | null;
  readonly tab?: string | null;
  readonly trackId?: string | null;
  readonly trackGoal?: string | null;
  readonly subskillId?: string | null;
  readonly subskillName?: string | null;
  readonly itemTitle?: string | null;
  readonly activeArtifactId?: string | null;
  readonly activeArtifactTitle?: string | null;
  readonly activeArtifactKind?: ArtifactKind | null;
  readonly activeArtifactRev?: number | null;
}

export interface ActiveRunSummary {
  readonly runId: string;
  readonly stream: StreamRef;
  readonly status: 'running' | 'done' | 'failed' | 'stopped';
  readonly lastSeq: number;
  readonly subscribers: number;
  readonly startedAt: string;
}

export interface TransportConfig {
  readonly origin: string;
  readonly deviceId: DeviceId;
  readonly token?: string;
  readonly fetchFn?: FetchLike;
}

export interface Transport {
  changes(since: StateVersion): Promise<Delta>;
  submit(set: ChangeSet): Promise<Outcome>;
  undo(targetCommandId: CommandId, undoCommandId: CommandId, onlyItemId?: ItemId): Promise<Outcome>;
  decide(proposalId: ProposalId, decision: Decision): Promise<Outcome>;
  forget(target: ForgetTarget): Promise<ForgetReport>;
  resolveReview(itemId: ItemId, choice: 'keep' | 'delete'): Promise<void>;
  confirm(intent: Confirmable, confirmRef?: ConfirmRef, summary?: string): Promise<ConfirmOutcome | Rejection>;
  skipConfirm(confirmRef?: ConfirmRef, summary?: string): Promise<SkipConfirmResult>;
  history(stream: StreamRef, before: LedgerId | null): Promise<readonly LedgerMessage[]>;
  say(stream: StreamRef, input: UserInput, signal?: AbortSignal, context?: ViewContext): AsyncIterable<TurnEvent>;
  capture(
    stream: StreamRef,
    material: { readonly text: string; readonly url: string | null },
    signal?: AbortSignal,
  ): AsyncIterable<TurnEvent>;
  pullCard(stream: StreamRef, card: CardId): Promise<void>;
  cleanReset(stream: StreamRef): Promise<SessionId>;
  metric(metric: MetricName, days: number): Promise<MetricSeries>;
  cards(spaceId?: SpaceId): Promise<readonly CardView[]>;
  syncMirror(): Promise<{ readonly synced: number; readonly summarized: number }>;
  lockdownStatus(): Promise<LockdownStatus | 'pc_offline'>;
  lockdownTighten(edits: NonEmpty<TighteningEdit>): Promise<'applied' | 'queued_for_pc'>;
  threads(): Promise<readonly ThreadSummary[]>;
  createThread(thread: NewThread): Promise<ThreadSummary>;
  patchThread(key: string, patch: ThreadPatch): Promise<ThreadSummary>;
  deleteThread(key: string): Promise<void>;
  markRead(key: string, through: LedgerId): Promise<void>;
  splitThread(request: SplitRequest): Promise<ThreadSummary>;
  recall(query: string, scope: StreamRef | null): Promise<readonly RecallHit[]>;
  saveDecision(draft: DecisionDraft): Promise<DecisionRecord>;
  deleteDecision(id: string): Promise<void>;
  /** Streams the turn a plan's Start opens. Empty when the plan was already started, from any device. */
  startPlan(
    stream: StreamRef,
    plan: LedgerId,
    signal?: AbortSignal,
    context?: ViewContext,
    openDraft?: DraftHandler,
    onJobStarted?: JobStartedHandler,
  ): AsyncIterable<TurnEvent>;
  /** Keeps exactly these lines from a temporary chat, as one note in a conversation the owner chose. */
  keepLines(stream: StreamRef, lines: readonly string[]): Promise<LedgerId>;
  /** One temporary reply. The server stores nothing of it. */
  temporary(lines: readonly TemporaryLine[], signal?: AbortSignal): AsyncIterable<TemporaryEvent>;
  activeRuns?(stream?: StreamRef): Promise<readonly ActiveRunSummary[]>;
  streamRun?(runId: string, after?: number, signal?: AbortSignal): AsyncIterable<TurnEvent>;
  steerRun?(runId: string, input: { readonly clientMessageId: string; readonly text: string }): Promise<{ readonly replay: boolean }>;
  stopRun?(runId: string): Promise<void>;
  subscribeDeltas(since: StateVersion, onDelta: (delta: Delta) => void, onStatus: (link: 'live' | 'offline') => void): () => void;
}

export async function* parseSseEvents<T>(body: ReadableStream<Uint8Array>): AsyncIterable<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const dataLines: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length > 0) {
          yield JSON.parse(dataLines.join('\n')) as T;
        }
      }
    }
    if (buffer.trim().length > 0) {
      const dataLines: string[] = [];
      for (const line of buffer.split(/\r?\n/)) {
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) {
        yield JSON.parse(dataLines.join('\n')) as T;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/** The device and bearer headers every authenticated call carries. Other clients of the same API reuse them. */
export function authHeaders(config: Pick<TransportConfig, 'deviceId' | 'token'>, extra?: Record<string, string>): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-liberty-device': config.deviceId,
    ...(config.token ? { authorization: `Bearer ${config.token}` } : {}),
    ...extra,
  };
}

export function createHttpTransport(config: TransportConfig): Transport {
  const base = config.origin.replace(/\/+$/, '');
  const fetchImpl = config.fetchFn ?? fetch;

  const headers = (extra?: Record<string, string>): Record<string, string> => authHeaders(config, extra);

  async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        ...headers(),
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Liberty API ${res.status} on ${path}: ${text}`);
    }
    return (await res.json()) as T;
  }

  async function* streamEvents<T>(
    path: string,
    body: unknown,
    signal?: AbortSignal,
    openDraft?: DraftHandler,
    onJobStarted?: JobStartedHandler,
  ): AsyncIterable<T> {
    const res = await fetchImpl(`${base}${path}`, {
      method: 'POST',
      headers: headers({ accept: 'text/event-stream' }),
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      throw new Error(`Liberty turn stream ${res.status}: ${text}`);
    }
    // A route with nothing to stream (a plan that already started) answers with plain JSON.
    if (res.headers.get('content-type')?.includes('application/json')) {
      const result = (await res.json()) as { started?: boolean; job?: string; draft?: string; prompt?: string };
      if (result.started === true && typeof result.job === 'string' && result.job !== '') {
        onJobStarted?.(result.job);
      }
      if ((result.draft === 'responsibilities' || result.draft === 'automations') && typeof result.prompt === 'string') {
        openDraft?.(result.draft, result.prompt);
      }
      return;
    }
    yield* parseSseEvents<T>(res.body);
  }
  const streamTurn = (path: string, body: unknown, signal?: AbortSignal) => streamEvents<TurnEvent>(path, body, signal);
  const send = <T,>(method: string, path: string, body?: unknown) =>
    requestJson<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const threadPath = (key: string) => `/api/v1/threads/${encodeURIComponent(key)}`;

  return {
    changes(since) {
      return requestJson<Delta>(`/api/v1/changes?since=${since}`, { method: 'GET' });
    },
    submit(set) {
      return requestJson<Outcome>('/api/v1/submit', { method: 'POST', body: JSON.stringify(set) });
    },
    undo(targetCommandId, undoCommandId, onlyItemId) {
      return requestJson<Outcome>('/api/v1/undo', {
        method: 'POST',
        body: JSON.stringify({ targetCommandId, undoCommandId, onlyItemId }),
      });
    },
    decide(proposalId, decision) {
      return requestJson<Outcome>(`/api/v1/proposals/${encodeURIComponent(proposalId)}/decide`, {
        method: 'POST',
        body: JSON.stringify(decision),
      });
    },
    forget(target) {
      return requestJson<ForgetReport>('/api/v1/forget', { method: 'POST', body: JSON.stringify(target) });
    },
    async resolveReview(itemId, choice) {
      await requestJson<{ readonly ok: true }>(`/api/v1/items/${encodeURIComponent(itemId)}/resolve-review`, {
        method: 'POST',
        body: JSON.stringify({ choice }),
      });
    },
    confirm(intent, confirmRef, summary) {
      const body = confirmRef ? { intent, confirmRef, ...(summary !== undefined ? { summary } : {}) } : intent;
      return requestJson<ConfirmOutcome | Rejection>('/api/v1/confirm', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    skipConfirm(confirmRef, summary) {
      return requestJson<SkipConfirmResult>('/api/v1/confirm/skip', {
        method: 'POST',
        body: JSON.stringify({ ...(confirmRef ? { confirmRef } : {}), ...(summary !== undefined ? { summary } : {}) }),
      });
    },
    async history(stream, before) {
      const qs = new URLSearchParams({ stream: stream.stream });
      if (stream.stream === 'space') qs.set('spaceId', stream.spaceId);
      if (stream.stream === 'thread') {
        qs.set('threadId', stream.threadId);
        if (stream.spaceId) qs.set('spaceId', stream.spaceId);
      }
      if (before) qs.set('before', before);
      const res = await requestJson<{ readonly messages: readonly LedgerMessage[] }>(`/api/v1/history?${qs.toString()}`, {
        method: 'GET',
      });
      return res.messages;
    },
    say(stream, input, signal, context) {
      return streamTurn('/api/v1/chat/say', context ? { stream, input, context } : { stream, input }, signal);
    },
    capture(stream, material, signal) {
      return streamTurn('/api/v1/chat/capture', { stream, ...material }, signal);
    },
    async pullCard(stream, card) {
      await requestJson<{ readonly ok: true }>('/api/v1/chat/pull-card', {
        method: 'POST',
        body: JSON.stringify({ stream, card }),
      });
    },
    async cleanReset(stream) {
      const res = await requestJson<{ readonly sessionId: SessionId }>('/api/v1/chat/clean-reset', {
        method: 'POST',
        body: JSON.stringify({ stream }),
      });
      return res.sessionId;
    },
    metric(metric, days) {
      return requestJson<MetricSeries>(`/api/v1/metrics/${encodeURIComponent(metric)}?days=${days}`, { method: 'GET' });
    },
    async cards(spaceId) {
      const qs = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : '';
      const res = await requestJson<{
        readonly cards: readonly (Omit<CardView, 'sender' | 'subject' | 'summary'> & {
          readonly sender: string;
          readonly subject: string;
          readonly summary: string;
        })[];
      }>(`/api/v1/cards${qs}`, { method: 'GET' });
      return res.cards.map((c) => ({
        ...c,
        sender: sealExternalText(c.sender),
        subject: sealExternalText(c.subject),
        summary: sealExternalText(c.summary),
      }));
    },
    syncMirror() {
      return requestJson<{ readonly synced: number; readonly summarized: number }>('/api/v1/mirror/sync', { method: 'POST', body: '{}' });
    },
    async lockdownStatus() {
      try {
        return await requestJson<LockdownStatus>('/api/v1/lockdown/status', { method: 'GET' });
      } catch {
        return 'pc_offline';
      }
    },
    async lockdownTighten(edits) {
      const res = await requestJson<{ readonly result: 'applied' | 'queued_for_pc' }>('/api/v1/lockdown/tighten', {
        method: 'POST',
        body: JSON.stringify({ edits }),
      });
      return res.result;
    },
    async threads() {
      return (await send<{ threads: readonly ThreadSummary[] }>('GET', '/api/v1/threads')).threads;
    },
    async createThread(thread) {
      return (await send<{ thread: ThreadSummary }>('POST', '/api/v1/threads', thread)).thread;
    },
    async patchThread(key, patch) {
      return (await send<{ thread: ThreadSummary }>('PATCH', threadPath(key), patch)).thread;
    },
    async deleteThread(key) {
      await send('DELETE', threadPath(key));
    },
    async markRead(key, through) {
      await send('POST', `${threadPath(key)}/read`, { through });
    },
    async splitThread(request) {
      return (await send<{ thread: ThreadSummary }>('POST', '/api/v1/threads/split', request)).thread;
    },
    async recall(query, scope) {
      const qs = new URLSearchParams({ q: query });
      if (scope) {
        qs.set('stream', scope.stream);
        if (scope.stream === 'space') qs.set('spaceId', scope.spaceId);
        if (scope.stream === 'thread') {
          qs.set('threadId', scope.threadId);
          if (scope.spaceId) qs.set('spaceId', scope.spaceId);
        }
      }
      return (await send<{ hits: readonly RecallHit[] }>('GET', `/api/v1/recall?${qs.toString()}`)).hits;
    },
    async saveDecision(draft) {
      return (await send<{ decision: DecisionRecord }>('POST', '/api/v1/threads/decisions', draft)).decision;
    },
    async deleteDecision(id) {
      await send('DELETE', `/api/v1/threads/decisions/${encodeURIComponent(id)}`);
    },
    startPlan(stream, plan, signal, context, openDraft, onJobStarted) {
      return streamEvents<TurnEvent>('/api/v1/chat/start', { stream, plan, context }, signal, openDraft, onJobStarted);
    },
    async keepLines(stream, lines) {
      return (await send<{ id: LedgerId }>('POST', '/api/v1/chat/keep', { stream, lines })).id;
    },
    temporary(lines, signal) {
      return streamEvents<TemporaryEvent>('/api/v1/chat/temporary', { lines }, signal);
    },
    async activeRuns(stream) {
      const qs = new URLSearchParams();
      if (stream) {
        qs.set('stream', stream.stream);
        if (stream.stream === 'space') qs.set('spaceId', stream.spaceId);
        if (stream.stream === 'thread') {
          qs.set('threadId', stream.threadId);
          if (stream.spaceId) qs.set('spaceId', stream.spaceId);
        }
      }
      const query = qs.toString();
      return (await send<{ runs: readonly ActiveRunSummary[] }>('GET', `/api/v1/runs/active${query ? `?${query}` : ''}`)).runs;
    },
    async *streamRun(runId, after = 0, signal) {
      const res = await fetchImpl(`${base}/api/v1/runs/${encodeURIComponent(runId)}/stream?after=${String(after)}`, {
        method: 'GET',
        headers: headers({ accept: 'text/event-stream' }),
        signal,
      });
      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => '');
        throw new Error(`Liberty run stream ${res.status}: ${text}`);
      }
      yield* parseSseEvents<TurnEvent>(res.body);
    },
    steerRun(runId, input) {
      return send<{ readonly replay: boolean }>('POST', `/api/v1/runs/${encodeURIComponent(runId)}/steer`, input);
    },
    async stopRun(runId) {
      await send('POST', `/api/v1/runs/${encodeURIComponent(runId)}/stop`, {});
    },
    subscribeDeltas(since, onDelta, onStatus) {
      const controller = new AbortController();
      let closed = false;
      let cursor = since;

      const connect = async () => {
        while (!closed) {
          try {
            const res = await fetchImpl(`${base}/api/v1/events?since=${cursor}`, {
              method: 'GET',
              headers: headers({ accept: 'text/event-stream' }),
              signal: controller.signal,
            });
            if (!res.ok || !res.body) {
              onStatus('offline');
              await delay(2000, controller.signal);
              continue;
            }
            onStatus('live');
            for await (const delta of parseSseEvents<Delta>(res.body)) {
              if (closed) break;
              if (delta.to > cursor || delta.reset) {
                cursor = delta.to;
                onDelta(delta);
              }
            }
          } catch {
            if (closed) break;
            onStatus('offline');
            await delay(2000, controller.signal);
          }
        }
      };

      void connect();
      return () => {
        closed = true;
        controller.abort();
      };
    },
  };
}

export function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const id = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(id);
        resolve();
      },
      { once: true },
    );
  });
}
