import type { TemporaryLine } from '@liberty/domain';
import { TEMPORARY_LINES_MAX } from '@liberty/domain';
import type { Transport } from './transport';

export interface TemporaryState {
  readonly lines: readonly TemporaryLine[];
  /** The reply as it arrives. It joins `lines` only once the whole reply is in. */
  readonly streaming: string;
  readonly running: boolean;
  /** Set when the last reply did not finish. `retry` asks again. */
  readonly failed: boolean;
  readonly closed: boolean;
}

/**
 * A chat that lives only in this object. It never touches the store's chat state, the replica, the vault, local storage or
 * the server's history: each reply is one request that carries the lines so far, and `close` drops everything.
 */
export interface TemporaryChat {
  subscribe(listener: () => void): () => void;
  state(): TemporaryState;
  send(text: string): Promise<void>;
  /** Asks again after a failed reply. */
  retry(): Promise<void>;
  stop(): void;
  /** Aborts any reply in flight and forgets every line. Safe to call twice. */
  close(): void;
}

const CHARS_MAX = 28_000;

/** The newest lines that fit what the server accepts, so a long chat keeps working without the oldest turns. */
export function recentLines(lines: readonly TemporaryLine[]): readonly TemporaryLine[] {
  const kept: TemporaryLine[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0 && kept.length < TEMPORARY_LINES_MAX; i--) {
    const line = lines[i] as TemporaryLine;
    size += line.text.length;
    if (size > CHARS_MAX && kept.length > 0) break;
    kept.unshift(line);
  }
  return kept;
}

const EMPTY: TemporaryState = { lines: [], streaming: '', running: false, failed: false, closed: false };

export function createTemporaryChat(transport: Pick<Transport, 'temporary'>): TemporaryChat {
  let state: TemporaryState = EMPTY;
  let control: AbortController | null = null;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<TemporaryState>) => {
    if (state.closed) return;
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  async function reply(lines: readonly TemporaryLine[]): Promise<void> {
    const mine = new AbortController();
    control = mine;
    set({ lines, streaming: '', running: true, failed: false });
    let text = '';
    let finished = false;
    try {
      for await (const event of transport.temporary(recentLines(lines), mine.signal)) {
        if (event.ev === 'text') {
          text += event.delta;
          set({ streaming: text });
        } else if (event.ev === 'done') finished = true;
      }
    } catch {
      finished = false;
    }
    if (control === mine) control = null;
    const kept = finished && text.trim() !== '' ? [...lines, { role: 'assistant', text } as const] : lines;
    set({ lines: kept, streaming: '', running: false, failed: !finished && !mine.signal.aborted });
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    state: () => state,
    async send(text) {
      const said = text.trim();
      if (said === '' || state.closed || state.running) return;
      await reply([...state.lines, { role: 'user', text: said }]);
    },
    async retry() {
      if (state.closed || state.running || state.lines.at(-1)?.role !== 'user') return;
      await reply(state.lines);
    },
    stop() {
      control?.abort();
    },
    close() {
      control?.abort();
      control = null;
      state = { ...EMPTY, closed: true };
      for (const listener of listeners) listener();
      listeners.clear();
    },
  };
}
