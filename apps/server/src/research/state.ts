import { createHash } from 'node:crypto';
import { criteriaOutcome } from './observe';
import type { CriteriaOutcome, PageRecord } from './observe';
import type { Plan } from './request';
import { DEFAULT_TARGET } from './request';

export type CrmStatus = 'new' | 'existing' | 'ambiguous' | 'unknown';
export type ReadState = 'queued' | 'done' | 'failed' | 'skipped';

export class ResearchError extends Error {
  constructor(
    readonly code: 'no_work' | 'discovery_unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'ResearchError';
  }
}

/** One page to read: either a URL the owner supplied or a candidate a discovery source returned. */
export interface Item {
  readonly key: string;
  readonly kind: 'url' | 'candidate';
  readonly name: string;
  readonly url: string;
  readonly address: string | null;
  readonly brand: string | null;
  readonly listing: { readonly label: string; readonly url: string; readonly observedAt: string } | null;
  /** Why this entry can never be a prospect (no website, directory page, duplicate site). Null when it can be examined. */
  readonly excluded: string | null;
  readonly read: ReadState;
  readonly readNote: string | null;
  readonly page: PageRecord | null;
  readonly crm: 'n/a' | 'pending' | CrmStatus;
  readonly crmNote: string | null;
  readonly crmCheckedAt: string | null;
}

export interface Discovery {
  readonly status: 'pending' | 'done' | 'skipped' | 'unavailable';
  readonly providerLabel: string | null;
  readonly sourceLabel: string | null;
  readonly attribution: string | null;
  readonly observedAt: string | null;
  readonly dataAsOf: string | null;
  readonly resolvedPlace: string | null;
  readonly total: number;
  readonly truncated: boolean;
  readonly note: string | null;
}

export interface Synthesis {
  readonly status: 'pending' | 'done' | 'failed' | 'skipped';
  readonly text: string | null;
  readonly note: string | null;
  /** The provider and model the host reported for the reading, such as `Antigravity · Gemini 4 Carbon`. Absent in older checkpoints. */
  readonly model?: string | null;
}

/** The whole restartable state of one research job. Plain JSON, safe to store as the step checkpoint. */
export interface State {
  readonly v: 1;
  readonly revision: number;
  readonly textKey: string;
  readonly startedAt: string;
  readonly plan: Plan;
  readonly discovery: Discovery;
  readonly followUpDone?: boolean;
  readonly items: readonly Item[];
  readonly notes: readonly string[];
  readonly synthesis: Synthesis;
}

export function textKeyOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export function targetOf(plan: Plan): number {
  return plan.target ?? DEFAULT_TARGET;
}

export function freshDiscovery(plan: Plan): Discovery {
  return {
    status: plan.discover ? 'pending' : 'skipped',
    providerLabel: null,
    sourceLabel: null,
    attribution: null,
    observedAt: null,
    dataAsOf: null,
    resolvedPlace: null,
    total: 0,
    truncated: false,
    note: null,
  };
}

export function urlItem(url: string): Item {
  return {
    key: url,
    kind: 'url',
    name: url,
    url,
    address: null,
    brand: null,
    listing: null,
    excluded: null,
    read: 'queued',
    readNote: null,
    page: null,
    crm: 'n/a',
    crmNote: null,
    crmCheckedAt: null,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isState(value: unknown): value is State {
  if (!isObject(value)) return false;
  const shapes = [isObject(value.plan), isObject(value.discovery), isObject(value.synthesis), Array.isArray(value.items), Array.isArray(value.notes)];
  return value.v === 1 && typeof value.revision === 'number' && typeof value.textKey === 'string' && shapes.every(Boolean);
}

export type VerdictStatus = 'qualified' | 'excluded' | 'unresolved' | 'not_examined' | 'read' | 'unread';

export interface Verdict {
  readonly status: VerdictStatus;
  readonly reasons: readonly string[];
  readonly outcome: CriteriaOutcome | null;
}

function crmVerdict(item: Item, outcome: CriteriaOutcome): Verdict {
  if (item.crm === 'new') return { status: 'qualified', reasons: ['Zitemaker has no matching lead'], outcome };
  if (item.crm === 'existing') return { status: 'excluded', reasons: [`Already in Zitemaker${item.crmNote ? `: ${item.crmNote}` : ''}`], outcome };
  if (item.crm === 'ambiguous') return { status: 'unresolved', reasons: [`Possible Zitemaker match needs a human look${item.crmNote ? `: ${item.crmNote}` : ''}`], outcome };
  return { status: 'unresolved', reasons: [`Duplicate check incomplete${item.crmNote ? `: ${item.crmNote}` : ''}`], outcome };
}

function staticVerdict(item: Item, plan: Plan): Verdict | null {
  if (item.excluded) return { status: 'excluded', reasons: [item.excluded], outcome: null };
  if (item.brand && plan.independent) return { status: 'excluded', reasons: [`Listed as part of the “${item.brand}” brand, not independent`], outcome: null };
  if (item.read === 'skipped') return { status: 'not_examined', reasons: ['Not needed once the requested number qualified'], outcome: null };
  if (item.read === 'failed') return { status: 'unresolved', reasons: [`Page not read: ${item.readNote ?? 'unknown reason'}`], outcome: null };
  if (item.read === 'queued' || !item.page) return { status: 'unresolved', reasons: ['Page not read yet'], outcome: null };
  return null;
}

/**
 * Turns recorded evidence into a status. Pure and cheap, so steering can re-judge earlier work without refetching.
 * A candidate is `qualified` only with a successful read, every requested criterion observed, and a Zitemaker answer of `new`.
 */
export function verdictOf(item: Item, plan: Plan): Verdict {
  if (item.kind === 'url') return { status: item.read === 'done' ? 'read' : 'unread', reasons: item.readNote ? [item.readNote] : [], outcome: item.page ? criteriaOutcome(item.page.observations, plan.criteria) : null };
  const early = staticVerdict(item, plan);
  if (early) return early;
  const outcome = criteriaOutcome(item.page?.observations ?? [], plan.criteria);
  if (!outcome.met) return { status: 'excluded', reasons: [`Requested criteria not observed: ${outcome.unmet.join(', ')}`], outcome };
  return crmVerdict(item, outcome);
}

export function countVerdicts(state: State): Record<VerdictStatus, number> {
  const counts: Record<VerdictStatus, number> = { qualified: 0, excluded: 0, unresolved: 0, not_examined: 0, read: 0, unread: 0 };
  for (const item of state.items) counts[verdictOf(item, state.plan).status] += 1;
  return counts;
}

function lookupEligible(item: Item, plan: Plan): boolean {
  if (item.kind !== 'candidate' || item.read !== 'done' || item.excluded) return false;
  return !(item.brand && plan.independent);
}

/** A candidate needs a duplicate check once its page is read, it meets the criteria, and nothing has answered yet. */
export function normalizeCrm(item: Item, plan: Plan): Item {
  if (!lookupEligible(item, plan) || !item.page) return item;
  const met = criteriaOutcome(item.page.observations, plan.criteria).met;
  if (met && item.crm === 'n/a') return { ...item, crm: 'pending' };
  if (!met && item.crm === 'pending') return { ...item, crm: 'n/a' };
  return item;
}
