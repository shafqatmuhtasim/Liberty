import { hasAttachedContext } from '@liberty/domain';
import type { Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { SpaceId } from '@liberty/domain';
import type { DeviceAuth, JobChanges, JobId, JobsService, JobsUserPort, JobView } from '@liberty/engine';
import { serializeJobView } from '@liberty/engine';
import type { Env } from '../app';
import { streamOf } from '../app';

/** Wakes every idle job event stream the moment this process changes a job. */
export class JobHub {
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

export interface JobRoutesDeps {
  readonly service: JobsService;
  /** Job kinds this server has a step for. Anything else is refused at submission. */
  readonly kinds: () => readonly string[];
  /** Admission control: off refuses new jobs and keeps accepted ones readable, steerable and stoppable. */
  readonly admit?: () => boolean;
  readonly runner?: { poke(): void; interrupt(job: string): void };
  readonly hub?: JobHub;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 20_000;

type Obj = Readonly<Record<string, unknown>>;
const objOf = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const uuidOf = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !UUID.test(v)) throw new TypeError(`${what} must be a uuid`);
  return v;
};
const textOf = (v: unknown): string => {
  if (typeof v !== 'string' || v.trim() === '') throw new TypeError('text must be non-empty');
  if (v.length > MAX_TEXT) throw new TypeError(`text must be at most ${String(MAX_TEXT)} characters`);
  return v;
};
async function bodyOf(c: Context): Promise<Obj> {
  try {
    return objOf(await c.req.json());
  } catch {
    throw new TypeError('body must be JSON');
  }
}
function afterOf(raw: string | undefined): number {
  const n = Number(raw ?? '0');
  if (!Number.isSafeInteger(n) || n < 0) throw new TypeError('after must be a non-negative integer');
  return n;
}

const wireChanges = (changes: JobChanges) => ({ cursor: changes.cursor, jobs: changes.jobs.map(serializeJobView) });

/**
 * `/api/v1/jobs`: submit, read, follow, steer, stop, retry and mark seen. Mounted after the device auth
 * middleware, so every route runs as an authenticated device.
 */
export function mountJobRoutes(app: Hono<Env>, deps: JobRoutesDeps, options: { readonly pollMs: number; readonly keepaliveMs: number; readonly onChange?: () => void }): void {
  const port = (c: Context<Env>): JobsUserPort => deps.service.user(c.var.auth satisfies DeviceAuth);
  const changed = () => {
    deps.hub?.poke();
    options.onChange?.();
  };
  const jobOr404 = (c: Context<Env>, job: JobView | null) => (job ? c.json({ job: serializeJobView(job) }) : c.json({ error: 'no such job' }, 404));
  const idOf = (c: Context<Env>) => uuidOf(c.req.param('id'), 'job id') as JobId;

  app.post('/api/v1/jobs', async (c) => {
    if (deps.admit?.() === false) return c.json({ error: 'background jobs are paused on this server' }, 503);
    const b = await bodyOf(c);
    const kind = typeof b['kind'] === 'string' ? b['kind'] : '';
    if (!deps.kinds().includes(kind)) return c.json({ error: `unknown job kind ${JSON.stringify(kind)}` }, 400);
    if (kind === 'script' && hasAttachedContext(textOf(b.text))) return c.json({error:'Submit a separate owner instruction.'},400);
    const input = b.inputFile;
    if (input != null && (kind !== 'script' || typeof input !== 'object' || !('fileId' in input) || !('artifactId' in input))) return c.json({ error: 'Invalid script input' }, 400);
    if (b.artifactId != null && kind !== 'artifact' && kind !== 'script') return c.json({ error: 'This job cannot revise artifacts' }, 400);
    if (b.expectedRevision !== undefined && (!b.artifactId || !Number.isSafeInteger(b.expectedRevision) || Number(b.expectedRevision) < 1)) return c.json({ error: 'Invalid expected revision' }, 400);
    const out = await port(c).accept({
      ...(input && typeof input === 'object' && 'fileId' in input && 'artifactId' in input ? { inputFile: { artifactId: uuidOf(input.artifactId, 'input artifact'), fileId: uuidOf(input.fileId, 'input file') } } : {}),
      ...(b.artifactId == null ? {} : { artifactId: uuidOf(b.artifactId, 'artifactId'), expectedRevision: b.expectedRevision as number | undefined }),
      clientMessageId: uuidOf(b['clientMessageId'], 'clientMessageId'),
      stream: streamOf(b['stream']),
      spaceId: b['spaceId'] == null ? null : (uuidOf(b['spaceId'], 'spaceId') as SpaceId),
      kind,
      text: textOf(b['text']),
    });
    if (out.kind === 'conflict') return c.json({ error: out.why }, 409);
    if (out.kind === 'invalid') return c.json({ error: out.why }, 422);
    changed();
    deps.runner?.poke();
    return c.json({ job: serializeJobView(out.job), replay: out.replay });
  });

  app.get('/api/v1/jobs', async (c) => c.json(wireChanges(await port(c).changes(afterOf(c.req.query('after'))))));

  app.get('/api/v1/jobs/events', (c) => {
    const user = port(c);
    let cursor = afterOf(c.req.query('after'));
    return streamSSE(c, async (sse) => {
      const gone = new AbortController();
      sse.onAbort(() => gone.abort());
      let quietSince = Date.now();
      let first = true;
      await sse.write(': live\n\n');
      while (!gone.signal.aborted) {
        const changes = await user.changes(cursor);
        if (first || changes.cursor !== cursor) {
          await sse.writeSSE({ event: 'jobs', data: JSON.stringify(wireChanges(changes)) });
          cursor = changes.cursor;
          first = false;
          quietSince = Date.now();
        } else if (Date.now() - quietSince >= options.keepaliveMs) {
          await sse.write(': keepalive\n\n');
          quietSince = Date.now();
        }
        await (deps.hub ? deps.hub.wait(Math.min(options.pollMs, options.keepaliveMs), gone.signal) : new Promise((r) => setTimeout(r, options.pollMs)));
      }
    });
  });

  app.get('/api/v1/jobs/:id', async (c) => jobOr404(c, await port(c).get(idOf(c))));

  app.post('/api/v1/jobs/:id/steer', async (c) => {
    const b = await bodyOf(c);
    const out = await port(c).steer(idOf(c), { clientMessageId: uuidOf(b['clientMessageId'], 'clientMessageId'), text: textOf(b['text']) });
    if (out.kind === 'not_found') return c.json({ error: 'no such job' }, 404);
    if (out.kind === 'conflict') return c.json({ error: out.why }, 409);
    if (out.kind === 'finished') return c.json({ error: 'finished', job: serializeJobView(out.job) }, 409);
    changed();
    if (!out.replay) deps.runner?.poke();
    return c.json({ job: serializeJobView(out.job), replay: out.replay });
  });

  app.post('/api/v1/jobs/:id/stop', async (c) => {
    const id = idOf(c);
    const job = await port(c).stop(id);
    deps.runner?.interrupt(id);
    changed();
    return jobOr404(c, job);
  });

  app.post('/api/v1/jobs/:id/retry', async (c) => {
    const job = await port(c).retry(idOf(c));
    changed();
    deps.runner?.poke();
    return jobOr404(c, job);
  });

  app.post('/api/v1/jobs/:id/seen', async (c) => {
    const job = await port(c).seen(idOf(c));
    changed();
    return jobOr404(c, job);
  });
}
