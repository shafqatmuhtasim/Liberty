import type { Context } from 'hono';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import type {
  CommandId,
  Decision,
  DeviceId,
  ForgetTarget,
  Instant,
  ItemId,
  LedgerId,
  LockdownStatus,
  MetricName,
  NonEmpty,
  PrivilegedIntent,
  StateVersion,
  StreamRef,
  TighteningEdit,
  UserInput,
} from '@liberty/domain';
import { clampRemoteTighten, METRICS, parseTighteningEdits } from '@liberty/domain';
import type { DeviceAuth, Engine, TurnTicket, UserPort } from '@liberty/engine';
import { mintDeviceAuth, serializeCardView } from '@liberty/engine';
import type { Liber } from '@liberty/liber';
import { applyTightening, OPEN_STATUS, settle } from './lockdown';

export interface ServerDeps {
  readonly engine: Engine;
  readonly liber: Liber;
  /** Runs registered external connectors via packages/mirror and returns synced/summarized counts. */
  readonly syncMirror?: () => Promise<{ readonly synced: number; readonly summarized: number }>;
  /** Browser origins allowed to call the API. Defaults to the local Vite dev server. */
  readonly corsOrigins?: readonly string[];
  /** `simulate` applies relayed tightening to the status itself, for dev runs with no PC guard attached. */
  readonly lockdown?: 'simulate' | 'relay';
  /** How often an idle `/events` stream re-checks the feed for writes made by other processes. */
  readonly pollMs?: number;
  readonly keepaliveMs?: number;
  readonly now?: () => Date;
}

export const DEFAULT_CORS_ORIGINS = ['http://localhost:4174', 'http://127.0.0.1:4174'] as const;

class BadRequest extends Error {}
const bad = (message: string): never => {
  throw new BadRequest(message);
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE = /^[\w.:-]{1,64}$/;
const VIA: ReadonlySet<string> = new Set(['typed', 'voice', 'spotlight'] satisfies UserInput['via'][]);
const CONFIRMABLE: ReadonlySet<string> = new Set(['trigger.put', 'trigger.remove', 'outbox.send', 'policy.put', 'connector.put'] satisfies PrivilegedIntent['do'][]);

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, what: string): Obj => (isObj(v) ? v : bad(`${what} must be an object`));
const uuid = <T extends string>(v: unknown, what: string): T => (typeof v === 'string' && UUID.test(v) ? (v as T) : bad(`${what} must be a uuid`));

function version(raw: string | undefined): StateVersion {
  const n = Number(raw ?? '0');
  return Number.isSafeInteger(n) && n >= 0 ? (n as StateVersion) : bad('since must be a non-negative integer');
}

function streamOf(raw: unknown): StreamRef {
  const s = obj(raw, 'stream');
  switch (s['stream']) {
    case 'companion':
      return { stream: 'companion' };
    case 'space':
      return { stream: 'space', spaceId: uuid(s['spaceId'], 'stream.spaceId') };
    case 'thread':
      return { stream: 'thread', threadId: uuid(s['threadId'], 'stream.threadId'), spaceId: s['spaceId'] == null ? null : uuid(s['spaceId'], 'stream.spaceId') };
    default:
      return bad('stream.stream must be companion, space or thread');
  }
}

function streamFromQuery(q: (k: string) => string | undefined): StreamRef {
  return streamOf({ stream: q('stream'), spaceId: q('spaceId'), threadId: q('threadId') });
}

function inputOf(raw: unknown): UserInput {
  const i = obj(raw, 'input');
  const text = typeof i['text'] === 'string' && i['text'].trim() !== '' ? i['text'] : bad('input.text must be non-empty');
  const via = i['via'] === undefined ? 'typed' : typeof i['via'] === 'string' && VIA.has(i['via']) ? (i['via'] as UserInput['via']) : bad('input.via is invalid');
  return { text, via, clientMessageId: uuid<CommandId>(i['clientMessageId'], 'input.clientMessageId') };
}

function decisionOf(raw: unknown): Decision {
  const d = obj(raw, 'decision');
  if (d['accept'] === false) return { accept: false };
  if (d['accept'] !== true) return bad('decision.accept must be a boolean');
  return d['retyped'] === undefined ? { accept: true } : { accept: true, retyped: obj(d['retyped'], 'decision.retyped') };
}

function forgetOf(raw: unknown): ForgetTarget {
  const t = obj(raw, 'target');
  if (t['kind'] !== 'ledger' && t['kind'] !== 'card') return bad('kind must be ledger or card');
  return { kind: t['kind'], id: uuid(t['id'], 'id') } as ForgetTarget;
}

async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return bad('body must be JSON');
  }
}

/** Wakes every idle `/events` stream the moment this process writes. */
class ChangeHub {
  readonly #waiting = new Set<() => void>();
  poke(): void {
    for (const wake of this.#waiting) wake();
    this.#waiting.clear();
  }
  wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#waiting.delete(done);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.#waiting.add(done);
      signal.addEventListener('abort', done, { once: true });
    });
  }
}

type Env = { Variables: { user: UserPort; auth: DeviceAuth } };

export function createServerApp(deps: ServerDeps): Hono<Env> {
  const { engine, liber } = deps;
  const now = () => (deps.now?.() ?? new Date()).toISOString() as Instant;
  const pollMs = deps.pollMs ?? 2_000;
  const keepaliveMs = deps.keepaliveMs ?? 15_000;
  const hub = new ChangeHub();
  const auths = new Map<string, DeviceAuth>();
  let lockdown: LockdownStatus = OPEN_STATUS;

  const app = new Hono<Env>();
  app.use('*', cors({ origin: [...(deps.corsOrigins ?? DEFAULT_CORS_ORIGINS)], allowHeaders: ['content-type', 'accept', 'x-liberty-device'], allowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'] }));

  app.onError((error, c) => {
    if (error instanceof BadRequest || error instanceof TypeError) return c.json({ error: error.message }, 400);
    if (error.message.startsWith('no such ')) return c.json({ error: error.message }, 404);
    console.error('[liberty] request failed', error);
    return c.json({ error: error.message }, 500);
  });

  app.get('/api/v1/health', (c) => c.json({ ok: true, at: now(), quarantined: liber.quarantined() }));

  /** Dev auth: the device names itself. A real deployment puts pairing in front of this. */
  app.use('/api/v1/*', async (c, next) => {
    const device = c.req.header('x-liberty-device') ?? c.req.query('device') ?? 'web';
    if (!DEVICE.test(device)) return c.json({ error: 'x-liberty-device is invalid' }, 400);
    let auth = auths.get(device);
    if (!auth) auths.set(device, (auth = mintDeviceAuth(device as DeviceId)));
    c.set('auth', auth);
    c.set('user', engine.user(auth));
    await next();
  });

  const tighten = async (user: UserPort, raw: unknown) => {
    const parsed = parseTighteningEdits(raw);
    if ('issues' in parsed) return bad(parsed.issues.join('; '));
    const at = now();
    const edits: NonEmpty<TighteningEdit> = clampRemoteTighten(parsed, at);
    const relayed = await user.relayTighten(edits);
    if (deps.lockdown === 'relay') return { result: relayed, status: settle(lockdown, at) };
    lockdown = applyTightening(lockdown, edits, at);
    await engine.device(mintDeviceAuth('dev-guard' as DeviceId)).replicateLockdown(lockdown);
    return { result: 'applied' as const, status: lockdown };
  };

  const turn = (c: Context<Env>, ticket: TurnTicket) =>
    streamSSE(
      c,
      async (sse) => {
        const cancel = new AbortController();
        sse.onAbort(() => cancel.abort());
        let open = true;
        // The turn runs to its end even if the client leaves, so the reply is finished and stored.
        for await (const ev of liber.respond(ticket, cancel.signal)) {
          if (ev.ev === 'outcome' || ev.ev === 'done') hub.poke();
          if (!open) continue;
          await sse.writeSSE({ event: 'turn', data: JSON.stringify(ev) }).catch(() => (open = false));
        }
        hub.poke();
      },
      async (error, sse) => {
        console.error('[liberty] turn failed', error);
        await sse.writeSSE({ event: 'turn', data: JSON.stringify({ ev: 'interrupted', why: 'backend_lost' }) });
      },
    );

  app.get('/api/v1/changes', async (c) => c.json(await c.var.user.changes(version(c.req.query('since')))));

  app.get('/api/v1/cards', async (c) => {
    const rawSpace = c.req.query('spaceId');
    const spaceId = rawSpace ? uuid<ItemId<'space'>>(rawSpace, 'spaceId') : undefined;
    const cards = await c.var.user.cards(spaceId);
    return c.json({ cards: cards.map(serializeCardView) });
  });

  app.post('/api/v1/mirror/sync', async (c) => {
    if (!deps.syncMirror) return c.json({ synced: 0, summarized: 0 });
    const res = await deps.syncMirror();
    hub.poke();
    return c.json(res);
  });

  app.get('/api/v1/events', (c) => {
    const since = version(c.req.query('since'));
    const user = c.var.user;
    return streamSSE(c, async (sse) => {
      const gone = new AbortController();
      sse.onAbort(() => gone.abort());
      let cursor = since;
      let quietSince = Date.now();
      await sse.write(': live\n\n');
      while (!gone.signal.aborted) {
        const delta = await user.changes(cursor);
        if (delta.to > cursor || delta.reset) {
          await sse.writeSSE({ event: 'delta', data: JSON.stringify(delta) });
          cursor = delta.to;
          quietSince = Date.now();
        } else if (Date.now() - quietSince >= keepaliveMs) {
          await sse.write(': keepalive\n\n');
          quietSince = Date.now();
        }
        await hub.wait(Math.min(pollMs, keepaliveMs), gone.signal);
      }
    });
  });

  app.post('/api/v1/submit', async (c) => {
    const set = obj(await body(c), 'change set');
    uuid(set['commandId'], 'commandId');
    if (!Array.isArray(set['ops']) || set['ops'].length === 0) bad('ops must be a non-empty array');
    const outcome = await c.var.user.submit(set as never);
    hub.poke();
    return c.json(outcome);
  });

  app.post('/api/v1/undo', async (c) => {
    const b = obj(await body(c), 'body');
    const only = b['onlyItemId'] == null ? undefined : uuid<ItemId>(b['onlyItemId'], 'onlyItemId');
    const outcome = await c.var.user.undo(uuid(b['targetCommandId'], 'targetCommandId'), uuid(b['undoCommandId'], 'undoCommandId'), only);
    hub.poke();
    return c.json(outcome);
  });

  app.post('/api/v1/proposals/:id/decide', async (c) => {
    const outcome = await c.var.user.decide(uuid(c.req.param('id'), 'proposal id'), decisionOf(await body(c)));
    hub.poke();
    return c.json(outcome);
  });

  app.post('/api/v1/forget', async (c) => {
    const report = await c.var.user.forget(forgetOf(await body(c)));
    hub.poke();
    return c.json(report);
  });

  app.post('/api/v1/items/:id/resolve-review', async (c) => {
    const choice = obj(await body(c), 'body')['choice'];
    if (choice !== 'keep' && choice !== 'delete') bad('choice must be keep or delete');
    await c.var.user.resolveReview(uuid(c.req.param('id'), 'item id'), choice as 'keep' | 'delete');
    hub.poke();
    return c.json({ ok: true });
  });

  /** A confirm card drafted as `lock.tighten` goes to the lockdown bridge, like the Lockdown room's own button. */
  app.post('/api/v1/confirm', async (c) => {
    const intent = obj(await body(c), 'intent');
    if (intent['do'] === 'lock.tighten') {
      await tighten(c.var.user, intent['edits']);
      return c.json({ applied: true });
    }
    if (typeof intent['do'] !== 'string' || !CONFIRMABLE.has(intent['do'])) bad('unknown intent');
    return c.json(await c.var.user.confirm(intent as PrivilegedIntent));
  });

  app.get('/api/v1/history', async (c) => {
    const before = c.req.query('before');
    const messages = await c.var.user.history(streamFromQuery((k) => c.req.query(k)), before ? uuid<LedgerId>(before, 'before') : null);
    return c.json({ messages });
  });

  app.post('/api/v1/chat/say', async (c) => {
    const b = obj(await body(c), 'body');
    const ticket = await c.var.user.say(streamOf(b['stream']), inputOf(b['input']));
    hub.poke();
    return turn(c, ticket);
  });

  app.post('/api/v1/chat/capture', async (c) => {
    const b = obj(await body(c), 'body');
    const text = typeof b['text'] === 'string' && b['text'].trim() !== '' ? b['text'] : bad('text must be non-empty');
    const url = b['url'] == null ? null : typeof b['url'] === 'string' ? b['url'] : bad('url must be a string');
    const ticket = await c.var.user.capture(streamOf(b['stream']), { text, url });
    hub.poke();
    return turn(c, ticket);
  });

  app.post('/api/v1/chat/pull-card', async (c) => {
    const b = obj(await body(c), 'body');
    await c.var.user.pullCard(streamOf(b['stream']), uuid(b['card'], 'card'));
    hub.poke();
    return c.json({ ok: true });
  });

  app.post('/api/v1/chat/clean-reset', async (c) => {
    const sessionId = await c.var.user.cleanReset(streamOf(obj(await body(c), 'body')['stream']));
    return c.json({ sessionId });
  });

  app.get('/api/v1/metrics/:name', async (c) => {
    const name = c.req.param('name');
    if (!(METRICS as readonly string[]).includes(name)) bad(`metric must be one of ${METRICS.join(', ')}`);
    const days = Number(c.req.query('days') ?? '7');
    if (!Number.isInteger(days) || days < 1 || days > 366) bad('days must be an integer in [1, 366]');
    return c.json(await c.var.user.metric(name as MetricName, days));
  });

  app.get('/api/v1/lockdown/status', (c) => c.json(settle(lockdown, now())));

  app.post('/api/v1/lockdown/tighten', async (c) => c.json(await tighten(c.var.user, obj(await body(c), 'body')['edits'])));

  /** The PC guard pushes its own status here; the guard stays the owner, this is the replica. */
  app.put('/api/v1/lockdown/replica', async (c) => {
    const status = obj(await body(c), 'status') as unknown as LockdownStatus;
    if (!isObj(status.lock) || (status.lock.state !== 'open' && status.lock.state !== 'locked')) bad('status.lock is invalid');
    lockdown = status;
    await engine.device(c.var.auth).replicateLockdown(status);
    return c.json({ ok: true });
  });

  return app;
}
