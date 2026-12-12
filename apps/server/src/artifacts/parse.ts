import type { Context } from 'hono';
import type { ArtifactKind, SpaceId, StreamRef, ThreadId } from '@liberty/domain';
import { isArtifactKind } from '@liberty/domain';
import type { ArtifactQuery } from '@liberty/engine';
import { streamOf } from '../app';

export type Obj = Readonly<Record<string, unknown>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** JSON bodies stay under this; the engine enforces the exact content limit per format. */
export const MAX_JSON_BYTES = 2_500_000;

export const uuidOf = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !UUID.test(v)) throw new TypeError(`${what} must be a uuid`);
  return v;
};

export const stringOf = (v: unknown, what: string, max: number): string => {
  if (typeof v !== 'string') throw new TypeError(`${what} must be a string`);
  if (v.length > max) throw new TypeError(`${what} must be at most ${String(max)} characters`);
  return v;
};

export const intOf = (v: unknown, what: string): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) throw new TypeError(`${what} must be a positive integer`);
  return n;
};

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export async function bodyOf(c: Context): Promise<Obj> {
  const length = Number(c.req.header('content-length') ?? '0');
  if (length > MAX_JSON_BYTES) throw new TypeError('body is too large');
  try {
    const parsed: unknown = await c.req.json();
    if (!isObj(parsed)) throw new TypeError('body must be a JSON object');
    return parsed;
  } catch (error) {
    throw error instanceof TypeError ? error : new TypeError('body must be JSON');
  }
}

export function kindOf(v: unknown): ArtifactKind {
  if (!isArtifactKind(v)) throw new TypeError('kind must be a known format');
  return v;
}

export const authorOf = (v: unknown): 'user' | 'assistant' => (v === undefined || v === 'user' ? 'user' : v === 'assistant' ? 'assistant' : fail('author must be user or assistant'));
const fail = (message: string): never => {
  throw new TypeError(message);
};

const ORIGINS = ['user', 'liber', 'import'] as const;
export const originOf = (v: unknown): (typeof ORIGINS)[number] => ORIGINS.find((o) => o === v) ?? (v === undefined ? 'user' : fail('origin must be user, liber or import'));

/** `companion`, `space:<uuid>` or `thread:<uuid>`: the key Library filters by. */
export function conversationOf(key: string | undefined): StreamRef | undefined {
  if (key === undefined || key === '') return undefined;
  if (key === 'companion') return { stream: 'companion' };
  const [kind, id] = key.split(':');
  if (kind === 'space') return { stream: 'space', spaceId: uuidOf(id, 'conversation') as SpaceId };
  if (kind === 'thread') return { stream: 'thread', threadId: uuidOf(id, 'conversation') as ThreadId, spaceId: null };
  throw new TypeError('conversation must be companion, space:<id> or thread:<id>');
}

export const requiredStream = (v: unknown): StreamRef => streamOf(v ?? { stream: 'companion' });

const STATES = ['live', 'archived', 'all'] as const;

type Param = (value: string) => Partial<ArtifactQuery>;

/** Each recognised query-string name and what it means. An empty value is the same as absent. */
const PARAMS: Readonly<Record<string, Param>> = {
  q: (v) => ({ q: v.slice(0, 200) }),
  kind: (v) => ({ kind: kindOf(v) }),
  space: (v) => ({ spaceId: uuidOf(v, 'space') as SpaceId }),
  conversation: (v) => ({ stream: conversationOf(v)! }),
  state: (v) => ({ lifecycle: STATES.find((s) => s === v) ?? fail('state must be live, archived or all') }),
  review: (v) => (v === '1' ? { needsReview: true } : {}),
  limit: (v) => ({ limit: intOf(v, 'limit') }),
  after: (v) => ({ after: v.slice(0, 120) }),
};

export function queryOf(q: (name: string) => string | undefined): ArtifactQuery {
  let out: ArtifactQuery = {};
  for (const [name, parse] of Object.entries(PARAMS)) {
    const value = q(name);
    if (value) out = { ...out, ...parse(value) };
  }
  return out;
}
