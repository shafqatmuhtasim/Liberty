import type { Category } from './request';

/** One business or page a discovery source returned. Names and addresses are the source's claims, not verified facts. */
export interface Discovered {
  readonly name: string;
  readonly website: string | null;
  readonly address: string | null;
  /** Chain or brand the source attaches to this entry, if any. */
  readonly brand: string | null;
  /** A page where the owner can see this entry for themselves. */
  readonly sourceUrl: string;
}

export interface DiscoveryQuery {
  readonly query: string;
  readonly category: Category | null;
  readonly place: string | null;
  readonly limit: number;
}

export interface DiscoveryResult {
  readonly providerId: string;
  readonly providerLabel: string;
  readonly sourceLabel: string;
  readonly attribution: string;
  /** When the query was answered, ISO 8601 UTC. */
  readonly observedAt: string;
  /** Age of the source's own data when it says so. */
  readonly dataAsOf: string | null;
  readonly resolvedPlace: string | null;
  readonly hits: readonly Discovered[];
  readonly truncated: boolean;
}

export type DiscoveryFailure = 'unsupported' | 'unavailable' | 'capacity';

export class DiscoveryError extends Error {
  constructor(
    readonly kind: DiscoveryFailure,
    message: string,
  ) {
    super(message);
    this.name = 'DiscoveryError';
  }
}

export interface SearchProvider {
  readonly id: string;
  readonly label: string;
  /** Null when the provider can answer this query, otherwise why it cannot. */
  supports(query: DiscoveryQuery): string | null;
  discover(query: DiscoveryQuery, signal: AbortSignal): Promise<DiscoveryResult>;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ProviderOptions {
  readonly fetchImpl?: FetchLike;
  readonly now?: () => Date;
  readonly timeoutMs?: number;
}

export interface DirectoryOptions extends ProviderOptions {
  /** Optional operator-supplied endpoint for a private Overpass instance. */
  readonly overpassUrl?: string;
}

const USER_AGENT = 'LiberResearch/1.0 (personal research assistant)';
const CAPACITY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

async function request(fetchImpl: FetchLike, url: string, init: RequestInit, signal: AbortSignal, timeoutMs: number, what: string): Promise<Response> {
  const merged = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, redirect: 'error', signal: merged, headers: { 'user-agent': USER_AGENT, ...init.headers } });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new DiscoveryError('capacity', `${what} did not answer in time or could not be reached`);
  }
  if (CAPACITY_STATUSES.has(res.status)) throw new DiscoveryError('capacity', `${what} is busy (HTTP ${String(res.status)})`);
  if (!res.ok) throw new DiscoveryError('unavailable', `${what} refused the request (HTTP ${String(res.status)})`);
  return res;
}

async function jsonOf(res: Response, what: string): Promise<unknown> {
  const text = await boundedResponse(res, what);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DiscoveryError('capacity', `${what} returned an error page instead of data`);
  }
}

async function boundedResponse(res: Response, what: string): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) throw new DiscoveryError('capacity', `${what} returned an empty response`);
  const decoder = new TextDecoder();
  let remaining = 2_000_000;
  let text = '';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return text + decoder.decode();
      remaining -= part.value.byteLength;
      if (remaining < 0) {
        await reader.cancel();
        throw new DiscoveryError('unavailable', `${what} returned too much data. Narrow the search area.`);
      }
      text += decoder.decode(part.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Normalises a website tag to an http(s) URL or null. Tags often omit the scheme. */
export function normalizeWebsite(raw: string | null): string | null {
  if (!raw) return null;
  const first = raw.split(/[;,\s]/)[0] ?? '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(first) ? first : `https://${first}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

// Only the place name goes to Photon. Repeated lookups reuse the place locally.

const PHOTON = 'https://photon.komoot.io/api/';
const OVERPASS = 'https://overpass.private.coffee/api/interpreter';
const OSM_ATTRIBUTION = '© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)';
const MAX_PLACE_SPAN_DEGREES = 1.0;

interface Place {
  readonly label: string;
  readonly area: string;
}

/** Photon lists west, north, east, south. Keep only finite, ordered coordinates. */
function boxOf(value: unknown): [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite)) return null;
  const [west, north, east, south] = value as [number, number, number, number];
  if (south >= north || west >= east || south < -90 || north > 90 || west < -180 || east > 180) return null;
  return [south, north, west, east];
}

function areaClause(result: Record<string, unknown>, [south, north, west, east]: [number, number, number, number]): string {
  const id = Number(result.osm_id);
  if (result.osm_type === 'R' && Number.isSafeInteger(id) && id > 0) return `area(id:${String(3_600_000_000 + id)})->.a;`;
  return `(${String(south)},${String(west)},${String(north)},${String(east)})`;
}

function placeFrom(result: unknown): Place | null {
  if (!isRecord(result) || !isRecord(result.properties)) return null;
  const props = result.properties;
  const box = boxOf(props.extent);
  const label = [str(props.name), str(props.state), str(props.country)].filter(Boolean).join(', ');
  if (!box || !label) return null;
  const [south, north, west, east] = box;
  if (north - south > MAX_PLACE_SPAN_DEGREES || east - west > MAX_PLACE_SPAN_DEGREES) {
    throw new DiscoveryError('unsupported', `“${label}” is too large to search at once; name a city or town`);
  }
  return { label, area: areaClause(props, box) };
}

function overpassQuery(place: Place, tag: string, limit: number): string {
  const [key, value] = tag.split('=') as [string, string];
  const scope = place.area.startsWith('area') ? '(area.a)' : place.area;
  const head = place.area.startsWith('area') ? place.area : '';
  return `[out:json][timeout:25];${head}nwr["${key}"="${value}"]${scope};out tags center ${String(limit)};`;
}

function elementToHit(element: unknown): Discovered | null {
  if (!isRecord(element) || !isRecord(element.tags)) return null;
  const tags = element.tags;
  const name = str(tags.name);
  if (!name || (element.type !== 'node' && element.type !== 'way' && element.type !== 'relation')) return null;
  const address = [str(tags['addr:housenumber']), str(tags['addr:street']), str(tags['addr:city']), str(tags['addr:postcode'])].filter(Boolean).join(' ');
  return {
    name,
    website: normalizeWebsite(str(tags.website) ?? str(tags['contact:website'])),
    address: address || null,
    brand: str(tags.brand),
    sourceUrl: `https://www.openstreetmap.org/${element.type}/${String(element.id)}`,
  };
}

export function openStreetMapProvider(options: DirectoryOptions = {}): SearchProvider {
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? 45_000;

  const places = new Map<string, Place>();
  let lastLookup = -Infinity;
  async function geocode(placeName: string, signal: AbortSignal): Promise<Place> {
    signal.throwIfAborted();
    const key = placeName.trim().toLowerCase();
    const cached = places.get(key);
    if (cached) return cached;
    if (now().getTime() - lastLookup < 10_000) throw new DiscoveryError('capacity', 'Waiting between place searches');
    lastLookup = now().getTime();
    const url = `${PHOTON}?q=${encodeURIComponent(placeName)}&limit=1&lang=en`;
    const res = await request(fetchImpl, url, { headers: { accept: 'application/json' } }, signal, timeoutMs, 'OpenStreetMap place search');
    const body = await jsonOf(res, 'OpenStreetMap place search');
    const place = isRecord(body) && Array.isArray(body.features) ? placeFrom(body.features[0]) : null;
    if (!place) throw new DiscoveryError('unsupported', `OpenStreetMap does not know a place called “${placeName}”`);
    if (places.size >= 100) places.clear();
    places.set(key, place);
    return place;
  }

  return {
    id: 'openstreetmap',
    label: 'OpenStreetMap (Photon and Overpass)',
    supports(query) {
      if (!query.category) return 'OpenStreetMap discovery needs a known type of business, such as dentists, opticians or solicitors';
      return query.place ? null : 'OpenStreetMap discovery needs a place, such as “in Manchester”';
    },
    async discover(query, signal) {
      const place = await geocode(query.place ?? '', signal);
      const data = overpassQuery(place, query.category?.osm ?? '', 200);
      const res = await request(
        fetchImpl,
        options.overpassUrl || OVERPASS,
        { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: `data=${encodeURIComponent(data)}` },
        signal,
        timeoutMs,
        'Overpass API',
      );
      const body = await jsonOf(res, 'Overpass API');
      if (!isRecord(body) || !Array.isArray(body.elements)) throw new DiscoveryError('capacity', 'Overpass API returned no result set');
      if (typeof body.remark === 'string' && /runtime error|timed out|out of memory/i.test(body.remark)) throw new DiscoveryError('capacity', 'Overpass API ran out of time on this query');
      const hits = body.elements.map(elementToHit).filter((h): h is Discovered => h !== null)
        .sort((a, b) => Number(Boolean(b.website)) - Number(Boolean(a.website)));
      const asOf = isRecord(body.osm3s) ? str(body.osm3s.timestamp_osm_base) : null;
      return {
        providerId: 'openstreetmap',
        providerLabel: 'OpenStreetMap',
        sourceLabel: 'OpenStreetMap listing',
        attribution: OSM_ATTRIBUTION,
        observedAt: now().toISOString(),
        dataAsOf: asOf,
        resolvedPlace: place.label,
        hits: hits.slice(0, query.limit),
        truncated: hits.length > query.limit,
      };
    },
  };
}

// ── Brave Search API: general web search for requests with no known business category. Needs the owner's own API key. ──

const BRAVE = 'https://api.search.brave.com/res/v1/web/search';

export interface BraveOptions extends ProviderOptions {
  readonly apiKey: string;
}

function braveHit(row: unknown): Discovered | null {
  if (!isRecord(row)) return null;
  const raw = str(row.url);
  const name = str(row.title);
  if (!raw || !name || !/^https?:\/\//i.test(raw) || !URL.canParse(raw)) return null;
  const parsed = new URL(raw);
  if (parsed.username || parsed.password) return null;
  const url = parsed.href;
  return { name, website: new URL(url).origin + '/', address: null, brand: null, sourceUrl: url };
}

export function braveSearchProvider(options: BraveOptions): SearchProvider {
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? 15_000;
  return {
    id: 'brave',
    label: 'Brave Search API',
    supports: (query) => (query.query.trim() === '' && !query.category ? 'Brave Search needs a query' : null),
    async discover(query, signal) {
      const text = query.category && query.place ? `${query.category.label}s in ${query.place}` : query.query;
      const url = `${BRAVE}?q=${encodeURIComponent(text)}&count=${String(Math.min(20, Math.max(1, query.limit)))}&safesearch=moderate`;
      const res = await request(fetchImpl, url, { headers: { accept: 'application/json', 'x-subscription-token': options.apiKey } }, signal, timeoutMs, 'Brave Search');
      const body = await jsonOf(res, 'Brave Search');
      const rows = isRecord(body) && isRecord(body.web) && Array.isArray(body.web.results) ? body.web.results : [];
      return {
        providerId: 'brave',
        providerLabel: 'Brave Search',
        sourceLabel: 'Brave Search result',
        attribution: 'Results from Brave Search API',
        observedAt: now().toISOString(),
        dataAsOf: null,
        resolvedPlace: query.place,
        hits: rows.map(braveHit).filter((h): h is Discovered => h !== null).slice(0, query.limit),
        truncated: false,
      };
    },
  };
}

export type SearxngOptions = ProviderOptions & { readonly baseUrl: string };
export type TavilyOptions = ProviderOptions & { readonly apiKey: string };
export type SerperOptions = TavilyOptions;

interface SearchRequest {
  url: string;
  init: RequestInit;
  field: 'results' | 'places' | 'organic';
  sourceLabel: string;
}

function placeHit(row: Record<string, unknown>): Discovered | null {
  const name = str(row.title);
  if (!name) return null;
  const address = str(row.address);
  const website = normalizeWebsite(str(row.website));
  const cid = str(row.cid) ?? (Number.isSafeInteger(row.cid) ? String(row.cid) : null);
  const sourceUrl = website ?? (cid ? `https://www.google.com/maps?cid=${encodeURIComponent(cid)}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${address ?? ''}`.trim())}`);
  return { name, address, website, sourceUrl, brand: null };
}

function searchProvider(options: ProviderOptions, id: string, label: string, attribution: string,
  build: (text: string, count: number, local: boolean) => SearchRequest): SearchProvider {
  return {
    id, label,
    supports: query => query.query.trim() || (query.category && query.place) ? null : 'Missing search query',
    async discover(query, signal) {
      signal.throwIfAborted();
      const local = Boolean(query.category && query.place);
      const text = local ? `${query.category?.label}s in ${query.place}` : query.query;
      const { url, init, field, sourceLabel } = build(text, Math.min(20, Math.max(1, query.limit)), local);
      const response = await request(options.fetchImpl ?? fetch, url, init, signal, options.timeoutMs ?? 15_000, label);
      const body = await jsonOf(response, label);
      const rows = isRecord(body) ? (id === 'serper' && body[field] === undefined ? [] : body[field]) : null;
      if (!Array.isArray(rows)) throw new DiscoveryError('unavailable', `${label} returned no result set`);
      const unique = new Map<string, Discovered>();
      for (const row of rows) {
        if (!isRecord(row)) continue;
        const hit = field === 'places' ? placeHit(row) : braveHit({ title: row.title, url: field === 'organic' ? row.link : row.url });
        if (hit && !unique.has(hit.sourceUrl)) unique.set(hit.sourceUrl, hit);
      }
      const hits = [...unique.values()].sort((left, right) => Number(!!right.website) - Number(!!left.website));
      return { providerId: id, providerLabel: label, attribution, sourceLabel, observedAt: (options.now?.() ?? new Date()).toISOString(),
        dataAsOf: null, resolvedPlace: query.place, hits: hits.slice(0, query.limit), truncated: hits.length > query.limit };
    },
  };
}

export function searxngSearchProvider(options: SearxngOptions): SearchProvider {
  return searchProvider(options, 'searxng', 'SearXNG', 'Results from SearXNG', text => ({
    url: `${options.baseUrl.replace(/\/+$/, '')}/search?q=${encodeURIComponent(text)}&format=json&safesearch=1`,
    init: { method: 'GET', headers: { accept: 'application/json' } }, field: 'results', sourceLabel: 'SearXNG result',
  }));
}

export function tavilySearchProvider(options: TavilyOptions): SearchProvider {
  return searchProvider(options, 'tavily', 'Tavily', 'Results from Tavily Search API', (query, max_results) => ({
    url: 'https://api.tavily.com/search', field: 'results', sourceLabel: 'Tavily result',
    init: { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
      body: JSON.stringify({ query, max_results, search_depth: 'basic' }) },
  }));
}

export function serperSearchProvider(options: SerperOptions): SearchProvider {
  return searchProvider(options, 'serper', 'Serper', 'Results from Serper API', (query, num, local) => ({
    url: `https://google.serper.dev/${local ? 'places' : 'search'}`, field: local ? 'places' : 'organic',
    sourceLabel: local ? 'Google Maps listing (Serper)' : 'Google Search result (Serper)',
    init: { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', 'x-api-key': options.apiKey },
      body: JSON.stringify({ q: query, num }) },
  }));
}
