import type { Instant, LedgerId, NewThread, SpaceId, StreamRef, ThreadKind, ThreadOrigin, ThreadPatch, ThreadSummary } from '@liberty/domain';
import { cleanTitle, streamOfKey, threadKey } from '@liberty/domain';
import type { Sql, Tx } from './db/pool';

interface ThreadRow {
  stream_key: string;
  kind: ThreadKind;
  space_id: string | null;
  title: string | null;
  pinned: boolean;
  archived_at: string | null;
  origin: ThreadOrigin;
  parent_key: string | null;
  origin_ledger_id: string | null;
  created_at: string;
  last_at: string | null;
  unread: number;
  first_unread: string | null;
}

/**
 * Unread is what Liber said after this device last read the thread. A device with no cursor for a thread counts only
 * what arrived after the device first asked, so an upgrade never turns old history into a pile of unread messages.
 */
const THREAD_SELECT = `
  SELECT t.stream_key, t.kind, t.space_id, t.title, t.pinned, t.archived_at, t.origin, t.parent_key, t.origin_ledger_id, t.created_at,
         (SELECT max(l.at) FROM ledger_active l WHERE l.stream_key = t.stream_key) AS last_at,
         u.unread, u.first_unread
  FROM threads t
  LEFT JOIN thread_reads r ON r.stream_key = t.stream_key AND r.device = $1
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS unread, (array_agg(l.id ORDER BY l.at, l.id))[1] AS first_unread
    FROM ledger_active l
    WHERE l.stream_key = t.stream_key AND l.principal = 'assistant'
      AND l.at > COALESCE(r.read_through, (SELECT first_seen FROM thread_devices WHERE device = $1), now())
  ) u`;

const toSummary = (r: ThreadRow): ThreadSummary => {
  const spaceId = r.space_id as SpaceId | null;
  return {
    key: r.stream_key,
    stream: streamOfKey(r.stream_key, spaceId) ?? { stream: 'companion' },
    kind: r.kind,
    title: r.title,
    spaceId,
    pinned: r.pinned,
    archived: r.archived_at !== null,
    origin: r.origin,
    parentKey: r.parent_key,
    originLedgerId: r.origin_ledger_id as LedgerId | null,
    createdAt: r.created_at as Instant,
    lastAt: r.last_at as Instant | null,
    unread: r.unread,
    firstUnread: r.first_unread as LedgerId | null,
  };
};

const MAIN_FALLBACK: ThreadSummary = {
  key: 'companion',
  stream: { stream: 'companion' },
  kind: 'main',
  title: null,
  spaceId: null,
  pinned: false,
  archived: false,
  origin: 'new',
  parentKey: null,
  originLedgerId: null,
  createdAt: new Date(0).toISOString() as Instant,
  lastAt: null,
  unread: 0,
  firstUnread: null,
};

/** Every registered conversation for this device, pinned first, then the most recently active. Main chat is always there. */
export async function listThreads(sql: Sql, device: string): Promise<ThreadSummary[]> {
  const rows = await sql.rows<ThreadRow>(`${THREAD_SELECT} ORDER BY t.pinned DESC, last_at DESC NULLS LAST, t.created_at DESC, t.stream_key`, [device]);
  const out = rows.map(toSummary);
  return out.some((t) => t.key === 'companion') ? out : [MAIN_FALLBACK, ...out];
}

export async function loadThread(sql: Sql, key: string, device: string): Promise<ThreadSummary | null> {
  const [row] = await sql.rows<ThreadRow>(`${THREAD_SELECT} WHERE t.stream_key = $2`, [device, key]);
  return row ? toSummary(row) : key === 'companion' ? MAIN_FALLBACK : null;
}

/** Records that a device has asked for the list, so what comes after that moment can be unread on it. */
export async function noteDevice(tx: Tx, device: string): Promise<void> {
  await tx.rows('INSERT INTO thread_devices (device) VALUES ($1) ON CONFLICT DO NOTHING', [device]);
}

const kindOf = (stream: StreamRef): ThreadKind => (stream.stream === 'companion' ? 'main' : stream.stream);
const spaceOf = (stream: StreamRef): string | null => (stream.stream === 'companion' ? null : stream.stream === 'space' ? stream.spaceId : stream.spaceId);

/** Registers a stream the first time it is used, so every conversation has a row without anyone creating it by hand. */
export async function ensureThread(tx: Tx, stream: StreamRef): Promise<void> {
  const key = threadKey(stream);
  const inserted = await tx.rows('INSERT INTO threads (stream_key, kind, space_id) VALUES ($1, $2, $3) ON CONFLICT (stream_key) DO NOTHING RETURNING 1', [key, kindOf(stream), spaceOf(stream)]);
  if (inserted.length > 0) tx.feed('thread', key, 'upsert');
}

export async function createThread(tx: Tx, req: NewThread, device: string): Promise<ThreadSummary> {
  const stream: StreamRef = { stream: 'thread', threadId: req.id, spaceId: req.spaceId };
  const key = threadKey(stream);
  const title = cleanTitle(req.title);
  const inserted = await tx.rows('INSERT INTO threads (stream_key, kind, space_id, title) VALUES ($1, $2, $3, $4) ON CONFLICT (stream_key) DO NOTHING RETURNING 1', [key, 'thread', req.spaceId, title]);
  if (inserted.length > 0) tx.feed('thread', key, 'upsert');
  const made = await loadThread(tx, key, device);
  if (!made) throw new Error(`no such thread: ${key}`);
  return made;
}

async function setPatchFields(tx: Tx, key: string, patch: ThreadPatch): Promise<void> {
  if (patch.title !== undefined) await tx.rows('UPDATE threads SET title = $2 WHERE stream_key = $1', [key, cleanTitle(patch.title)]);
  if (patch.pinned !== undefined) await tx.rows('UPDATE threads SET pinned = $2 WHERE stream_key = $1', [key, patch.pinned]);
  if (patch.archived !== undefined) {
    await tx.rows('UPDATE threads SET archived_at = CASE WHEN $2::boolean THEN COALESCE(archived_at, now()) ELSE NULL END WHERE stream_key = $1', [key, patch.archived]);
  }
}

function checkPatch(kind: ThreadKind, patch: ThreadPatch): void {
  if (patch.archived !== undefined && kind !== 'thread') throw new TypeError('Main chat and Space chats stay open. Only threads can be archived.');
  if (patch.title !== undefined && kind !== 'thread') throw new TypeError('Only threads can be renamed. A Space chat takes its Space’s name.');
}

export async function patchThread(tx: Tx, key: string, patch: ThreadPatch, device: string): Promise<ThreadSummary> {
  const [row] = await tx.rows<{ kind: ThreadKind }>('SELECT kind FROM threads WHERE stream_key = $1 FOR UPDATE', [key]);
  if (!row) throw new Error(`no such thread: ${key}`);
  checkPatch(row.kind, patch);
  await setPatchFields(tx, key, patch);
  tx.feed('thread', key, 'upsert');
  const next = await loadThread(tx, key, device);
  if (!next) throw new Error(`no such thread: ${key}`);
  return next;
}

/** Moves a device's read cursor forward to a message. It never moves back, so a late request cannot make read things unread. */
export async function markRead(tx: Tx, key: string, device: string, through: LedgerId): Promise<void> {
  const moved = await tx.rows(
    `INSERT INTO thread_reads (stream_key, device, read_through)
     SELECT $1, $2, l.at FROM ledger_active l WHERE l.id = $3 AND l.stream_key = $1
     ON CONFLICT (stream_key, device) DO UPDATE SET read_through = GREATEST(thread_reads.read_through, EXCLUDED.read_through)
     WHERE thread_reads.read_through < EXCLUDED.read_through
     RETURNING 1`,
    [key, device, through],
  );
  if (moved.length > 0) tx.feed('thread', key, 'upsert');
}

/** Tells every device that these conversations changed (a message came or went), so their unread marks follow. */
export function touchThreads(tx: Tx, keys: Iterable<string>): void {
  for (const key of keys) tx.feed('thread', key, 'upsert');
}
