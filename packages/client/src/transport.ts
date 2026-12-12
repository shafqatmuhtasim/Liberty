import { sealExternalText } from '@liberty/domain';
import type {
  CardId,
  CardView,
  ChangeSet,
  CommandId,
  Decision,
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
  NonEmpty,
  Outcome,
  PrivilegedIntent,
  ProposalId,
  Rejection,
  SessionId,
  SpaceId,
  StateVersion,
  StreamRef,
  TighteningEdit,
  TurnEvent,
  UserInput,
} from '@liberty/domain';

export type FetchLike = typeof fetch;

/** What the user is currently looking at in Liberty, forwarded cleanly to Liber's user-context layer. */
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
  confirm(intent: PrivilegedIntent): Promise<{ readonly applied: true } | Rejection>;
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

  async function* streamTurn(path: string, body: unknown, signal?: AbortSignal): AsyncIterable<TurnEvent> {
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
    yield* parseSseEvents<TurnEvent>(res.body);
  }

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
    confirm(intent) {
      return requestJson<{ readonly applied: true } | Rejection>('/api/v1/confirm', {
        method: 'POST',
        body: JSON.stringify(intent),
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
