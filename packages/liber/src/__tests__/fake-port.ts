import type { AnyItem, Instant, ItemId, LedgerId, LedgerMessage, Outcome, Proposal, Receipt, SessionId, StateVersion, TurnId } from '@liberty/domain';
import { downgradeByHedgeLexicon, WRITE_POLICY } from '@liberty/domain';
import type { EpochPrefix, LiberPort, LiberReply, LiberWrite, ModelText, TurnTicket } from '@liberty/engine/ports';

const text = (s: string) => s as ModelText;
const uuid = () => crypto.randomUUID();

export interface FakeWorld {
  readonly items: Map<string, AnyItem>;
  readonly writes: LiberWrite[];
  readonly finished: LiberReply[];
  tainted: boolean;
  cut: boolean;
}

export function world(): FakeWorld {
  return { items: new Map(), writes: [], finished: [], tainted: false, cut: false };
}

export function put(w: FakeWorld, kind: string, fields: Record<string, unknown>, spaceId: string | null = null): string {
  const id = uuid();
  w.items.set(id, { id, kind, spaceId, version: 1, lifecycle: 'live', fields, body: '', labels: {}, needsReview: false } as unknown as AnyItem);
  return id;
}

export const ticket = (cause: TurnTicket['cause'] = 'user'): TurnTicket => ({ turn: uuid() as TurnId, session: uuid() as SessionId, cause }) as unknown as TurnTicket;

const tsv = (cols: readonly string[], rows: readonly (readonly unknown[])[]) =>
  [cols.join('\t'), ...rows.map((r) => r.map((v) => (v === null || v === undefined ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v))).join('\t'))].join('\n');

/** An in-memory LiberPort that applies the real write policy, so stances behave as they do in the engine. */
export function fakePort(w: FakeWorld, history: readonly string[]): LiberPort {
  const userText = [...history].reverse().find((l) => l.startsWith('user: '))?.slice(6) ?? '';
  const live = (kind: string) => [...w.items.values()].filter((i) => i.kind === kind && i.lifecycle === 'live');
  const f = (i: AnyItem) => i.fields as Record<string, unknown>;
  return {
    turn: uuid() as TurnId,
    prefix: async (): Promise<EpochPrefix> => {
      if (w.cut) throw new Error('session_cut');
      return {
        session: uuid() as SessionId,
        at: 7 as StateVersion,
        brief: text('# Brief @ v7\n## Life Pulse\n1. Energy: no check-ins · sleep no data\n2. Focus: distraction no data · lockdown open\n3. Life: #1 Walk\n4. —\n5. —\n## Open in this stream\n- nothing open'),
        history: history.map(text),
      };
    },
    vfs: {
      ls: async (path) => {
        if (path === '/learn') return text(live('skill_track').map((t) => `track ${t.id} [${f(t)['phase']}] ${f(t)['goal']}`).join('\n') || '(no tracks)');
        if (path === '/spaces') return text(live('space').map((s) => `space ${s.id} ${f(s)['name']}`).join('\n') || '(no spaces)');
        return text('(empty)');
      },
      cat: async () => text('(empty)'),
      rg: async () => text('(no matches)'),
      sql: async (query) => {
        const kind = /kind = '(\w+)'/.exec(query)?.[1] ?? '';
        const rows = live(kind);
        switch (kind) {
          case 'space':
            return text(tsv(['id', 'name'], rows.map((r) => [r.id, f(r)['name']])));
          case 'task':
            return text(tsv(['id', 'space_id', 'title', 'state', 'due'], rows.map((r) => [r.id, r.spaceId, f(r)['title'], f(r)['state'], f(r)['due']])));
          case 'habit':
            return text(tsv(['id', 'title'], rows.map((r) => [r.id, f(r)['title']])));
          case 'day_plan': {
            const on = /'on' = '([\d-]+)'/.exec(query)?.[1];
            return text(tsv(['id', 'priorities'], rows.filter((r) => f(r)['on'] === on).map((r) => [r.id, f(r)['priorities']])));
          }
          default:
            return text(tsv(['habit', 'result'], []));
        }
      },
    },
    item: async (id) => {
      const item = w.items.get(id);
      if (!item) throw new Error(`no such item: ${id}`);
      return item as never;
    },
    submit: async (write): Promise<Outcome> => {
      if (w.cut) return { kind: 'rejected', rejection: { why: 'session_cut' } };
      w.writes.push(write);
      const disposition = WRITE_POLICY[downgradeByHedgeLexicon(write.stance, userText)][w.tainted ? 'tainted' : 'clean'];
      const changes = write.ops.map((op) => ({ itemId: op.id, kind: op.kind, op: op.op, changes: [] }));
      if (disposition.do === 'diary') return { kind: 'diary_only' };
      if (disposition.do === 'propose') {
        return { kind: 'proposed', proposal: { id: uuid(), reason: disposition.reason, ops: write.ops, preview: changes, sources: [], stream: null, status: 'pending', resurfaced: false } as unknown as Proposal };
      }
      for (const op of write.ops) {
        if (op.op === 'create') w.items.set(op.id, { id: op.id, kind: op.kind, spaceId: op.spaceId, version: 1, lifecycle: 'live', fields: op.fields, body: op.body, labels: {}, needsReview: false } as unknown as AnyItem);
        if (op.op === 'patch') {
          const before = w.items.get(op.id)!;
          w.items.set(op.id, { ...before, version: before.version + 1, fields: { ...before.fields, ...op.set } } as unknown as AnyItem);
        }
      }
      return { kind: 'committed', receipt: { commandId: uuid(), actor: 'assistant', changes, at: 8, undo: 'available' } as unknown as Receipt };
    },
    draft: async (intent) => {
      if (w.tainted) return { why: 'needs_ui_confirmation' };
      if (intent.do !== 'skill.draft') return { part: 'confirm', intent };
      const { do: _, ...draft } = intent;
      return { part: 'skill_draft', draft };
    },
    finish: async (reply): Promise<LedgerMessage | { why: 'session_cut' }> => {
      w.finished.push(reply);
      if (w.cut) return { why: 'session_cut' };
      return { id: uuid() as LedgerId, principal: 'assistant', label: 'assistant', at: new Date().toISOString() as Instant, parts: reply.parts, evidence: [], interrupted: reply.interrupted };
    },
  };
}

export const idOf = (s: string) => s as ItemId;
