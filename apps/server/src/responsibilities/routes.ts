import type { Context, Hono } from 'hono';
import { FollowUpError } from '../decisions/follow-up';
import type { FollowUpProposal, ResponsibilitiesService, ResponsibilitiesUserPort, Result } from '@liberty/engine';
import { compiledWatcherTerms, morningBriefTerms, pipelineTerms, preMeetingBriefTerms, weeklyReviewTerms } from '@liberty/engine';
import type { Env } from '../app';

/** The edited draft an owner hands over with a lead. The parent binds this to its decision flow. */
export interface FollowUpDraft {
  readonly subject: string;
  readonly body: string;
}

export interface FollowUpHandoffRequest {
  readonly proposal: FollowUpProposal;
  readonly lead: { readonly id: string; readonly name: string };
  /** What the owner edited before pressing the button, or null when they handed over the lead alone. */
  readonly draft: FollowUpDraft | null;
  readonly signal: AbortSignal;
}

/**
 * The one seam to the decision system. The server calls it only after an explicit owner action, once the
 * day's follow-up budget is spent and the item is claimed. `proposal.operationKey` is stable per lead and
 * follow-up date, so a retry can never create a second suggestion. Returns the decision's reference.
 */
export interface FollowUpHandoff {
  propose(request: FollowUpHandoffRequest): Promise<{ readonly ref: string }>;
}

export interface ResponsibilityRoutesDeps {
  readonly service: ResponsibilitiesService;
  /** Absent, the follow-up route answers 501 and spends nothing. */
  readonly followUp?: FollowUpHandoff;
  readonly onChange?: () => void;
  /** Runs one pass now, so Accept, Resume and Check now show a result without waiting for the interval. */
  readonly poke?: () => void;
}

type Obj = Readonly<Record<string, unknown>>;
const objOf = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function bodyOf(c: Context): Promise<Obj> {
  try {
    return objOf(await c.req.json());
  } catch {
    return {};
  }
}

const idOf = (c: Context<Env>): string => {
  const id = c.req.param('id') ?? '';
  if (!UUID.test(id)) throw new TypeError('id must be a uuid');
  return id;
};

const STATUS: Readonly<Record<string, 400 | 403 | 404 | 409 | 422 | 429>> = {
  not_found: 404,
  wrong_state: 409,
  busy: 409,
  not_allowed: 403,
  limit_reached: 429,
  invalid: 422,
  in_past: 422,
};

function respond<T>(c: Context<Env>, result: Result<T>, key: string, onChange?: () => void) {
  if (result.ok) {
    onChange?.();
    return c.json({ [key]: result.value });
  }
  return c.json({ error: result.why, issues: result.issues ?? [] }, STATUS[result.why] ?? 400);
}

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' && v.length <= max ? v.trim() : null);
const strings = (v: unknown): Record<string, string> | undefined =>
  Object.fromEntries(Object.entries(objOf(v)).filter((e): e is [string, string] => typeof e[1] === 'string').slice(0, 8)) as Record<string, string>;

/** The responsibility agreement Liber proposes. Defaults to Zitemaker pipeline or chooses a routine preset. */
function proposalTerms(b: Obj): unknown {
  if (b['terms'] !== undefined) return b['terms'];
  const tz = typeof b['tz'] === 'string' ? b['tz'] : 'UTC';
  const quiet = (b['quietHours'] ?? null) as Parameters<typeof pipelineTerms>[1];
  const spaceId = typeof b['spaceId'] === 'string' && UUID.test(b['spaceId']) ? b['spaceId'] : null;
  const objective = text(b['objective'], 400);
  let base: ReturnType<typeof pipelineTerms>;
  switch (b['preset']) {
    case 'morning_brief':
      base = morningBriefTerms(tz, quiet, spaceId);
      break;
    case 'pre_meeting_brief':
      base = preMeetingBriefTerms(tz, quiet, spaceId);
      break;
    case 'weekly_review':
      base = weeklyReviewTerms(tz, quiet, spaceId);
      break;
    case 'compiled_watcher': {
      const skillId = typeof b['skillId'] === 'string' ? b['skillId'] : '';
      const eventName = typeof b['eventName'] === 'string' && b['eventName'].trim() ? b['eventName'].trim() : undefined;
      base = compiledWatcherTerms({
        objective: objective ?? 'Watch workspace signals via compiled SHA-256 skill and notify only on change.',
        skillId,
        tz,
        ...(eventName ? { eventName } : {}),
        quietHours: quiet,
        spaceId,
      });
      break;
    }
    default:
      base = pipelineTerms(tz, quiet);
      break;
  }
  return objective === null ? base : { ...base, objective };
}

type ActionFn = (port: ResponsibilitiesUserPort, id: string, b: Obj) => Promise<Result<unknown>>;

/** One flat table, so each owner action is a line and none can be reached by accident. */
const RESPONSIBILITY_ACTIONS: Readonly<Record<string, ActionFn>> = {
  accept: (p, id, b) => p.accept(id, b['terms']),
  decline: (p, id) => p.decline(id),
  pause: (p, id) => p.pause(id),
  resume: (p, id) => p.resume(id),
  end: (p, id, b) => p.end(id, text(b['reason'], 200) ?? undefined),
  consent: (p, id, b) => p.consent(id, b['approve'] === true),
  check: (p, id) => p.checkNow(id),
};

const ITEM_ACTIONS: Readonly<Record<string, ActionFn>> = {
  read: (p, id) => p.readItem(id),
  resolve: (p, id, b) => p.resolveItem(id, text(b['resolution'], 200) ?? undefined),
  dismiss: (p, id) => p.dismissItem(id),
};

function draftOf(b: Obj): { readonly draft: FollowUpDraft | null } | { readonly error: string } {
  const subject = text(b['subject'], 200);
  const body = text(b['body'], 10_000);
  if (subject === null && body === null) return { draft: null };
  return subject !== null && body !== null ? { draft: { subject, body } } : { error: 'a draft needs both a subject and a body' };
}

export function mountResponsibilityRoutes(app: Hono<Env>, deps: ResponsibilityRoutesDeps): void {
  const port = (c: Context<Env>) => deps.service.user(c.var.auth);
  const changed = () => {
    deps.onChange?.();
    deps.poke?.();
  };
  const act = (table: Readonly<Record<string, ActionFn>>, key: string) => async (c: Context<Env>) => {
    const run = table[c.req.param('action') ?? ''];
    if (!run) return c.json({ error: 'unknown action' }, 404);
    return respond(c, await run(port(c), idOf(c), await bodyOf(c)), key, changed);
  };

  async function followUp(c: Context<Env>) {
    if (!deps.followUp) return c.json({ error: 'follow-up handoff is not connected' }, 501);
    const draft = draftOf(await bodyOf(c));
    if ('error' in draft) return c.json({ error: draft.error }, 422);
    const itemId = idOf(c);
    const begun = await port(c).beginFollowUp(itemId);
    if (!begun.ok) return respond(c, begun, 'proposal');
    const proposal = begun.value;
    try {
      const { ref } = await deps.followUp.propose({ proposal, lead: { id: proposal.leadId, name: proposal.leadName }, draft: draft.draft, signal: AbortSignal.timeout(30_000) });
      return respond(c, await port(c).finishFollowUp(itemId, { ok: true, ref }), 'item', changed);
    } catch (error) {
      const message = error instanceof FollowUpError ? error.message : 'The follow-up could not be handed on. Try again.';
      await port(c).finishFollowUp(itemId, { ok: false, error: message });
      return c.json({ error: message }, error instanceof FollowUpError ? 409 : 502);
    }
  }

  const routes: readonly (readonly ['get' | 'post' | 'put' | 'delete', string, (c: Context<Env>) => Promise<Response> | Response])[] = [
    ['get', '/api/v1/responsibilities', async (c) => c.json({ responsibilities: await port(c).responsibilities() })],
    ['post', '/api/v1/responsibilities', async (c) => {
      const b = await bodyOf(c);
      const origin = strings(b['origin']);
      const key = text(b['clientKey'], 100);
      return respond(c, await port(c).propose({ terms: proposalTerms(b), proposedBy: 'owner', ...(origin ? { origin } : {}), ...(key ? { originKey: `owner:${key}` } : {}) }), 'responsibility', changed);
    }],
    ['put', '/api/v1/responsibilities/:id', async (c) => respond(c, await port(c).edit(idOf(c), (await bodyOf(c))['terms']), 'responsibility', changed)],
    ['post', '/api/v1/responsibilities/:id/prospecting/:action', act({ pause: (port, id) => port.pauseProspecting(id), resume: (port, id) => port.resumeProspecting(id) }, 'responsibility')],
    ['post', '/api/v1/responsibilities/events/:event', async (c) => {
      const eventName = (c.req.param('event') ?? '').trim();
      if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(eventName)) {
        return c.json({ error: 'invalid', issues: ['event name must match /^[a-z0-9][a-z0-9._-]{1,63}$/'] }, 422);
      }
      const b = await bodyOf(c);
      const rawPayload = b['payload'];
      if (rawPayload !== undefined && (typeof rawPayload !== 'object' || rawPayload === null || Array.isArray(rawPayload))) {
        return c.json({ error: 'invalid', issues: ['payload must be an object'] }, 422);
      }
      const occurrenceKey = text(b['occurrenceKey'], 160) ?? undefined;
      const queued = await deps.service.worker().fireEventTrigger(
        eventName,
        rawPayload as Readonly<Record<string, unknown>> | undefined,
        occurrenceKey,
      );
      if (queued > 0) changed();
      return c.json({ ok: true, event: eventName, queued });
    }],
    ['post', '/api/v1/responsibilities/:id/:action', act(RESPONSIBILITY_ACTIONS, 'responsibility')],
    ['get', '/api/v1/reminders', async (c) => c.json({ reminders: await port(c).reminders() })],
    ['post', '/api/v1/reminders', async (c) => {
      const b = await bodyOf(c);
      const key = text(b['clientKey'], 100);
      return respond(c, await port(c).setReminder({ title: String(b['title'] ?? ''), why: text(b['why'], 300) ?? '', rule: b['rule'], preview: b['preview'] === true, ...(key ? { originKey: `owner:${key}` } : {}) }), 'reminder', changed);
    }],
    ['delete', '/api/v1/reminders/:id', async (c) => respond(c, await port(c).cancelReminder(idOf(c)), 'reminder', changed)],
    ['get', '/api/v1/review-items', async (c) => {
      const responsibilityId = c.req.query('responsibility');
      return c.json({ items: await port(c).items(responsibilityId ? { responsibilityId } : {}) });
    }],
    ['post', '/api/v1/review-items/:id/follow-up', followUp],
    ['post', '/api/v1/review-items/:id/:action', act(ITEM_ACTIONS, 'item')],
    ['get', '/api/v1/briefings', async (c) => c.json({ briefings: await port(c).briefings(c.req.query('responsibility')) })],
    ['post', '/api/v1/briefings/:id/read', async (c) => respond(c, await port(c).readBriefing(idOf(c)), 'briefing', changed)],
    ['get', '/api/v1/notification-prefs', async (c) => c.json({ prefs: await port(c).prefs() })],
    ['put', '/api/v1/notification-prefs', async (c) => respond(c, await port(c).setPrefs(await bodyOf(c)), 'prefs', changed)],
  ];
  for (const [method, path, handler] of routes) app[method](path, handler);
}
