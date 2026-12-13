import type { SearchProviderId, SearchSettings, SearchTestResult } from '@liberty/domain';
import { braveSearchProvider, openStreetMapProvider, searxngSearchProvider, serperSearchProvider, tavilySearchProvider, DiscoveryError, type SearchProvider } from './search';

export function configuredSearch(settings: Partial<SearchSettings>, local: boolean, directory = openStreetMapProvider({ overpassUrl: settings.overpassUrl })): SearchProvider[] {
  const web: SearchProvider[] = [];
  if (settings.searxngUrl) web.push(searxngSearchProvider({ baseUrl: settings.searxngUrl }));
  if (settings.tavilyApiKey) web.push(tavilySearchProvider({ apiKey: settings.tavilyApiKey }));
  if (settings.serperApiKey) {
    const serper = serperSearchProvider({ apiKey: settings.serperApiKey });
    if (local) web.unshift(serper);
    else web.push(serper);
  }
  if (settings.braveApiKey) web.push(braveSearchProvider({ apiKey: settings.braveApiKey }));
  return [...web, directory];
}

export async function testSearch(settings: SearchSettings, provider: SearchProviderId, signal: AbortSignal): Promise<SearchTestResult> {
  const start = Date.now();
  const source = configuredSearch(settings, false).find(entry => entry.id === provider);
  const result = (ok: boolean, message: string, hitCount = 0) => ({ ok, provider, hitCount, message, latencyMs: Date.now() - start });
  if (!source) return result(false, 'Not configured');
  const local = provider === 'openstreetmap';
  try {
    const response = await source.discover({ query: 'example domain', limit: 3, place: local ? 'Manchester' : null,
      category: local ? { id: 'dentist', label: 'dental practice', osm: 'amenity=dentist' } : null }, signal);
    return result(true, 'Search responded', response.hits.length);
  } catch (error) {
    signal.throwIfAborted();
    return result(false, error instanceof DiscoveryError ? error.kind : 'Probe failed');
  }
}
