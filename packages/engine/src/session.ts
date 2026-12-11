import type { Label, LedgerId, ProactiveSignal, ReplyPart, SessionId, StreamRef, Taint, TurnId } from '@liberty/domain';
import { partsText, storeParts, streamKey } from './codec';
import type { Sql, Tx } from './db/pool';
import type { TurnTicket } from './ports';
import { ensureThread } from './threads';

const minted = new WeakSet<object>();

export function mintTicket(turn: TurnId, session: SessionId, cause: 'user' | ProactiveSignal, mode: 'chat' | 'plan' = 'chat'): TurnTicket {
  const ticket = Object.freeze({ turn, session, cause, mode }) as TurnTicket;
  minted.add(ticket);
  return ticket;
}

/** Types stop a forged ticket at compile time; this stops one built with a cast. */
export function assertTicket(ticket: TurnTicket): void {
  if (!minted.has(ticket)) throw new TypeError('TurnTicket was not minted by this engine');
}

/** The stream's open session, or a fresh clean one. Cut and ended sessions never come back. */
export async function openSession(tx: Tx, stream: StreamRef): Promise<SessionId> {
  const key = streamKey(stream);
  const [open] = await tx.rows<{ id: SessionId }>(
    'SELECT id FROM sessions WHERE stream_key = $1 AND ended_at IS NULL AND cut_at IS NULL ORDER BY started_at DESC, id DESC LIMIT 1',
    [key],
  );
  if (open) return open.id;
  const [created] = await tx.rows<{ id: SessionId }>('INSERT INTO sessions (stream_key, stream) VALUES ($1, $2) RETURNING id', [key, stream]);
  await ensureThread(tx, stream);
  return created!.id;
}

export async function sessionTaint(sql: Sql, session: SessionId): Promise<Taint> {
  const [row] = await sql.rows<{ taint: Taint }>('SELECT taint FROM sessions WHERE id = $1', [session]);
  return row?.taint ?? 'tainted';
}

/** Taint is monotone: it survives even when the row that caused it is later forgotten. */
export async function recordRead(tx: Tx, session: SessionId, rows: readonly { readonly id: string; readonly label: Label }[]): Promise<Taint> {
  if (rows.length > 0) {
    await tx.rows('INSERT INTO session_reads (session_id, ledger_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING', [session, rows.map((r) => r.id)]);
  }
  return rows.some((r) => r.label === 'external') ? taintSession(tx, session) : sessionTaint(tx, session);
}

export async function taintSession(tx: Tx, session: SessionId): Promise<Taint> {
  await tx.rows("UPDATE sessions SET taint = 'tainted' WHERE id = $1", [session]);
  return 'tainted';
}

export async function appendLedger(
  tx: Tx,
  session: SessionId,
  stream: StreamRef,
  row: { readonly principal: Label; readonly label: Label; readonly parts: readonly ReplyPart[]; readonly interrupted?: boolean; readonly evidence?: unknown },
): Promise<{ id: LedgerId; at: string }> {
  const [out] = await tx.rows<{ id: LedgerId; at: string }>(
    `INSERT INTO ledger_active (session_id, stream_key, principal, label, parts, evidence, interrupted, content)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, at`,
    [session, streamKey(stream), row.principal, row.label, JSON.stringify(storeParts(row.parts)), JSON.stringify(row.evidence ?? []), row.interrupted ?? false, partsText(row.parts)],
  );
  // The thread list shows unread marks, so every device hears that this conversation moved.
  tx.feed('thread', streamKey(stream), 'upsert');
  return out!;
}

export interface LiveTurn {
  readonly userLedgerId: LedgerId | null;
  readonly userText: string;
  readonly stream: StreamRef;
  readonly finished: boolean;
  readonly replyLedgerId: LedgerId | null;
}

/** A turn whose session was cut, or whose prompting message was forgotten, is dead. */
export async function liveTurn(tx: Tx, ticket: TurnTicket): Promise<LiveTurn | null> {
  const [row] = await tx.rows<{
    user_ledger_id: LedgerId | null;
    content: string | null;
    stream: StreamRef;
    cut_at: string | null;
    finished: boolean;
    reply_ledger_id: LedgerId | null;
  }>(
    `SELECT t.user_ledger_id, l.content, s.stream, s.cut_at, t.finished, t.reply_ledger_id
     FROM turns t JOIN sessions s ON s.id = t.session_id LEFT JOIN ledger_active l ON l.id = t.user_ledger_id
     WHERE t.id = $1 AND t.session_id = $2 FOR UPDATE OF t`,
    [ticket.turn, ticket.session],
  );
  if (!row || row.cut_at !== null) return null;
  if (ticket.cause === 'user' && row.user_ledger_id === null) return null;
  return {
    userLedgerId: row.user_ledger_id,
    userText: ticket.cause === 'user' ? (row.content ?? '') : '',
    stream: row.stream,
    finished: row.finished,
    replyLedgerId: row.reply_ledger_id,
  };
}
