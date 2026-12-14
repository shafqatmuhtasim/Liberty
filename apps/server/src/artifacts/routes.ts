import type { Context, Hono } from 'hono';
import { exportArtifact } from '@liberty/domain';
import type { ArtifactResult, ArtifactsPort, ArtifactsService, DeviceAuth, SaveInput } from '@liberty/engine';
import type { Env } from '../app';
import { CapacityPause } from '../operator/capacity';
import type { OperatorCapacity } from '../operator/capacity';
import { draftArtifactOutput } from '../runtime/artifact-ops';
import { authorOf, bodyOf, intOf, kindOf, originOf, queryOf, requiredStream, stringOf, uuidOf } from './parse';
import type { Obj } from './parse';

export interface ArtifactRoutesDeps {
  readonly service: ArtifactsService;
  /** The shared operator capacity. Drafting waits for it and never runs during a live turn. */
  readonly capacity: Pick<OperatorCapacity, 'analyze'>;
  readonly onChange?: () => void;
}

const MAX_FILE = 5_242_880;
const MAX_INSTRUCTION = 4_000;
const DRAFT_MS = 120_000;

/** Responses that carry the owner's stored words never run in Liberty's origin, even if navigated to. */
const SAFE_HEADERS = { 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'", 'cache-control': 'private, no-store' } as const;

function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** Maps an engine outcome to HTTP: a conflict returns the current head so the editor can merge instead of overwrite. */
function respond(c: Context<Env>, result: ArtifactResult) {
  switch (result.kind) {
    case 'saved':
      return c.json({ artifact: result.artifact, replay: result.replay });
    case 'conflict':
      return c.json({ code: 'conflict', currentRevision: result.headRev, currentUpdatedAt: result.head.updatedAt, currentBody: result.head.body, error: 'conflict', headRev: result.headRev, head: result.head }, 409);
    case 'invalid':
      return c.json({ error: result.error }, 422);
    case 'limit':
      return c.json({ error: result.error }, 413);
    case 'gone':
      return c.json({ error: 'This output was deleted.' }, 410);
    case 'not_found':
      return c.json({ error: 'no such output' }, 404);
  }
}

const sourcesOf = (b: Obj): { readonly sources?: unknown } => (b['sources'] === undefined ? {} : { sources: b['sources'] });

function saveInputOf(b: Obj): SaveInput {
  const key = b['revisionKey'] === undefined ? undefined : stringOf(b['revisionKey'], 'revisionKey', 100);
  const note = b['note'] === undefined ? undefined : stringOf(b['note'], 'note', 300);
  return {
    expectedRev: intOf(b['expectedRevision'] ?? b['expectedRev'], 'expectedRevision'),
    title: stringOf(b['title'], 'title', 400),
    body: stringOf(b['body'], 'body', 2_000_000),
    author: authorOf(b['author']),
    ...(key === undefined ? {} : { revisionKey: key }),
    ...(note === undefined ? {} : { note }),
    ...(sourcesOf(b) as { sources?: never }),
  };
}

/** The error the owner can act on: capacity waits are 503, a bad draft is 422, anything else is ours. */
function draftError(c: Context<Env>, error: unknown) {
  if (error instanceof CapacityPause) return c.json({ error: error.message }, 503);
  if (error instanceof Error && !(error instanceof TypeError)) return c.json({ error: error.message }, 422);
  throw error;
}

export function mountArtifactRoutes(app: Hono<Env>, deps: ArtifactRoutesDeps): void {
  const port = (c: Context<Env>): ArtifactsPort => deps.service(c.var.auth satisfies DeviceAuth);
  const idOf = (c: Context<Env>) => uuidOf(c.req.param('id'), 'output id');
  const changed = <T>(value: T): T => {
    deps.onChange?.();
    return value;
  };
  const found = <T>(c: Context<Env>, value: T | null, key: string) => (value === null ? c.json({ error: 'no such output' }, 404) : c.json({ [key]: value }));
  const signalOf = (c: Context<Env>) => AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(DRAFT_MS)]);

  app.get('/api/v1/artifacts', async (c) => c.json(await port(c).list(queryOf((name) => c.req.query(name)))));

  app.post('/api/v1/artifacts', async (c) => {
    const b = await bodyOf(c);
    const result = await port(c).create({
      kind: kindOf(b['kind']),
      title: stringOf(b['title'], 'title', 400),
      body: stringOf(b['body'], 'body', 2_000_000),
      spaceId: b['spaceId'] == null ? null : (uuidOf(b['spaceId'], 'spaceId') as never),
      stream: requiredStream(b['stream']),
      origin: originOf(b['origin']),
      author: authorOf(b['author']),
      ...(b['id'] === undefined ? {} : { id: uuidOf(b['id'], 'id') }),
      ...(b['note'] === undefined ? {} : { note: stringOf(b['note'], 'note', 300) }),
      ...(sourcesOf(b) as { sources?: never }),
    });
    return respond(c, changed(result));
  });

  app.post('/api/v1/artifacts/draft', async (c) => {
    const b = await bodyOf(c);
    try {
      const draft = await draftArtifactOutput(deps.capacity, stringOf(b['instruction'], 'instruction', MAX_INSTRUCTION), signalOf(c));
      return c.json({ draft });
    } catch (error) {
      return draftError(c, error);
    }
  });

  app.get('/api/v1/artifacts/:id', async (c) => found(c, await port(c).get(idOf(c)), 'artifact'));

  app.patch('/api/v1/artifacts/:id', async (c) => respond(c, changed(await port(c).save(idOf(c), saveInputOf(await bodyOf(c))))));
  app.put('/api/v1/artifacts/:id', async (c) => respond(c, changed(await port(c).save(idOf(c), saveInputOf(await bodyOf(c))))));

  app.get('/api/v1/artifacts/:id/revisions', async (c) => found(c, await port(c).revisions(idOf(c)), 'revisions'));

  app.get('/api/v1/artifacts/:id/revisions/:rev', async (c) => found(c, await port(c).revision(idOf(c), intOf(c.req.param('rev'), 'rev')), 'revision'));

  app.post('/api/v1/artifacts/:id/restore', async (c) => {
    const b = await bodyOf(c);
    return respond(c, changed(await port(c).restore(idOf(c), intOf(b['rev'], 'rev'), intOf(b['expectedRevision'] ?? b['expectedRev'], 'expectedRevision'))));
  });

  /** AI revision: the draft is built from the output's head and returned for the owner to review. Saving it is a separate, conflict-checked write. */
  app.post('/api/v1/artifacts/:id/revise', async (c) => {
    const b = await bodyOf(c);
    const art = await port(c).get(idOf(c));
    if (!art || art.lifecycle !== 'live' || art.needsReview) return c.json({ error: 'no such output' }, 404);
    const expected = b.expectedRevision ?? b.expectedRev;
    if (expected !== undefined && intOf(expected,'expectedRevision') !== art.headRev) return respond(c, {kind:'conflict', headRev:art.headRev,head:art});
    try {
      const draft = await draftArtifactOutput(deps.capacity, stringOf(b['instruction'], 'instruction', MAX_INSTRUCTION), signalOf(c), { title: art.title, body: art.body, format: art.kind });
      const latest = await port(c).get(art.id);
      if (!latest) return c.json({error:'no such output'},404);
      if (latest.headRev !== art.headRev) return respond(c,{kind:'conflict',headRev:latest.headRev,head:latest});
      return c.json({ draft, baseRev: art.headRev });
    } catch (error) {
      return draftError(c, error);
    }
  });

  app.post('/api/v1/artifacts/:id/archive', async (c) => found(c, changed(await port(c).setArchived(idOf(c), (await bodyOf(c))['archived'] !== false)), 'artifact'));

  app.post('/api/v1/artifacts/:id/review', async (c) => found(c, changed(await port(c).resolveReview(idOf(c))), 'artifact'));

  app.post('/api/v1/artifacts/:id/link', async (c) => {
    const linked = await port(c).link(idOf(c), requiredStream((await bodyOf(c))['stream']));
    return linked ? c.json({ ok: true }) : c.json({ error: 'no such output' }, 404);
  });

  app.post('/api/v1/artifacts/:id/delete', async (c) => {
    const gone = changed(await port(c).remove(idOf(c)));
    return gone ? c.json({ ok: true }) : c.json({ error: 'no such output' }, 404);
  });

  app.get('/api/v1/artifacts/:id/export/:format?', async (c) => {
    const art = await port(c).get(idOf(c));
    if (!art || art.lifecycle !== 'live' || art.needsReview) return c.json({ error: 'no such output' }, 404);
    const rev = c.req.query('rev');
    const version = rev ? await port(c).revision(art.id, intOf(rev, 'rev')) : null;
    if (rev && !version) return c.json({ error: 'no such revision' }, 404);
    const file = exportArtifact(art.kind, version?.title ?? art.title, version?.body ?? art.body, c.req.param('format') ?? c.req.query('format') ?? '');
    if (!file) return c.json({ error: 'this format has no such download' }, 400);
    const interactive = art.kind === 'prototype';
    const policy = `sandbox${interactive ? ' allow-scripts' : ''}; default-src 'none'; style-src 'unsafe-inline'; script-src '${interactive ? 'unsafe-inline' : 'none'}'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'`;
    return c.body(typeof file.data === 'string' ? file.data : (file.data as Uint8Array<ArrayBuffer>), 200, { ...SAFE_HEADERS, 'content-security-policy': policy, 'content-type': file.mime, 'content-disposition': attachment(file.filename) });
  });

  app.post('/api/v1/artifacts/:id/files', async (c) => {
    if (Number(c.req.header('content-length') ?? '0') > MAX_FILE) return c.json({ error: 'A file holds at most 5 MiB.' }, 413);
    const data = new Uint8Array(await c.req.arrayBuffer());
    const result = await port(c).addFile(idOf(c), { name: stringOf(c.req.query('name') ?? '', 'name', 300), mime: c.req.header('content-type') ?? '', data });
    if (result.kind === 'saved') return c.json({ file: changed(result.file) });
    return c.json({ error: result.kind === 'not_found' ? 'no such output' : result.error }, result.kind === 'not_found' ? 404 : result.kind === 'limit' ? 413 : 422);
  });

  app.get('/api/v1/artifacts/:id/files/:fileId', async (c) => {
    const file = await port(c).file(idOf(c), uuidOf(c.req.param('fileId'), 'file id'));
    if (!file) return c.json({ error: 'no such file' }, 404);
    return c.body(file.data as Uint8Array<ArrayBuffer>, 200, { ...SAFE_HEADERS, 'content-type': file.mime, 'content-disposition': attachment(file.name) });
  });

  app.post('/api/v1/artifacts/:id/files/:fileId/delete', async (c) => {
    const gone = changed(await port(c).removeFile(idOf(c), uuidOf(c.req.param('fileId'), 'file id')));
    return gone ? c.json({ ok: true }) : c.json({ error: 'no such file' }, 404);
  });
}
