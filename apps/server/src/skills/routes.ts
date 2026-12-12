/**
 * `/api/v1/skills`: the owner's workflows and corrections, the matching preview, and suggestions of repeated
 * work. Mounted after the device-auth middleware, so every route runs as an authenticated device and reaches
 * the engine through `engine.skills(auth)`, which refuses a missing or forged auth. Writes use POST and PUT
 * only (the CORS layer allows no others). Bodies are capped before they are parsed; the engine validates the
 * rest and refuses any field that could carry access, so nothing here can widen a skill's reach.
 */
import type { Context, Hono } from 'hono';
import type { Instant } from '@liberty/domain';
import type { DeviceAuth, SkillFailure, SkillResult, SkillsPort } from '@liberty/engine';
import type { Env } from '../app';
import { streamOf } from '../app';
import { readBoundedJson } from './body';

export interface SkillRoutesDeps {
  /** The engine's owner skills port for one authenticated device. */
  readonly skills: (auth: DeviceAuth) => SkillsPort;
  /** The owner's automatic-memory setting, read on every request. With it off nothing is inferred. */
  readonly autoMemory: () => boolean;
  readonly now?: () => Date;
  /** Wakes change streams after a write. */
  readonly onChange?: () => void;
}

/** The engine caps a skill at 64,000 characters; one request may carry a draft plus a little framing. */
export const MAX_BODY_BYTES = 80_000;
const MAX_CONTEXT_CHARS = 8_000;
const MAX_SOURCES = 50;
const MAX_PAUSE_DAYS = 90;
const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Obj = Readonly<Record<string, unknown>>;
type Handler = (c: Context<Env>) => Promise<Response>;

function uuidOf(v: unknown, what: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new TypeError(`${what} must be a uuid`);
  return v;
}

const bodyOf = (c: Context<Env>): Promise<Obj> => readBoundedJson(c.req.raw, MAX_BODY_BYTES);

function revisionOf(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new TypeError('revision must be a non-negative integer');
  return v;
}

function sourcesOf(v: unknown): readonly string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_SOURCES) throw new TypeError(`sources must be a list of at most ${String(MAX_SOURCES)} message ids`);
  return v.map((id) => uuidOf(id, 'sources[]'));
}

const FAILURE_STATUS: Readonly<Record<SkillFailure['why'], 400 | 403 | 404 | 409>> = {
  invalid: 400,
  not_found: 404,
  conflict: 409,
  auto_memory_off: 403,
};

const failureBody = (f: SkillFailure): Record<string, unknown> => {
  if (f.why === 'invalid') return { error: 'invalid', issues: f.issues };
  if (f.why === 'conflict') return { error: 'conflict', current: f.current };
  return { error: f.why };
};

export function mountSkillRoutes(app: Hono<Env>, deps: SkillRoutesDeps): void {
  const port = (c: Context<Env>): SkillsPort => deps.skills(c.var.auth);
  const changed = () => deps.onChange?.();
  const now = () => deps.now?.() ?? new Date();

  /** A typed result becomes a response; a successful write wakes the change streams. */
  const reply = <T>(c: Context<Env>, result: SkillResult<T>, key: string, wrote: boolean): Response => {
    if (!result.ok) return c.json(failureBody(result), FAILURE_STATUS[result.why]);
    if (wrote) changed();
    return c.json({ [key]: result.value });
  };
  const idOf = (c: Context<Env>) => uuidOf(c.req.param('id'), 'skill id');

  const handlers: Readonly<Record<string, Handler>> = {
    list: async (c) => c.json({ skills: await port(c).list(), autoMemory: deps.autoMemory() }),
    create: async (c) => {
      const b = await bodyOf(c);
      let rawSkill = b['skill'];
      let catalogId = b['catalogId'];
      if (typeof rawSkill === 'object' && rawSkill !== null && !Array.isArray(rawSkill) && 'catalogId' in rawSkill) {
        const { catalogId: embeddedCatalogId, ...rest } = rawSkill as Record<string, unknown>;
        if (catalogId !== undefined && embeddedCatalogId !== undefined && catalogId !== embeddedCatalogId) {
          return c.json({ error: 'invalid', issues: ['catalogId mismatch'] }, 400);
        }
        if (catalogId === undefined) catalogId = embeddedCatalogId;
        rawSkill = rest;
      }
      return reply(c, await port(c).create(rawSkill, sourcesOf(b['sources']), catalogId), 'skill', true);
    },
    update: async (c) => {
      const b = await bodyOf(c);
      return reply(c, await port(c).update(idOf(c), b['skill'], revisionOf(b['revision'])), 'skill', true);
    },
    enabled: async (c) => {
      const b = await bodyOf(c);
      if (typeof b['enabled'] !== 'boolean') throw new TypeError('enabled must be true or false');
      return reply(c, await port(c).setEnabled(idOf(c), b['enabled']), 'skill', true);
    },
    remove: async (c) => {
      const removed = await port(c).remove(idOf(c));
      if (removed) changed();
      return removed ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
    },
    review: async (c) => {
      const choice = (await bodyOf(c))['choice'];
      if (choice !== 'keep' && choice !== 'delete') throw new TypeError('choice must be keep or delete');
      return reply(c, await port(c).resolveReview(idOf(c), choice), 'skill', true);
    },
    export: async (c) => reply(c, await port(c).exportBundle(idOf(c)), 'bundle', false),
    import: async (c) => reply(c, await port(c).importBundle((await bodyOf(c))['bundle']), 'skill', true),
    preview: async (c) => {
      const b = await bodyOf(c);
      const text = typeof b['text'] === 'string' ? b['text'].slice(-MAX_CONTEXT_CHARS) : '';
      return c.json({ selection: await port(c).select({ stream: streamOf(b['stream']), text }) });
    },
  };

  const suggestionHandlers: Readonly<Record<string, Handler>> = {
    report: async (c) => c.json({ report: await port(c).suggestions(deps.autoMemory()) }),
    answer: async (c) => {
      const choice = (await bodyOf(c))['answer'];
      if (choice !== 'accept' && choice !== 'decline') throw new TypeError('answer must be accept or decline');
      return reply(c, await port(c).answer(uuidOf(c.req.param('id'), 'suggestion id'), choice, deps.autoMemory()), 'suggestion', true);
    },
    pause: async (c) => {
      const days = (await bodyOf(c))['days'];
      if (days !== null && days !== undefined && (typeof days !== 'number' || !Number.isFinite(days) || days <= 0 || days > MAX_PAUSE_DAYS)) {
        throw new TypeError(`days must be between 0 and ${String(MAX_PAUSE_DAYS)}, or null to pause until resumed`);
      }
      const until = typeof days === 'number' ? (new Date(now().getTime() + days * DAY_MS).toISOString() as Instant) : null;
      await port(c).pauseSuggestions(until);
      changed();
      return c.json({ report: await port(c).suggestions(deps.autoMemory()) });
    },
    resume: async (c) => {
      await port(c).resumeSuggestions();
      changed();
      return c.json({ report: await port(c).suggestions(deps.autoMemory()) });
    },
  };

  app.get('/api/v1/skills', handlers['list']!);
  app.post('/api/v1/skills', handlers['create']!);
  app.post('/api/v1/skills/import', handlers['import']!);
  app.post('/api/v1/skills/preview', handlers['preview']!);
  app.get('/api/v1/skills/suggestions', suggestionHandlers['report']!);
  app.post('/api/v1/skills/suggestions/pause', suggestionHandlers['pause']!);
  app.post('/api/v1/skills/suggestions/resume', suggestionHandlers['resume']!);
  app.post('/api/v1/skills/suggestions/:id/answer', suggestionHandlers['answer']!);
  app.put('/api/v1/skills/:id', handlers['update']!);
  app.post('/api/v1/skills/:id/enabled', handlers['enabled']!);
  app.post('/api/v1/skills/:id/delete', handlers['remove']!);
  app.post('/api/v1/skills/:id/review', handlers['review']!);
  app.get('/api/v1/skills/:id/export', handlers['export']!);
}
