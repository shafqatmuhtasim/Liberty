import type { Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { classifyDelegation, type LedgerId, type StreamRef } from '@liberty/domain';
import type { TurnTicket } from '@liberty/engine';
import type { Env } from '../app';
import { streamOf } from '../app';
import { bodyOf, decisionOf, keyOf, linesOf, newThreadOf, patchOf, splitOf, stringsOf, uuid } from './input';
import { temporaryReply, type TemporaryDeps } from './temporary';

export interface ThreadRoutesDeps {
  /** Streams a turn for a ticket, the way `/chat/say` does. */
  readonly turn: (c: Context<Env>, ticket: TurnTicket, context?: unknown, stream?: StreamRef) => Response | Promise<Response>;
  readonly allowedJobs: () => readonly string[];
  readonly onJob: () => void;
  /** Wakes the change stream after a write. */
  readonly poke: () => void;
  readonly temporary: TemporaryDeps;
}

const streamQuery = (c: Context<Env>) => {
  const kind = c.req.query('stream');
  if (!kind) return null;
  return streamOf({ stream: kind, spaceId: c.req.query('spaceId'), threadId: c.req.query('threadId') });
};

function mountRegistry(app: Hono<Env>, deps: ThreadRoutesDeps): void {
  app.get('/api/v1/threads', async (c) => c.json({ threads: await c.var.user.threads() }));

  app.post('/api/v1/threads', async (c) => {
    const thread = await c.var.user.createThread(newThreadOf(await bodyOf(c)));
    deps.poke();
    return c.json({ thread });
  });

  app.post('/api/v1/threads/split', async (c) => {
    const thread = await c.var.user.splitThread(splitOf(await bodyOf(c)));
    deps.poke();
    return c.json({ thread });
  });

  app.patch('/api/v1/threads/:key', async (c) => {
    const thread = await c.var.user.patchThread(keyOf(c.req.param('key')), patchOf(await bodyOf(c)));
    deps.poke();
    return c.json({ thread });
  });

  app.delete('/api/v1/threads/:key', async (c) => {
    await c.var.user.deleteThread(keyOf(c.req.param('key')));
    deps.poke();
    return c.json({ ok: true });
  });

  app.post('/api/v1/threads/:key/read', async (c) => {
    await c.var.user.markRead(keyOf(c.req.param('key')), uuid<LedgerId>((await bodyOf(c))['through'], 'through'));
    deps.poke();
    return c.json({ ok: true });
  });
}

function mountRecall(app: Hono<Env>, deps: ThreadRoutesDeps): void {
  app.get('/api/v1/recall', async (c) => c.json({ hits: await c.var.user.recall(c.req.query('q') ?? '', streamQuery(c)) }));

  app.post('/api/v1/threads/decisions', async (c) => {
    const decision = await c.var.user.saveDecision(decisionOf(await bodyOf(c)));
    deps.poke();
    return c.json({ decision });
  });

  app.delete('/api/v1/threads/decisions/:id', async (c) => {
    await c.var.user.deleteDecision(uuid(c.req.param('id'), 'decision id'));
    deps.poke();
    return c.json({ ok: true });
  });
}

function mountPlanAndTemporary(app: Hono<Env>, deps: ThreadRoutesDeps): void {
  /** Start for a plan. The first press streams the turn; a press after that, from any device, gets `started: false`. */
  app.post('/api/v1/chat/start', async (c) => {
    const b = await bodyOf(c);
    const stream = streamOf(b['stream']);
    const ticket = await c.var.user.startPlan(stream, uuid<LedgerId>(b['plan'], 'plan'), deps.allowedJobs());
    if (!ticket) return c.json({ started: false });
    deps.poke();
    if ('job' in ticket) {
      deps.onJob();
      return c.json({ started: true, job: ticket.job });
    }
    if ('draft' in ticket) return c.json({ started: true, ...ticket });
    return deps.turn(c, ticket, b['context'], stream);
  });

  app.post('/api/v1/chat/operator-draft', async (c) => {
    const b = await bodyOf(c);
    const text = b['text'];
    if (typeof text !== 'string' || text.length > 20_000) throw new TypeError('Invalid draft request.');
    const request = classifyDelegation(text, 'chat');
    if (request?.kind !== 'responsibility' && request?.kind !== 'reminder') throw new TypeError('Expected a reminder or responsibility.');
    await c.var.user.recordOperatorDraft(streamOf(b['stream']), uuid<string>(b['clientMessageId'], 'clientMessageId'), text);
    deps.poke();
    return c.json({ ok: true });
  });

  /** Keeps the lines the owner picked from a temporary chat. It is the only way any of that chat reaches the database. */
  app.post('/api/v1/chat/keep', async (c) => {
    const b = await bodyOf(c);
    const id = await c.var.user.saveSelection(streamOf(b['stream']), stringsOf(b['lines']));
    deps.poke();
    return c.json({ id });
  });

  /** One temporary reply. The request is read, answered and forgotten: no row, no log line, no memory pass. */
  app.post('/api/v1/chat/temporary', async (c) => {
    const lines = linesOf((await bodyOf(c))['lines']);
    return streamSSE(c, async (sse) => {
      const cancel = new AbortController();
      sse.onAbort(() => cancel.abort());
      for await (const event of temporaryReply(deps.temporary, lines, cancel.signal)) {
        await sse.writeSSE({ event: 'temporary', data: JSON.stringify(event) }).catch(() => cancel.abort());
      }
    });
  });
}

/** Conversations, plans, decisions and temporary chat: everything past the plain `say` route. */
export function mountThreadRoutes(app: Hono<Env>, deps: ThreadRoutesDeps): void {
  mountRegistry(app, deps);
  mountRecall(app, deps);
  mountPlanAndTemporary(app, deps);
}
