import { extractPage } from './html';
import { FetchError } from './net';
import type { PageFetcher } from './net';
import { needsBrowser, observePage } from './observe';
import type { PageRecord } from './observe';
import type { Plan } from './request';
import { DiscoveryError } from './search';
import type { Discovered, DiscoveryResult, SearchProvider } from './search';
import type { CrmStatus, Discovery, Item } from './state';
import { normalizeCrm, ResearchError, targetOf } from './state';

export interface CrmCandidate {
  readonly name: string;
  readonly website: string;
}

export type CrmLookup = (candidate: CrmCandidate, signal: AbortSignal) => Promise<CrmStatus>;

export type DiscoveryOutcome =
  | { readonly kind: 'found'; readonly result: DiscoveryResult }
  | { readonly kind: 'unavailable'; readonly note: string }
  | { readonly kind: 'capacity'; readonly note: string };

const LISTING_HOSTS = [
  'facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'tiktok.com', 'youtube.com', 'yelp.com', 'yelp.co.uk',
  'tripadvisor.com', 'tripadvisor.co.uk', 'yell.com', 'checkatrade.com', 'trustpilot.com', 'google.com', 'google.co.uk', 'nhs.uk',
  'wikipedia.org', 'doctify.com', 'treatwell.co.uk', 'fresha.com', 'thomsonlocal.com', 'freeindex.co.uk', 'bing.com', 'duckduckgo.com',
];

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function isListingHost(host: string): boolean {
  return LISTING_HOSTS.some((listing) => host === listing || host.endsWith(`.${listing}`));
}

/** Cap on candidates kept from one search, sized to the target so a large result set cannot cause a long run. */
export function candidateLimit(plan: Plan): number {
  return Math.min(plan.maxProspects ?? 60, 60, Math.max(12, targetOf(plan) * 4));
}

function staticExclusion(hit: Discovered, host: string | null, seen: Map<string, string>, sourceLabel: string): string | null {
  if (!hit.website || !host) return `No website listed in the ${sourceLabel}`;
  if (isListingHost(host)) return 'The listed website is a directory or social page, not the business’s own site';
  const first = seen.get(host);
  return first ? `Same website as “${first}”` : null;
}

/** One candidate per discovered entry. Entries that can never be prospects are kept and counted, so nothing is silently dropped. */
export function candidatesFrom(result: DiscoveryResult): Item[] {
  const seen = new Map<string, string>();
  return result.hits.map((hit, index) => {
    const host = hit.website ? hostOf(hit.website) : null;
    const excluded = staticExclusion(hit, host, seen, result.sourceLabel);
    if (host && !excluded) seen.set(host, hit.name);
    return {
      key: host && !excluded ? host : `entry:${String(index)}:${hit.sourceUrl}`,
      kind: 'candidate' as const,
      name: hit.name,
      url: hit.website ?? hit.sourceUrl,
      address: hit.address,
      brand: hit.brand,
      listing: { label: result.sourceLabel, url: hit.sourceUrl, observedAt: result.observedAt },
      excluded,
      read: excluded ? ('skipped' as const) : ('queued' as const),
      readNote: null,
      page: null,
      crm: 'n/a' as const,
      crmNote: null,
      crmCheckedAt: null,
    };
  });
}

export function discoveryFrom(result: DiscoveryResult, kept: number): Discovery {
  return {
    status: 'done',
    providerLabel: result.providerLabel,
    sourceLabel: result.sourceLabel,
    attribution: result.attribution,
    observedAt: result.observedAt,
    dataAsOf: result.dataAsOf,
    resolvedPlace: result.resolvedPlace,
    total: kept,
    truncated: result.truncated,
    note: null,
  };
}

export async function runDiscovery(plan: Plan, providers: readonly SearchProvider[], signal: AbortSignal): Promise<DiscoveryOutcome> {
  const query = { query: plan.query, category: plan.category, place: plan.place, limit: candidateLimit(plan) };
  const reasons: string[] = [];
  let capacity = false;
  signal.throwIfAborted();
  for (const provider of providers) {
    const unsupported = provider.supports(query);
    if (unsupported) {
      reasons.push(`${provider.label}: ${unsupported}`);
      continue;
    }
    try {
      const result = await provider.discover(query, signal);
      signal.throwIfAborted();
      return { kind: 'found', result };
    } catch (err) {
      signal.throwIfAborted();
      if (!(err instanceof DiscoveryError)) throw err;
      if (err.kind === 'capacity') capacity = true;
      reasons.push(`${provider.label}: ${err.message}`);
    }
  }
  const detail = reasons.length > 0 ? reasons.join('; ') : 'No discovery source is configured';
  return { kind: capacity ? 'capacity' : 'unavailable', note: detail };
}

/** Fails clearly when there is nothing to fall back on; with supplied URLs the run continues without discovery. */
export function requireFallback(plan: Plan, note: string): void {
  if (plan.urls.length === 0) {
    throw new ResearchError('discovery_unavailable', `Prospect discovery is unavailable, and no page URLs were supplied to read instead. ${note}. Send public page URLs to get a report from those.`);
  }
}

function failed(item: Item, note: string): Item {
  return { ...item, read: 'failed', readNote: note };
}

/** Reads one page and records what it shows. Network trouble is recorded against the page, never thrown, except cancellation. */
export async function readItem(item: Item, fetcher: PageFetcher, plan: Plan, signal: AbortSignal, now: () => Date, reserveRender?: () => Promise<boolean>): Promise<Item> {
  try {
    const page = await fetcher.fetchPage(item.url, signal, reserveRender);
    const extracted = extractPage(page.body, new URL(page.finalUrl));
    if (!page.rendered && needsBrowser(extracted)) return failed(item, 'The page needs a browser (JavaScript) to show its content, so it was not read');
    const sublinks = extracted.links
      .filter((l) => /^https?:\/\//i.test(l.href))
      .slice(0, 12)
      .map((l) => ({ href: l.href, text: l.text }));
    const record: PageRecord = {
      ...(item.kind === 'url' ? { excerpt: extracted.text.replace(/\s+/g, ' ').trim().slice(0, 1200) } : {}),
      ...(item.kind === 'url' && sublinks.length > 0 ? { sublinks } : {}),
      requestedUrl: page.requestedUrl,
      url: page.finalUrl,
      observedAt: page.observedAt,
      status: page.status,
      title: extracted.title,
      description: extracted.description,
      truncated: page.truncated,
      observations: observePage(extracted, page.finalUrl, now()),
    };
    return normalizeCrm({ ...item, read: 'done', readNote: null, page: record }, plan);
  } catch (err) {
    if (err instanceof FetchError && err.code !== 'aborted') return failed(item, err.message);
    throw err;
  }
}

const isCrmStatus = (value: unknown): value is CrmStatus => value === 'new' || value === 'existing' || value === 'ambiguous' || value === 'unknown';

/** Asks the injected CRM check. Any failure or odd answer becomes `unknown`, which can never read as "new". */
export async function lookupItem(item: Item, lookup: CrmLookup | undefined, signal: AbortSignal, now: () => Date): Promise<Item> {
  const checkedAt = now().toISOString();
  if (!lookup) return { ...item, crm: 'unknown', crmNote: 'no Zitemaker connection was available', crmCheckedAt: null };
  try {
    const answer = await lookup({ name: item.name, website: item.url }, AbortSignal.any([signal, AbortSignal.timeout(20_000)]));
    const crm: CrmStatus = isCrmStatus(answer) ? answer : 'unknown';
    return { ...item, crm, crmNote: crm === answer ? null : 'the check returned an unrecognised answer', crmCheckedAt: checkedAt };
  } catch (err) {
    if (signal.aborted) throw err;
    return { ...item, crm: 'unknown', crmNote: 'the Zitemaker check failed or timed out', crmCheckedAt: null };
  }
}
