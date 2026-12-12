import type { Context } from 'hono';
import type { DecisionDraft, LedgerId, NewThread, SpaceId, SplitRequest, TemporaryLine, ThreadId, ThreadPatch } from '@liberty/domain';
import { TEMPORARY_LINES_MAX, TEMPORARY_TEXT_MAX, streamOfKey } from '@liberty/domain';
import { streamOf } from '../app';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINES_TOTAL_MAX = 32_000;

type Obj = Readonly<Record<string, unknown>>;

/** A refusal the error handler turns into a 400. */
const refuse = (message: string): never => {
  throw new TypeError(message);
};

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, what: string): Obj => (isObj(v) ? v : refuse(`${what} must be an object`));
const uuid = <T extends string>(v: unknown, what: string): T => (typeof v === 'string' && UUID.test(v) ? (v as T) : refuse(`${what} must be a uuid`));
const text = (v: unknown, what: string, max: number): string => (typeof v === 'string' && v.length <= max ? v : refuse(`${what} must be text of at most ${String(max)} characters`));

export async function bodyOf(c: Context): Promise<Obj> {
  try {
    return obj(await c.req.json(), 'body');
  } catch (error) {
    return error instanceof TypeError ? refuse(error.message) : refuse('body must be JSON');
  }
}

/** A registry key from a URL: `companion`, `space:<uuid>` or `thread:<uuid>`. Anything else is refused. */
export function keyOf(raw: string): string {
  const stream = streamOfKey(raw);
  if (!stream) return refuse('unknown conversation');
  if (stream.stream === 'space') uuid(stream.spaceId, 'space id');
  if (stream.stream === 'thread') uuid(stream.threadId, 'thread id');
  return raw;
}

const spaceOrNull = (v: unknown): SpaceId | null => (v == null ? null : uuid<SpaceId>(v, 'spaceId'));

export function newThreadOf(raw: Obj): NewThread {
  return { id: uuid<ThreadId>(raw['id'], 'id'), title: text(raw['title'] ?? '', 'title', 400), spaceId: spaceOrNull(raw['spaceId']) };
}

export function patchOf(raw: Obj): ThreadPatch {
  const patch: { title?: string | null; pinned?: boolean; archived?: boolean } = {};
  if ('title' in raw) patch.title = raw['title'] === null ? null : text(raw['title'], 'title', 400);
  for (const flag of ['pinned', 'archived'] as const) {
    if (!(flag in raw)) continue;
    const value = raw[flag];
    if (typeof value !== 'boolean') refuse(`${flag} must be true or false`);
    patch[flag] = value as boolean;
  }
  return Object.keys(patch).length > 0 ? patch : refuse('nothing to change');
}

const ledgerIds = (v: unknown): LedgerId[] => {
  if (!Array.isArray(v)) return refuse('ledgerIds must be a list');
  return v.map((id) => uuid<LedgerId>(id, 'ledgerIds'));
};

export function splitOf(raw: Obj): SplitRequest {
  const mode = raw['mode'];
  if (mode !== 'selected' && mode !== 'branch') refuse('mode must be selected or branch');
  return {
    id: uuid<ThreadId>(raw['id'], 'id'),
    title: text(raw['title'] ?? '', 'title', 400),
    from: streamOf(raw['from']),
    mode: mode as 'selected' | 'branch',
    ledgerIds: ledgerIds(raw['ledgerIds']),
  };
}

export function decisionOf(raw: Obj): DecisionDraft {
  return {
    id: uuid(raw['id'], 'id'),
    stream: streamOf(raw['stream']),
    title: text(raw['title'], 'title', 400),
    body: text(raw['body'], 'body', 4_000),
    sources: ledgerIds(raw['sources']),
  };
}

export function linesOf(raw: unknown): TemporaryLine[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > TEMPORARY_LINES_MAX) return refuse(`send between 1 and ${String(TEMPORARY_LINES_MAX)} lines`);
  const lines = raw.map((entry): TemporaryLine => {
    const line = obj(entry, 'line');
    const role = line['role'];
    if (role !== 'user' && role !== 'assistant') refuse('role must be user or assistant');
    const said = text(line['text'], 'text', TEMPORARY_TEXT_MAX);
    return { role: role as TemporaryLine['role'], text: said };
  });
  if (lines.at(-1)?.role !== 'user' || lines.at(-1)?.text.trim() === '') refuse('the last line must be yours');
  if (lines.reduce((sum, line) => sum + line.text.length, 0) > LINES_TOTAL_MAX) refuse('that chat is too long to send');
  return lines;
}

export const stringsOf = (raw: unknown): string[] => {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > TEMPORARY_LINES_MAX) return refuse('choose what to keep');
  return raw.map((line) => text(line, 'line', TEMPORARY_TEXT_MAX));
};

export { obj, uuid };
