import type { Context, Hono } from 'hono';
import type { DecisionView, GrantRequest, ProposalInput, TransitionResult } from '@liberty/engine';
import type { Env } from '../app';
import type { DecisionService } from './service';

export interface DecisionRoutesDeps {
  readonly service: DecisionService;
}

type Obj = Readonly<Record<string, unknown>>;
class BadBody extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPES = ['attention', 'open', 'recent', 'all'] as const;
type Scope = (typeof SCOPES)[number];

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const optString = (v: unknown, what: string, max = 2_000): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || v.length > max) throw new BadBody(`${what} must be text of at most ${String(max)} characters`);
  return v;
};
const reqString = (v: unknown, what: string, max = 2_000): string => {
  const out = optString(v, what, max);
  if (out === undefined || out.trim() === '') throw new BadBody(`${what} is required`);
  return out;
};

async function bodyOf(c: Context): Promise<Obj> {
  try {
    const raw: unknown = await c.req.json();
    if (isObj(raw)) return raw;
  } catch {
    // falls through to the same error
  }
  throw new BadBody('body must be a JSON object');
}

function idOf(c: Context<Env>): string {
  const id = c.req.param('id') ?? '';
  if (!UUID.test(id)) throw new BadBody('id must be a uuid');
  return id;
}

function evidenceOf(raw: unknown): ProposalInput['evidence'] {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > 10) throw new BadBody('evidence must be a short list');
  return raw.map((entry) => {
    if (!isObj(entry)) throw new BadBody('each evidence entry must be an object');
    return { label: reqString(entry['label'], 'evidence label', 300), url: optString(entry['url'], 'evidence url') ?? null, note: optString(entry['note'], 'evidence note') ?? null };
  });
}

function requestOf(b: Obj): Omit<ProposalInput, 'origin'> {
  const targetRevision = optString(b['targetRevision'], 'targetRevision', 200);
  const reason = optString(b['reason'], 'reason');
  const evidence = evidenceOf(b['evidence']);
  return {
    requestId: reqString(b['requestId'], 'requestId', 200),
    account: reqString(b['account'], 'account', 400),
    operation: reqString(b['operation'], 'operation', 200),
    payload: b['payload'],
    ...(targetRevision === undefined ? {} : { targetRevision }),
    ...(reason === undefined ? {} : { reason }),
    ...(evidence === undefined ? {} : { evidence }),
  };
}

const stringList = (raw: unknown, what: string): readonly string[] | null => {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || raw.length > 50 || !raw.every((v) => typeof v === 'string' && v.length <= 400)) throw new BadBody(`${what} must be a short list of text`);
  return raw as string[];
};

function grantOf(b: Obj): GrantRequest {
  const maxUses = b['maxUses'];
  if (maxUses !== undefined && maxUses !== null && typeof maxUses !== 'number') throw new BadBody('maxUses must be a number');
  const note = optString(b['note'], 'note', 500);
  return {
    account: reqString(b['account'], 'account', 400),
    operation: reqString(b['operation'], 'operation', 200),
    targets: stringList(b['targets'], 'targets'),
    recipients: stringList(b['recipients'], 'recipients'),
    maxUses: maxUses ?? null,
    expiresAt: reqString(b['expiresAt'], 'expiresAt', 64),
    ...(note === undefined ? {} : { note }),
  };
}

function growOf(raw: unknown): { readonly days: number; readonly maxUses: number | null } | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObj(raw) || typeof raw['days'] !== 'number' || !Number.isFinite(raw['days'])) throw new BadBody('grant.days must be a number');
  const maxUses = raw['maxUses'];
  if (maxUses !== undefined && maxUses !== null && typeof maxUses !== 'number') throw new BadBody('grant.maxUses must be a number');
  return { days: raw['days'], maxUses: maxUses ?? null };
}

function changesOf(raw: unknown): Readonly<Record<string, string>> {
  if (!isObj(raw)) throw new BadBody('changes must be an object');
  const entries = Object.entries(raw);
  if (entries.length === 0 || entries.length > 20 || !entries.every(([, v]) => typeof v === 'string' && v.length <= 50_000)) throw new BadBody('changes must be a short list of text fields');
  return Object.fromEntries(entries) as Record<string, string>;
}

const STATUS: Readonly<Record<string, 400 | 403 | 404 | 409 | 422 | 503>> = {
  missing: 404,
  not_pending: 409,
  changed: 409,
  expired: 409,
  retarget: 409,
  conflict: 409,
  not_allowed: 403,
  unavailable: 503,
  invalid: 422,
  unknown_account: 422,
  unknown_operation: 422,
};

function answer(c: Context<Env>, out: TransitionResult) {
  if (out.kind !== 'refused') return c.json({ result: out.kind, decision: out.decision });
  return c.json({ error: out.why, issues: out.issues, decision: out.decision }, STATUS[out.why] ?? 400);
}

const decisionOr404 = (c: Context<Env>, decision: DecisionView | null) => (decision === null ? c.json({ error: 'missing' }, 404) : c.json({ decision }));

/**
 * `/api/v1/decisions` and `/api/v1/decision-grants`. Mounted after the device auth middleware, so every route is the
 * signed-in owner. Liber, the pipeline and skills have no route here: they can only propose in process, which grants nothing.
 */
export function mountDecisionRoutes(app: Hono<Env>, deps: DecisionRoutesDeps): void {
  const { service } = deps;
  /** A malformed request is the caller's mistake: 400, never a server error. */
  const safe = (handler: (c: Context<Env>) => Response | Promise<Response>) => async (c: Context<Env>): Promise<Response> => {
    try {
      return await handler(c);
    } catch (error) {
      if (error instanceof BadBody) return c.json({ error: 'invalid', issues: [error.message] }, 400);
      throw error;
    }
  };
  const get = (path: string, handler: (c: Context<Env>) => Response | Promise<Response>) => app.get(path, safe(handler));
  const post = (path: string, handler: (c: Context<Env>) => Response | Promise<Response>) => app.post(path, safe(handler));


  get('/api/v1/decisions', async (c) => {
    const scope = SCOPES.includes(c.req.query('scope') as Scope) ? (c.req.query('scope') as Scope) : 'attention';
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? '50') || 50));
    return c.json({ decisions: await service.list(c.var.auth, { scope, limit }) });
  });
  get('/api/v1/decisions/offered', async (c) => c.json({ accounts: await service.offered(c.var.auth) }));
  get('/api/v1/decisions/:id', async (c) => decisionOr404(c, await service.get(c.var.auth, idOf(c))));

  post('/api/v1/decisions', async (c) => {
    const out = await service.propose(c.var.auth, requestOf(await bodyOf(c)));
    if (out.kind === 'refused') return c.json({ error: out.why, issues: out.issues }, STATUS[out.why] ?? 400);
    return c.json({ result: out.kind, decision: out.decision }, out.kind === 'created' ? 201 : 200);
  });

  post('/api/v1/decisions/:id/approve', async (c) => {
    const b = await bodyOf(c);
    return answer(c, await service.approve(c.var.auth, idOf(c), reqString(b['hash'], 'hash', 200), growOf(b['grant'])));
  });
  post('/api/v1/decisions/:id/edit', async (c) => {
    const b = await bodyOf(c);
    return answer(c, await service.edit(c.var.auth, idOf(c), { hash: reqString(b['hash'], 'hash', 200), changes: changesOf(b['changes']) }));
  });
  post('/api/v1/decisions/:id/deny', async (c) => {
    const b = await bodyOf(c).catch((): Obj => ({}));
    return answer(c, await service.deny(c.var.auth, idOf(c), optString(b['hash'], 'hash', 200)));
  });
  post('/api/v1/decisions/:id/retry', async (c) => answer(c, await service.retry(c.var.auth, idOf(c))));
  post('/api/v1/decisions/:id/verify', async (c) => decisionOr404(c, await service.verify(c.var.auth, idOf(c))));

  get('/api/v1/decision-grants', async (c) => c.json({ grants: await service.grants(c.var.auth) }));
  post('/api/v1/decision-grants', async (c) => {
    const out = await service.createGrant(c.var.auth, grantOf(await bodyOf(c)));
    return out.kind === 'created' ? c.json({ grant: out.grant }, 201) : c.json({ error: out.why, issues: out.issues }, STATUS[out.why] ?? 400);
  });
  post('/api/v1/decision-grants/:id/revoke', async (c) => {
    const grant = await service.revokeGrant(c.var.auth, idOf(c));
    return grant === null ? c.json({ error: 'missing' }, 404) : c.json({ grant });
  });
}
