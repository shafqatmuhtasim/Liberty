import type { LedgerId, SessionId, SplitRequest, StreamRef, ThreadSummary, TurnId } from '@liberty/domain';
import { classifyDelegation, cleanTitle, threadKey } from '@liberty/domain';
import { accept } from './jobs/user';
import type { LedgerRow } from './codec';
import { LEDGER_COLUMNS, loadParts, uuidv5 } from './codec';
import type { Tx } from './db/pool';
import { forgetTx } from './forget';
import { resolveRoots, writeDerives } from './lineage';
import { appendLedger, mintTicket, openSession, recordRead, taintSession } from './session';
import { loadThread } from './threads';

/** A branch carries the conversation up to a point. This keeps a long thread from copying itself whole. */
const BRANCH_ROWS = 40;
const SELECTION_MAX = 40;
const SAVED_TEXT_MAX = 8_000;
const PLAN_NAMESPACE = '0b1e5c7a-3a52-4f6d-9f0e-6c1f4b2d8a77';

/** Deleting a thread forgets each of its messages, so everything derived from them goes too. Main chat and Space chats cannot be deleted. */
export async function deleteThread(tx: Tx, key: string): Promise<void> {
  const [row] = await tx.rows<{ kind: string }>('SELECT kind FROM threads WHERE stream_key = $1 FOR UPDATE', [key]);
  if (!row) return;
  if (row.kind !== 'thread') throw new TypeError('Main chat and Space chats cannot be deleted. Hide the history instead.');
  const messages = await tx.rows<{ id: LedgerId }>('SELECT id FROM ledger_active WHERE stream_key = $1 ORDER BY at, id', [key]);
  for (const m of messages) await forgetTx(tx, { kind: 'ledger', id: m.id });
  await tx.rows('DELETE FROM thread_decisions WHERE stream_key = $1', [key]);
  await tx.rows('DELETE FROM thread_reads WHERE stream_key = $1', [key]);
  await tx.rows('DELETE FROM threads WHERE stream_key = $1', [key]);
  tx.feed('thread', key, 'purge');
}

async function sourceRows(tx: Tx, key: string, req: SplitRequest): Promise<LedgerRow[]> {
  if (req.ledgerIds.length === 0) throw new TypeError('Choose at least one message.');
  if (req.mode === 'selected') {
    const ids = [...new Set(req.ledgerIds)];
    if (ids.length > SELECTION_MAX) throw new TypeError(`Choose up to ${String(SELECTION_MAX)} messages.`);
    const rows = await tx.rows<LedgerRow>(`SELECT ${LEDGER_COLUMNS} FROM ledger_active WHERE id = ANY($1::uuid[]) AND stream_key = $2 ORDER BY at, id FOR KEY SHARE`, [ids, key]);
    if (rows.length !== ids.length) throw new TypeError('Some of those messages are no longer in this conversation.');
    return rows;
  }
  const through = req.ledgerIds[req.ledgerIds.length - 1];
  const rows = await tx.rows<LedgerRow>(
    `SELECT ${LEDGER_COLUMNS} FROM ledger_active
     WHERE stream_key = $1 AND (at, id) <= (SELECT at, id FROM ledger_active WHERE id = $2 AND stream_key = $1)
     ORDER BY at DESC, id DESC LIMIT ${String(BRANCH_ROWS)}`,
    [key, through],
  );
  if (rows.length === 0) throw new TypeError('That message is no longer in this conversation.');
  return rows.reverse();
}

/** Only what was said travels: draft cards and live blocks are the original turn's, not this thread's. */
const speech = (row: LedgerRow) => loadParts(row.parts).filter((p) => p.part === 'text' || p.part === 'quoted');

async function copyRows(tx: Tx, session: SessionId, stream: StreamRef, rows: readonly LedgerRow[]): Promise<void> {
  for (const src of rows) {
    const roots = await resolveRoots(tx, { cites: [{ kind: 'ledger', id: src.id as LedgerId }], prompt: null, session, writtenText: '' }, true);
    if (roots === 'source_forgotten') throw new TypeError('Some of those messages are no longer in this conversation.');
    const parts = speech(src);
    if (parts.length === 0) continue;
    const row = await appendLedger(tx, session, stream, { principal: src.principal, label: src.label, parts });
    await writeDerives(tx, 'ledger', row.id, roots);
    if (src.label === 'external') {
      await recordRead(tx, session, [{ id: row.id, label: 'external' }]);
      await taintSession(tx, session);
    }
  }
}

/**
 * A new thread from messages already written. The copies are children of their sources, so forgetting a source forgets
 * its copy, and the thread keeps a link back to where it came from. A retried request with the same id changes nothing.
 */
export async function splitThread(tx: Tx, req: SplitRequest, device: string): Promise<ThreadSummary> {
  const fromKey = threadKey(req.from);
  const stream: StreamRef = { stream: 'thread', threadId: req.id, spaceId: req.from.stream === 'companion' ? null : req.from.spaceId };
  const key = threadKey(stream);
  const [existing] = await tx.rows('SELECT 1 FROM threads WHERE stream_key = $1', [key]);
  if (!existing) {
    const rows = await sourceRows(tx, fromKey, req);
    const origin = req.mode === 'branch' ? 'branch' : 'split';
    const anchor = req.mode === 'branch' ? rows[rows.length - 1]!.id : rows[0]!.id;
    const title = cleanTitle(req.title);
    await tx.rows(
      `INSERT INTO threads (stream_key, kind, space_id, title, origin, parent_key, origin_ledger_id) VALUES ($1, 'thread', $2, $3, $4, $5, $6)`,
      [key, stream.spaceId, title, origin, fromKey, anchor],
    );
    const session = await openSession(tx, stream);
    await copyRows(tx, session, stream, rows);
    tx.feed('thread', key, 'upsert');
  }
  const made = await loadThread(tx, key, device);
  if (!made) throw new Error(`no such thread: ${key}`);
  return made;
}

const hasInlineMentions = (parts: LedgerRow['parts']): boolean =>
  loadParts(parts).some((part) => part.part === 'text' && (part.inline?.mentions.length ?? 0) > 0);

/**
 * Start for a plan, once. The plan is a reply that came from a turn in Plan mode. The first press records the start and
 * opens a normal turn; any press after that, from any device, gets nothing back.
 */
export async function startPlan(tx: Tx, stream: StreamRef, anchor: LedgerId, allowed: readonly string[] = []) {
  const key = threadKey(stream);
  const [plan] = await tx.rows<{ id: LedgerId; content: string; parts: LedgerRow['parts']; has_structured_input: boolean }>(
    `SELECT u.id, u.content, u.parts, t.has_structured_input
     FROM ledger_active l JOIN turns t ON t.reply_ledger_id = l.id
     JOIN ledger_active u ON u.id = t.user_ledger_id AND u.principal = 'user' AND u.stream_key = l.stream_key
     WHERE l.id = $1 AND l.stream_key = $2 AND l.principal = 'assistant' AND t.mode = 'plan'`,
    [anchor, key],
  );
  if (!plan) throw new TypeError('Start needs a plan from Liber in this conversation.');
  const turnId = uuidv5(PLAN_NAMESPACE, anchor) as TurnId;
  const first = await tx.rows('INSERT INTO plan_starts (anchor_ledger_id, stream_key, turn_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1', [anchor, key, turnId]);
  if (first.length === 0) return null;
  // A plan can authorize only the owner's original instruction. Model prose never selects an action, and turns
  // carrying structured `/skill` or `@ref` metadata never bypass that context into a plain-text background job.
  const structured = plan.has_structured_input || hasInlineMentions(plan.parts);
  const request = structured ? null : classifyDelegation(plan.content, 'chat', { scripts: true });
  if (request) {
    const { kind, instruction } = request;
    if (kind === 'reminder' || kind === 'responsibility') {
      await recordOperatorDraft(tx, stream, turnId, 'Start.');
      return { draft: kind === 'reminder' ? 'automations' as const : 'responsibilities' as const, prompt: instruction };
    }
    if (!allowed.includes(kind)) throw new TypeError('This job is paused or unavailable. Try Start later.');
    const spaceId = stream.stream === 'companion' ? null : stream.spaceId;
    const result = await accept(tx, { clientMessageId: turnId, stream, spaceId, kind, text: instruction }, plan.id);
    if (result.kind !== 'accepted') throw new TypeError('Could not start this assignment.');
    await recordOperatorDraft(tx, stream, turnId, 'Start.');
    return { job: result.job.id };
  }
  const session = await openSession(tx, stream);
  const row = await appendLedger(tx, session, stream, { principal: 'user', label: 'user', parts: [{ part: 'text', text: 'Start.' }] });
  await tx.rows('INSERT INTO turns (id, session_id, user_ledger_id, cause, mode) VALUES ($1, $2, $3, $4, $5)', [turnId, session, row.id, JSON.stringify('user'), 'chat']);
  tx.feed('ledger', row.id, 'upsert');
  return mintTicket(turnId, session, 'user', 'chat');
}

/** Save an owner request and reserve its retry key without minting a model ticket. */
export async function recordOperatorDraft(tx: Tx, stream: StreamRef, request: string, text: string) {
  const [prior] = await tx.rows<{ stream_key: string; content: string }>(
    'SELECT l.stream_key, l.content FROM turns t LEFT JOIN ledger_active l ON l.id = t.user_ledger_id WHERE t.id = $1', [request],
  );
  if (prior) {
    if (prior.stream_key !== threadKey(stream) || prior.content !== text) throw new TypeError('Request ID was already used.');
    return;
  }
  const session = await openSession(tx, stream);
  const row = await appendLedger(tx, session, stream, { principal: 'user', label: 'user', parts: [{ part: 'text', text }] });
  await tx.rows('INSERT INTO turns (id, session_id, user_ledger_id, cause, finished) VALUES ($1,$2,$3,$4,true)', [request, session, row.id, JSON.stringify('user')]);
  tx.feed('ledger', row.id, 'upsert');
}

/**
 * Keeps only the lines the owner picked from a temporary chat, as one note in a conversation they chose. Nothing else
 * from that chat has ever reached the server.
 */
export async function saveSelection(tx: Tx, stream: StreamRef, lines: readonly string[]): Promise<LedgerId> {
  const text = lines.map((l) => l.trim()).filter((l) => l !== '').join('\n\n');
  if (text === '') throw new TypeError('Choose something to keep.');
  if (text.length > SAVED_TEXT_MAX) throw new TypeError('That is too much to keep at once.');
  const session = await openSession(tx, stream);
  const row = await appendLedger(tx, session, stream, { principal: 'os', label: 'os', parts: [{ part: 'text', text: `Kept from a temporary chat:\n${text}` }] });
  tx.feed('ledger', row.id, 'upsert');
  return row.id;
}
