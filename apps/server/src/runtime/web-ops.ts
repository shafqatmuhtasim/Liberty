import type { ProvenanceSource, SearchSettings } from '@liberty/domain';
import { configuredSearch } from '../research/config';
import { extractPage } from '../research/html';
import type { PageFetcher } from '../research/net';
import type { Discovered, SearchProvider } from '../research/search';

export interface WebSearchHit {
  readonly title: string;
  readonly url: string;
  readonly snippet: string | null;
  readonly provider: string;
}

export interface WebFetchOutput {
  readonly requestedUrl: string;
  readonly finalUrl: string;
  readonly status: number;
  readonly contentType: string;
  readonly title: string;
  readonly text: string;
  readonly observedAt: string;
  readonly truncated: boolean;
  readonly source: ProvenanceSource;
}

export type ResolveSearchProviders = (settings: SearchSettings, signal: AbortSignal) => readonly SearchProvider[];

export function resolveWebSearchProviders(settings: SearchSettings): readonly SearchProvider[] {
  return configuredSearch(settings, false).filter((p) => p.id !== 'openstreetmap');
}

export async function runWebSearchQuery(
  providers: readonly SearchProvider[],
  query: string,
  limit: number,
  signal: AbortSignal,
): Promise<{ readonly hits: readonly WebSearchHit[]; readonly observedAt: string | null; readonly error?: string }> {
  if (providers.length === 0) {
    return {
      hits: [],
      observedAt: null,
      error: 'No web search provider is configured (configure SearXNG, Tavily, Serper, or Brave in Settings -> Search).',
    };
  }

  let lastError: string | undefined;
  for (const provider of providers) {
    const queryReq = { query, category: null, place: null, limit };
    if (provider.supports(queryReq) !== null) continue;
    try {
      const res = await provider.discover(queryReq, signal);
      const hits: WebSearchHit[] = res.hits.slice(0, limit).map((h: Discovered) => ({
        title: h.name,
        url: h.website ?? h.sourceUrl,
        snippet: h.address ?? h.brand,
        provider: res.providerId,
      }));
      return { hits, observedAt: res.observedAt };
    } catch (err) {
      signal.throwIfAborted();
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  return { hits: [], observedAt: null, ...(lastError ? { error: lastError } : { error: 'No search provider responded' }) };
}

export async function runWebFetchUrl(
  fetcher: PageFetcher,
  url: string,
  signal: AbortSignal,
): Promise<WebFetchOutput> {
  const page = await fetcher.fetchPage(url, signal);
  const extracted = extractPage(page.body, new URL(page.finalUrl));
  const title = extracted.title?.trim() || page.finalUrl;
  const text = extracted.text || page.body;
  return {
    requestedUrl: page.requestedUrl,
    finalUrl: page.finalUrl,
    status: page.status,
    contentType: page.contentType,
    title,
    text,
    observedAt: page.observedAt,
    truncated: page.truncated,
    source: {
      url: page.finalUrl,
      title,
      observedAt: page.observedAt,
      status: 'read',
    },
  };
}
