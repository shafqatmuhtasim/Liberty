import type { ExtractedPage } from './html';
import type { Criterion } from './request';

/**
 * A fact read from one page, with the words that show it. Observations are what the page said on the day it was read.
 * They never include a judgment about fit; that is `criteriaOutcome`'s job and is labeled separately in the report.
 */
export type ObservationKind = 'insecure' | 'no-viewport' | 'old-copyright' | 'booking-found' | 'booking-missing' | 'thin-page';

export interface Observation {
  readonly kind: ObservationKind;
  readonly claim: string;
  /** Text copied from the page (or the address read). Null only for a scoped absence, which states its scope in the claim. */
  readonly evidence: string | null;
}

export interface PageRecord {
  readonly excerpt?: string;
  readonly sublinks?: readonly { readonly href: string; readonly text: string }[];
  readonly requestedUrl: string;
  readonly url: string;
  readonly observedAt: string;
  readonly status: number;
  readonly title: string | null;
  readonly description: string | null;
  readonly truncated: boolean;
  readonly observations: readonly Observation[];
}

const BOOKING_WORDS =
  /\b(book(?:ing)?\s*(?:online|now|an?\s+appointment|your\s+appointment|a\s+visit)?|request\s+an?\s+appointment|make\s+an?\s+appointment|schedule\s+(?:an?\s+)?(?:appointment|visit))\b/i;
const BOOKING_HOSTS = /(calendly\.|simplybook\.|setmore\.|jane\.app|dentally\.|acuityscheduling\.|fresha\.|treatwell\.|nhs\.uk\/.*book|patient-?portal|portal\.)/i;
const BOOKING_PATHS = /(\/book(?:ing|-online|-now)?\b|\/appointments?\b|\/schedule\b)/i;

const SATISFIED_BY: Readonly<Record<Criterion, readonly ObservationKind[]>> = {
  redesign: ['insecure', 'no-viewport', 'old-copyright'],
  mobile: ['no-viewport'],
  secure: ['insecure'],
  booking: ['booking-missing'],
};

const CRITERION_WORDS: Readonly<Record<Criterion, string>> = {
  redesign: 'website looks due for a redesign',
  mobile: 'page is not set up for phones',
  secure: 'site is not served over HTTPS',
  booking: 'no online booking found',
};

export function criterionLabel(criterion: Criterion): string {
  return CRITERION_WORDS[criterion];
}

function around(text: string, index: number, length: number): string {
  const from = Math.max(0, index - 40);
  return text.slice(from, Math.min(text.length, index + length + 40)).replace(/\s+/g, ' ').trim();
}

function copyrightObservation(text: string, thisYear: number): Observation | null {
  let newest: { year: number; at: number; len: number } | null = null;
  for (const m of text.matchAll(/(?:©|copyright)\s*(?:\(c\)\s*)?(?:\d{4}\s*[-–]\s*)?(\d{4})\b/gi)) {
    const year = Number.parseInt(m[1] ?? '', 10);
    if (year >= 1995 && year <= thisYear + 1 && (!newest || year > newest.year)) newest = { year, at: m.index, len: m[0].length };
  }
  if (!newest || newest.year > thisYear - 3) return null;
  return { kind: 'old-copyright', claim: `The page footer shows a copyright year of ${String(newest.year)}`, evidence: around(text, newest.at, newest.len) };
}

function bookingObservation(page: ExtractedPage): Observation {
  const hit = page.links.find((l) => BOOKING_WORDS.test(l.text) || BOOKING_HOSTS.test(l.href) || BOOKING_PATHS.test(new URL(l.href).pathname));
  if (hit) {
    return { kind: 'booking-found', claim: 'An online booking link is present on the page', evidence: `Link “${hit.text || 'untitled'}” → ${hit.href}` };
  }
  const word = BOOKING_WORDS.exec(page.text);
  if (word) return { kind: 'booking-found', claim: 'Booking wording is present on the page', evidence: around(page.text, word.index, word[0].length) };
  return {
    kind: 'booking-missing',
    claim: 'No online booking link or booking wording was found on the page read (this page only; other pages were not read)',
    evidence: `Checked ${String(page.links.length)} links and ${String(page.text.length)} characters of text`,
  };
}

/** Everything the page directly shows, as dated, evidenced facts. */
export function observePage(page: ExtractedPage, finalUrl: string, now: Date): Observation[] {
  const out: Observation[] = [];
  if (finalUrl.startsWith('http://')) out.push({ kind: 'insecure', claim: 'The page is served over plain HTTP, not HTTPS', evidence: finalUrl });
  if (page.isHtml && !page.hasViewport) {
    out.push({ kind: 'no-viewport', claim: 'The page declares no mobile viewport', evidence: 'No viewport meta tag found in the page head' });
  }
  const copyright = copyrightObservation(page.text, now.getUTCFullYear());
  if (copyright) out.push(copyright);
  out.push(bookingObservation(page));
  if (page.text.length < 200) out.push({ kind: 'thin-page', claim: 'Very little text was readable on the page', evidence: `${String(page.text.length)} characters` });
  return out;
}

/** The page needs a browser when its readable text is tiny and it is built from scripts. Such pages stay unread. */
export function needsBrowser(page: ExtractedPage): boolean {
  if (!page.isHtml || page.text.length >= 200) return false;
  return page.scriptCount >= 3 || page.hasAppRoot || /javascript/i.test(page.noscriptText);
}

export interface CriteriaOutcome {
  readonly met: boolean;
  readonly matched: readonly Observation[];
  readonly unmet: readonly Criterion[];
}

/** Applies the owner's criteria to recorded observations. Every requested criterion must be supported by an observation. */
export function criteriaOutcome(observations: readonly Observation[], criteria: readonly Criterion[]): CriteriaOutcome {
  const matched = new Map<ObservationKind, Observation>();
  const unmet: Criterion[] = [];
  for (const criterion of criteria) {
    const found = observations.filter((o) => SATISFIED_BY[criterion].includes(o.kind));
    if (found.length === 0) unmet.push(criterion);
    for (const o of found) matched.set(o.kind, o);
  }
  return { met: unmet.length === 0, matched: [...matched.values()], unmet };
}

const APPROACH: Readonly<Partial<Record<ObservationKind, string>>> = {
  'no-viewport': 'Lead with how the site reads on a phone, since it declares no mobile layout.',
  insecure: 'Mention the missing HTTPS padlock, which browsers flag to visitors.',
  'old-copyright': 'Point to the dated footer as a sign the site has not been touched in years.',
  'booking-missing': 'Offer online booking on the home page as a concrete first improvement.',
};

/** A starting angle for outreach, taken only from matched observations. It is a suggestion, not a fact. */
export function suggestApproach(matched: readonly Observation[]): string | null {
  const first = matched.map((o) => APPROACH[o.kind]).find((line) => line !== undefined);
  return first ?? null;
}
