export type Criterion = 'redesign' | 'booking' | 'mobile' | 'secure';

export interface Category {
  readonly id: string;
  /** Singular label used in prose. */
  readonly label: string;
  /** OpenStreetMap tag as `key=value`. */
  readonly osm: string;
}

/** What the owner asked for, read from the request text alone. Nothing here comes from a fetched page. */
export interface Plan {
  readonly maxProspects?: number;
  readonly urls: readonly string[];
  readonly droppedUrls: number;
  readonly target: number | null;
  readonly category: Category | null;
  readonly place: string | null;
  readonly discover: boolean;
  readonly independent: boolean;
  readonly criteria: readonly Criterion[];
  /** Request text with URLs removed, used as a free-text search query where a provider supports it. */
  readonly query: string;
}

export const MAX_SUPPLIED_URLS = 10;
export const DEFAULT_TARGET = 5;
export function prospectSearch(plan: Plan): boolean {
  return Boolean(plan.category && plan.place) || /\b(prospects?|leads|businesses|practices|clinics|agencies|companies|zitemaker)\b/i.test(plan.query);
}
const MAX_TARGET = 20;

const CATEGORIES: readonly (Category & { readonly pattern: RegExp })[] = [
  { id: 'dentist', label: 'dental practice', osm: 'amenity=dentist', pattern: /\b(dental|dentists?|dentistry)\b/i },
  { id: 'optician', label: 'optician', osm: 'shop=optician', pattern: /\b(opticians?|optometrists?)\b/i },
  { id: 'vet', label: 'veterinary practice', osm: 'amenity=veterinary', pattern: /\b(vets?|veterinar(?:y|ians?))\b/i },
  { id: 'solicitor', label: 'law firm', osm: 'office=lawyer', pattern: /\b(solicitors?|lawyers?|law firms?)\b/i },
  { id: 'accountant', label: 'accountancy firm', osm: 'office=accountant', pattern: /\b(accountants?|accountancy)\b/i },
  { id: 'estate_agent', label: 'estate agent', osm: 'office=estate_agent', pattern: /\b(estate agents?|letting agents?)\b/i },
  { id: 'physio', label: 'physiotherapy clinic', osm: 'healthcare=physiotherapist', pattern: /\b(physio(?:therap\w+)?)\b/i },
  { id: 'hairdresser', label: 'hair salon', osm: 'shop=hairdresser', pattern: /\b(hairdressers?|hair salons?|barbers?)\b/i },
  { id: 'gym', label: 'gym', osm: 'leisure=fitness_centre', pattern: /\b(gyms?|fitness (?:centres?|centers?|studios?))\b/i },
  { id: 'restaurant', label: 'restaurant', osm: 'amenity=restaurant', pattern: /\brestaurants?\b/i },
  { id: 'cafe', label: 'café', osm: 'amenity=cafe', pattern: /\b(cafes?|café|cafés|coffee shops?)\b/i },
  { id: 'pharmacy', label: 'pharmacy', osm: 'amenity=pharmacy', pattern: /\b(pharmac(?:y|ies)|chemists?)\b/i },
  { id: 'architect', label: 'architecture practice', osm: 'office=architect', pattern: /\barchitects?\b/i },
  { id: 'plumber', label: 'plumber', osm: 'craft=plumber', pattern: /\bplumbers?\b/i },
  { id: 'electrician', label: 'electrician', osm: 'craft=electrician', pattern: /\belectricians?\b/i },
];

const CRITERIA: readonly (readonly [Criterion, RegExp])[] = [
  ['redesign', /\b(re-?design|outdated|out-of-date|dated|moderni[sz]e|refresh|new website|rebuild)\b/i],
  ['booking', /\b(booking|book online|appointments?|scheduling)\b/i],
  ['mobile', /\b(mobile|responsive|phone-friendly)\b/i],
  ['secure', /\b(https|ssl|insecure|not secure)\b/i],
];

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
};

const NOT_PLACES = new Set(['zitemaker', 'liberty', 'liber', 'crm', 'zoho', 'the', 'my', 'a', 'an', 'plan', 'mode']);

/**
 * An address in the request (group 1) and any single quotes around it. An apostrophe belongs to the path or query, never
 * to the host. After an opening quote, the first quote the address does not plainly carry on from closes it.
 */
const URL_IN_TEXT = /'?((?<=')https?:\/\/[^\s<>"'`/?#]+(?:[/?#](?:[^\s<>"'`]|'(?=[\p{L}\p{N}_%/-]))*)?|https?:\/\/[^\s<>"'`/?#]+(?:[/?#][^\s<>"`]*)?)'?/giu;

function trimUrl(raw: string): string {
  return raw.replace(/[.,;:!?'"”’)\]}>]+$/, '');
}

function readUrls(text: string): { urls: string[]; dropped: number } {
  const seen = new Set<string>();
  for (const m of text.matchAll(URL_IN_TEXT)) seen.add(trimUrl(m[1]!));
  const all = [...seen];
  return { urls: all.slice(0, MAX_SUPPLIED_URLS), dropped: Math.max(0, all.length - MAX_SUPPLIED_URLS) };
}

function readTarget(text: string): number | null {
  const words = Object.keys(NUMBER_WORDS).join('|');
  const m = new RegExp(`\\b(?:find|list|get|give(?: me)?|identify|research|shortlist|top)\\s+(?:me\\s+)?(?:the\\s+)?(?:top\\s+)?(\\d{1,2}|${words})\\b`, 'i').exec(text);
  if (!m) return null;
  const raw = (m[1] ?? '').toLowerCase();
  const n = NUMBER_WORDS[raw] ?? Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_TARGET) : null;
}

function readPlace(text: string): string | null {
  for (const m of text.matchAll(/\bin\s+([A-Z][\p{L}'’-]+(?:\s+(?:upon\s+|on\s+|under\s+)?[A-Z][\p{L}'’-]+){0,2})(?:,\s*(UK|England|Scotland|Wales|Ireland|[A-Z][\p{L}]+))?/gu)) {
    const place = m[1] ?? '';
    if (NOT_PLACES.has(place.toLowerCase())) continue;
    return m[2] ? `${place}, ${m[2]}` : place;
  }
  return null;
}

/** Reads the owner's request. Deterministic: the same text always gives the same plan. */
export function parseRequest(text: string): Plan {
  const { urls, dropped } = readUrls(text);
  const category = CATEGORIES.find((c) => c.pattern.test(text)) ?? null;
  const place = readPlace(text);
  const wantsSearch = /\b(find|search|identify|research|shortlist|source|look up|look for|prospects?)\b/i.test(text);
  const discover = (category !== null && place !== null) || (urls.length === 0 && wantsSearch);
  const query = text.replace(URL_IN_TEXT, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const criteria = CRITERIA.filter(([, pattern]) => pattern.test(query)).map(([id]) => id);
  const stripped = category ? { id: category.id, label: category.label, osm: category.osm } : null;
  return {
    urls,
    droppedUrls: dropped,
    target: readTarget(text),
    category: stripped,
    place,
    discover,
    independent: /\bindependent\b/i.test(text),
    criteria,
    query,
  };
}
