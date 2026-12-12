import type { LookupCandidate } from './types';
import type { ZmLead } from './zitemaker-schema';

/**
 * Local comparison of a prospect against CRM leads. Nothing here talks to the network and nothing
 * here can say "new": it only grades each lead as `existing`, `ambiguous` or `none`. A caller that
 * saw every page and got only `none` is the one that may say new.
 */

export type MatchGrade = 'existing' | 'ambiguous' | 'none';

/** Hosts shared by many businesses. A match on the bare host proves nothing; the first path segment must match too. */
const SHARED_HOSTS = new Set([
  'facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'google.com', 'goo.gl', 'g.page',
  'yell.com', 'yelp.com', 'trustpilot.com', 'linktr.ee', 'business.site', 'wixsite.com', 'squarespace.com', 'wordpress.com', 'weebly.com',
  'godaddysites.com', 'nhs.uk', 'bing.com', 'maps.apple.com', 'checkatrade.com', 'treatwell.co.uk', 'fresha.com', 'booksy.com',
]);

const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'live.co.uk', 'msn.com', 'yahoo.com', 'yahoo.co.uk',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'btinternet.com', 'sky.com', 'talktalk.net', 'virginmedia.com',
]);

const LEGAL_WORDS = new Set(['ltd', 'limited', 'llc', 'inc', 'incorporated', 'plc', 'llp', 'co', 'company', 'corp', 'corporation', 'pllc', 'gmbh', 'the', 'and', 'of']);
const GENERIC_WORDS = new Set([
  'dental', 'dentist', 'dentists', 'dentistry', 'practice', 'clinic', 'clinics', 'surgery', 'centre', 'center', 'care', 'studio', 'studios', 'group',
  'services', 'service', 'solutions', 'associates', 'partners', 'health', 'healthcare', 'medical', 'orthodontics', 'orthodontic', 'smile', 'smiles',
]);

export interface SiteKey {
  readonly host: string;
  /** What identifies the business on the host: the host itself, or host plus first path segment on a shared host. */
  readonly key: string;
  /** Whether the key identifies one business. A bare social profile root does not. */
  readonly identifying: boolean;
}

export function siteKey(raw: string | null | undefined): SiteKey | null {
  const text = (raw ?? '').trim();
  if (text === '') return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!host.includes('.') || /\s/.test(host)) return null;
  if (!SHARED_HOSTS.has(host)) return { host, key: host, identifying: true };
  const segment = url.pathname.split('/').find((part) => part !== '');
  return segment ? { host, key: `${host}/${segment.toLowerCase()}`, identifying: true } : { host, key: host, identifying: false };
}

/** Lowercase ASCII words: accents folded, `&` as a word, punctuation dropped. */
export function nameWords(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word !== '');
}

/** The words that identify a business: legal suffixes and trade words removed. */
export function coreWords(name: string): string[] {
  const words = nameWords(name).filter((word) => !LEGAL_WORDS.has(word));
  const distinctive = words.filter((word) => !GENERIC_WORDS.has(word));
  return distinctive.length > 0 ? distinctive : words;
}

const squish = (words: readonly string[]): string => words.join('');

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j] ?? 0;
      row[j] = Math.min(above + 1, (row[j - 1] ?? 0) + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length] ?? 0;
}

function closeSquished(a: string, b: string): boolean {
  if (a === '' || b === '') return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 5 && long.includes(short)) return true;
  return short.length >= 6 && editDistance(a, b) <= (short.length >= 10 ? 2 : 1);
}

export function sameName(a: string, b: string): boolean {
  const left = nameWords(a).filter((word) => !LEGAL_WORDS.has(word));
  const right = nameWords(b).filter((word) => !LEGAL_WORDS.has(word));
  return left.length > 0 && left.toSorted().join(' ') === right.toSorted().join(' ');
}

/** Every site a lead is known by: its website, its source links, and the business domain of its email addresses. */
export function leadSites(lead: ZmLead): SiteKey[] {
  const fromEmail = [lead.email, ...lead.other_emails].flatMap((email) => {
    const domain = email?.split('@')[1]?.toLowerCase();
    return domain && !FREE_MAIL.has(domain) ? [domain] : [];
  });
  return [lead.website, ...lead.source_urls, ...fromEmail].flatMap((raw) => siteKey(raw) ?? []);
}

function sharesSite(candidate: SiteKey, lead: ZmLead): boolean {
  return candidate.identifying && leadSites(lead).some((site) => site.identifying && site.key === candidate.key);
}

function candidateSquished(candidate: LookupCandidate, site: SiteKey | null): string[] {
  const label = site && !SHARED_HOSTS.has(site.host) ? (site.host.split('.')[0] ?? '') : '';
  return [squish(coreWords(candidate.name)), label].filter((each) => each.length >= 4);
}

function nameGrade(candidate: LookupCandidate, site: SiteKey | null, lead: ZmLead): MatchGrade {
  const leadSquished = squish(coreWords(lead.business_name));
  if (sameName(candidate.name, lead.business_name)) {
    return lead.website === null || (site !== null && sharesSite(site, lead)) ? 'existing' : 'ambiguous';
  }
  return candidateSquished(candidate, site).some((each) => closeSquished(each, leadSquished)) ? 'ambiguous' : 'none';
}

export function gradeLead(candidate: LookupCandidate, lead: ZmLead): MatchGrade {
  const site = siteKey(candidate.website);
  if (site && sharesSite(site, lead)) return 'existing';
  return nameGrade(candidate, site, lead);
}

const RANK: Readonly<Record<MatchGrade, number>> = { none: 0, ambiguous: 1, existing: 2 };

export function bestGrade(grades: Iterable<MatchGrade>): MatchGrade {
  return [...grades].reduce<MatchGrade>((best, grade) => (RANK[grade] > RANK[best] ? grade : best), 'none');
}

/** The searches that together should surface every lead this prospect could be, most precise first. */
export function searchTerms(candidate: LookupCandidate): string[] {
  const site = siteKey(candidate.website);
  const words = coreWords(candidate.name);
  const longest = words.toSorted((a, b) => b.length - a.length).find((word) => word.length >= 4);
  const prefix = squish(words).slice(0, 5);
  const label = site && !SHARED_HOSTS.has(site.host) ? (site.host.split('.')[0] ?? '') : '';
  const partial = prefix.length === 5 && words.length > 1 ? prefix : undefined;
  const terms = [site?.key, label.length >= 4 ? label : undefined, candidate.name.trim(), longest, partial];
  return [...new Set(terms.flatMap((term) => (term && term.trim() !== '' ? [term.trim()] : [])))];
}

/** Whether the prospect carries enough evidence for "new" to be a meaningful answer. */
export function hasIdentity(candidate: LookupCandidate): boolean {
  const site = siteKey(candidate.website);
  return nameWords(candidate.name).length > 0 && site !== null && site.identifying;
}
