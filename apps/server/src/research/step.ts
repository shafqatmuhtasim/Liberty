import type { StreamRef } from '@liberty/domain';
import { createPublicFetcher } from './net';
import type { FetchLimits, PageFetcher } from './net';
import { renderReport } from './report';
import { MAX_SUPPLIED_URLS, parseRequest, prospectSearch } from './request';
import type { Plan } from './request';
import { openStreetMapProvider } from './search';
import type { DiscoveryResult, SearchProvider } from './search';
import { buildMaterial, buildInstruction } from './synth';
import { candidatesFrom, discoveryFrom, lookupItem, readItem, requireFallback, runDiscovery } from './prospect';
import type { CrmLookup } from './prospect';
import { decomposeGoalQueries } from './deep';
import type { Item, State, Verdict } from './state';
import { countVerdicts, freshDiscovery, isState, normalizeCrm, ResearchError, targetOf, textKeyOf, urlItem, verdictOf } from './state';

export interface ResearchStepInput {
  readonly reserveRender?: () => Promise<boolean>;
  readonly maxProspects?: number;
  readonly id: string;
  readonly text: string;
  readonly stream: StreamRef;
  readonly spaceId: string | null;
  readonly revision: number;
  readonly checkpoint: unknown;
  readonly signal: AbortSignal;
}

export type ResearchStepResult =
  | { readonly state: 'progress'; readonly progress: string; readonly checkpoint: unknown }
  | { readonly state: 'done'; readonly title: string; readonly body: string; readonly progress?: string }
  | { readonly state: 'waiting_capacity'; readonly progress: string };

export interface ResearchDeps {
  /** Read-only duplicate check against the CRM, supplied by the parent. Absent means duplicate checking is reported incomplete. */
  readonly lookup?: CrmLookup;
  /**
   * Optional tool-free analysis of untrusted text, supplied by the parent. Throw an error with `code: 'capacity'` to ask for a
   * later retry. `onSource` may be called with the provider and model that actually answered; the final status shows it.
   */
  readonly synthesize?: (instruction: string, material: string, signal: AbortSignal, onSource?: (source: string) => void) => Promise<string>;
  readonly providers?: readonly SearchProvider[] | ((plan: Plan) => readonly SearchProvider[]);
  readonly fetcher?: PageFetcher;
  readonly limits?: Partial<FetchLimits>;
  readonly now?: () => Date;
}

const MAX_NOTES = 10;

function freshState(input: ResearchStepInput, plan: Plan, now: Date): State {
  if (plan.urls.length === 0 && !plan.discover) {
    throw new ResearchError('no_work', 'There is nothing to research yet. Send public page URLs to read, or say what kind of business to find and where.');
  }
  return {
    v: 1,
    revision: input.revision,
    textKey: textKeyOf(input.text),
    startedAt: now.toISOString(),
    plan,
    discovery: freshDiscovery(plan),
    items: plan.urls.map(urlItem),
    followUpDone: false,
    notes: [],
    synthesis: { status: 'pending', text: null, note: null },
  };
}

function sameSearch(a: Plan, b: Plan): boolean {
  if (a.discover !== b.discover || a.category?.id !== b.category?.id || a.place !== b.place) return false;
  // Both providers search by category and place when known. A filter change only needs re-ranking.
  return Boolean(a.category && a.place) || a.query === b.query;
}

function statusMap(state: State): Map<string, Verdict['status']> {
  return new Map(state.items.map((item) => [item.key, verdictOf(item, state.plan).status]));
}

function describeChanges(before: Map<string, Verdict['status']>, after: State, revision: number): string[] {
  const notes: string[] = [];
  for (const item of after.items) {
    const was = before.get(item.key);
    const is = verdictOf(item, after.plan).status;
    if (was && was !== is) notes.push(`Revision ${String(revision)}: “${item.name}” changed from ${was} to ${is}.`);
  }
  return notes;
}

function replan(state: State, input: ResearchStepInput, plan: Plan): State {
  const before = statusMap(state);
  const keepSearch = sameSearch(state.plan, plan);
  const keptUrls = state.items.filter((i) => i.kind === 'url' && (plan.urls.includes(i.url) || (keepSearch && i.listing)));
  const newUrls = plan.urls.filter((u) => !keptUrls.some((i) => i.url === u)).map(urlItem);
  const kept = keepSearch ? state.items.filter((i) => i.kind === 'candidate') : [];
  const items = [...keptUrls, ...newUrls, ...kept].map((item) => {
    const reset = item.crm === 'unknown' ? { ...item, crm: 'n/a' as const, crmNote: null } : item;
    const reconsider = reset.read === 'skipped' && !reset.excluded;
    return normalizeCrm(reconsider ? { ...reset, read: 'queued' } : reset, plan);
  });
  const next: State = {
    ...state,
    revision: input.revision,
    textKey: textKeyOf(input.text),
    plan,
    items,
    discovery: keepSearch ? state.discovery : freshDiscovery(plan),
    followUpDone: false,
  };
  const dropped = keepSearch ? [] : [`Revision ${String(input.revision)}: the search changed, so earlier discovered candidates were set aside and discovery will run again.`];
  const changes = describeChanges(before, next, input.revision);
  const note = changes.length + dropped.length === 0 ? [`Revision ${String(input.revision)} received; earlier results are unchanged.`] : [...dropped, ...changes];
  return { ...next, notes: [...state.notes, ...note].slice(-MAX_NOTES), synthesis: { status: 'pending', text: null, note: null } };
}

function restore(input: ResearchStepInput, now: Date): State {
  const parsed = parseRequest(input.text);
  const plan = input.maxProspects ? { ...parsed, target: Math.min(parsed.target ?? input.maxProspects, input.maxProspects),
    urls: parsed.urls.slice(0, input.maxProspects), maxProspects: input.maxProspects } : parsed;
  if (!isState(input.checkpoint)) return freshState(input, plan, now);
  const saved = input.checkpoint;
  if (saved.revision === input.revision && saved.textKey === textKeyOf(input.text)) return saved;
  return replan(saved, input, plan);
}

function progress(state: State, text: string): ResearchStepResult {
  return { state: 'progress', progress: text, checkpoint: state };
}

function label(name: string): string {
  return name.replace(/\s+/g, ' ').slice(0, 60);
}

function replaceItem(state: State, updated: Item): State {
  return { ...state, items: state.items.map((i) => (i.key === updated.key ? updated : i)) };
}

async function discoverStep(state: State, deps: Required<Pick<ResearchDeps, 'providers'>>, signal: AbortSignal): Promise<ResearchStepResult> {
  const outcome = await runDiscovery(state.plan, typeof deps.providers === 'function' ? deps.providers(state.plan) : deps.providers, signal);
  if (outcome.kind === 'capacity' && !state.plan.urls.length) {
    return { state: 'waiting_capacity', progress: `${outcome.note}. Waiting for recovery. Add page URLs to continue without discovery.` };
  }
  if (outcome.kind !== 'found') {
    requireFallback(state.plan, outcome.note);
    return progress({ ...state, discovery: { ...freshDiscovery(state.plan), status: 'unavailable', note: outcome.note } }, 'Discovery is unavailable; continuing with the supplied pages.');
  }
  const found = prospectSearch(state.plan) ? candidatesFrom(outcome.result) : pagesFromSearch(outcome.result, state.plan);
  const known = new Set(state.items.map((i) => i.url));
  const added = found.filter((i) => !known.has(i.url)).slice(0, Math.max(0, (state.plan.maxProspects ?? Infinity) - state.items.length));
  return progress({ ...state, items: [...state.items, ...added], discovery: discoveryFrom(outcome.result, added.length) }, `Found ${String(added.length)} entries via ${outcome.result.providerLabel}.`);
}

function pagesFromSearch(result: DiscoveryResult, plan: Plan): Item[] {
  const links = [...new Set(result.hits.map((hit) => hit.sourceUrl))];
  return links.slice(0, Math.min(targetOf(plan), MAX_SUPPLIED_URLS)).map((url) => ({
    ...urlItem(url),
    listing: { label: result.sourceLabel, url, observedAt: result.observedAt },
  }));
}

type Action = { kind: 'lookup' | 'read'; item: Item } | { kind: 'followup' } | { kind: 'synthesize' } | { kind: 'finish' };

function skipSurplus(state: State): State {
  const enough = countVerdicts(state).qualified >= targetOf(state.plan);
  const items = state.items.map((item) => {
    if (item.kind !== 'candidate' || item.read !== 'queued') return item;
    if (enough || (item.brand && state.plan.independent)) return { ...item, read: 'skipped' as const };
    return item;
  });
  return { ...state, items };
}

function nextAction(state: State, canSynthesize: boolean): Action {
  const lookup = state.items.find((i) => i.crm === 'pending');
  if (lookup) return { kind: 'lookup', item: lookup };
  const read = state.items.find((i) => i.read === 'queued');
  if (read) return { kind: 'read', item: read };
  const hasEvidence = state.items.some((i) => i.page !== null);
  if (!prospectSearch(state.plan) && state.plan.discover && state.discovery.status === 'done' && !state.followUpDone && hasEvidence) {
    return { kind: 'followup' };
  }
  if (canSynthesize && hasEvidence && state.synthesis.status === 'pending') return { kind: 'synthesize' };
  return { kind: 'finish' };
}

async function followUpDiscoverStep(
  state: State,
  deps: Required<Pick<ResearchDeps, 'providers'>> & Pick<ResearchDeps, 'synthesize'>,
  text: string,
  signal: AbortSignal,
): Promise<ResearchStepResult> {
  const known = new Set(state.items.map((i) => i.url));
  const candidateUrls: string[] = [];
  for (const item of state.items) {
    if (!item.page?.sublinks) continue;
    let itemHost = '';
    try {
      itemHost = new URL(item.page.url).hostname;
    } catch {
      continue;
    }
    for (const sub of item.page.sublinks) {
      if (known.has(sub.href)) continue;
      try {
        const subUrl = new URL(sub.href);
        if (subUrl.hostname === itemHost && /\/(?:pricing|plans|features|docs|compare|security|enterprise)\b/i.test(`${subUrl.pathname} ${sub.text}`)) {
          candidateUrls.push(sub.href);
        }
      } catch {
        continue;
      }
    }
  }

  const queries = decomposeGoalQueries(state.plan.query);
  const followUpQuery = queries[1] ?? `${state.plan.query} pricing features comparison`.trim().slice(0, 200);
  if (candidateUrls.length < 4) {
    const outcome = await runDiscovery(
      { ...state.plan, query: followUpQuery },
      typeof deps.providers === 'function' ? deps.providers(state.plan) : deps.providers,
      signal,
    ).catch(() => ({ kind: 'unavailable' as const, note: 'follow-up search unavailable' }));
    if (outcome.kind === 'found') {
      for (const hit of outcome.result.hits) {
        if (!known.has(hit.sourceUrl)) candidateUrls.push(hit.sourceUrl);
      }
    }
  }

  const maxAdded = Math.min(4, Math.max(0, (state.plan.maxProspects ?? Infinity) - state.items.length));
  const uniqueNew = [...new Set(candidateUrls)].filter((u) => !known.has(u)).slice(0, maxAdded);
  if (uniqueNew.length > 0) {
    const nextItems = uniqueNew.map((url) => ({
      ...urlItem(url),
      listing: { label: 'Hop 2 gap follow-up', url, observedAt: state.discovery.observedAt ?? state.startedAt },
    }));
    const nextState: State = { ...state, followUpDone: true, items: [...state.items, ...nextItems] };
    return progress(nextState, `Hop 2 follow-up queued ${String(nextItems.length)} additional page(s).`);
  }

  const settledState: State = { ...state, followUpDone: true };
  if (deps.synthesize !== undefined && settledState.items.some((i) => i.page !== null) && settledState.synthesis.status === 'pending') {
    return synthesizeStep(settledState, deps.synthesize, text, signal);
  }
  return finish(settledState);
}

function finish(state: State): ResearchStepResult {
  const { title, body } = renderReport(state);
  const model = state.synthesis.status === 'done' ? state.synthesis.model : null;
  return { state: 'done', title, body, ...(model ? { progress: `Finished. Model reading by ${model}.` } : {}) };
}

/** The host's own words for why the model is waiting, so the owner sees what to do; a generic line when it gave none. */
function pauseReason(err: unknown): string {
  const message = err instanceof Error ? err.message.trim().slice(0, 600) : '';
  return message || 'The model has no capacity right now.';
}

async function synthesizeStep(state: State, synthesize: NonNullable<ResearchDeps['synthesize']>, text: string, signal: AbortSignal): Promise<ResearchStepResult> {
  try {
    const reported: { source?: string } = {};
    const answer = await synthesize(buildInstruction(text), buildMaterial(state), signal, (source) => {
      reported.source = source.slice(0, 120);
    });
    return progress(
      { ...state, synthesis: { status: 'done', text: answer, note: null, model: reported.source ?? null } },
      reported.source ? `Model reading of the evidence is ready (${reported.source}).` : 'Model reading of the evidence is ready.',
    );
  } catch (err) {
    if (signal.aborted) throw err;
    if ((err as { code?: unknown }).code === 'capacity') return { state: 'waiting_capacity', progress: `${pauseReason(err)} Progress is saved.` };
    return progress({ ...state, synthesis: { status: 'failed', text: null, note: 'the analysis step failed' } }, 'Model reading was unavailable; finishing without it.');
  }
}

function readProgress(state: State, item: Item): string {
  const total = state.items.filter((i) => i.read !== 'skipped').length;
  const done = state.items.filter((i) => i.read === 'done' || i.read === 'failed').length;
  const verb = item.read === 'done' ? 'Read' : 'Could not read';
  return `${verb} ${label(item.name)} (${String(done)} of ${String(total)} pages).`;
}

/**
 * Builds the research step runner. Each call does one bounded unit of work (one search, one page, one duplicate check,
 * one model reading, or the final report) and returns a checkpoint the parent stores and passes back. The module has no
 * tools, no memory access and no write path; everything it learns comes from public pages and the injected read-only checks.
 */
export function createResearchStep(deps: ResearchDeps = {}): (input: ResearchStepInput) => Promise<ResearchStepResult> {
  const now = deps.now ?? (() => new Date());
  const fetcher = deps.fetcher ?? createPublicFetcher({ limits: deps.limits, now });
  const providers = deps.providers ?? [openStreetMapProvider({ now })];

  return async (input) => {
    input.signal.throwIfAborted();
    let state = restore(input, now());
    if (state.discovery.status === 'pending') return discoverStep(state, { providers }, input.signal);
    state = skipSurplus(state);
    const action = nextAction(state, deps.synthesize !== undefined);
    if (action.kind === 'finish') return finish(state);
    if (action.kind === 'followup') return followUpDiscoverStep(state, { providers, synthesize: deps.synthesize }, input.text, input.signal);
    if (action.kind === 'synthesize') return synthesizeStep(state, deps.synthesize!, input.text, input.signal);
    if (action.kind === 'lookup') {
      const checked = await lookupItem(action.item, deps.lookup, input.signal, now);
      return progress(replaceItem(state, checked), `Checked Zitemaker for ${label(checked.name)}: ${checked.crm}.`);
    }
    const read = await readItem(action.item, fetcher, state.plan, input.signal, now, input.reserveRender);
    return progress(replaceItem(state, read), readProgress(state, read));
  };
}
