/**
 * Repeated work, found by counting. Pure and deterministic: no model reads the owner's messages. A group
 * of near-identical requests that recurs on several days becomes evidence for a skill or, when it recurs on
 * a steady rhythm, for a responsibility. Nothing here is stored; callers re-derive it from the ledger.
 */
import type { SuggestionCadence, Suggestion, SuggestionEvidence } from './types';

export const MIN_REPEATS = 3;
export const MIN_DAYS = 2;
/** After a decline, this many new requests on this many days bring the suggestion back. */
export const RESURFACE_REPEATS = 3;
const MAX_EVIDENCE = 5;
const EXCERPT_CHARS = 160;
const MIN_SHARED = 3;
const MIN_OVERLAP = 0.6;
const CORE_SHARE = 0.6;
const DAY_MS = 86_400_000;

const STOPWORDS = new Set(
  (
    'a an the and or but if so to of in on at by for from with without into onto about as is are was were be been being am do does did done ' +
    'i me my mine we us our you your it its this that these those there here what which who whom how when where why can could would should ' +
    'will shall may might must please just now then some any all more most very too also again another new next need needs want wants like ' +
    'help let lets get got have has had not no yes ok okay hey hi thanks thank'
  ).split(' '),
);

export interface RequestRow {
  readonly id: string;
  readonly at: string;
  readonly text: string;
}

/** A request reduced to its meaning words: `stem` to compare, `word` to show. */
interface Request {
  readonly row: RequestRow;
  readonly stems: readonly string[];
}

export interface Decision {
  readonly decision: 'declined' | 'accepted';
  readonly memberIds: readonly string[];
  readonly decidedAt: string;
}

const stemOf = (word: string): string => {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
};

const WORD = /[\p{L}\p{N}]+/gu;

/** The meaning words of a message in the order they first appear, as stems. */
export function stemsOf(text: string): readonly string[] {
  const seen = new Set<string>();
  for (const word of text.toLowerCase().match(WORD) ?? []) {
    if (word.length >= 3 && !STOPWORDS.has(word)) seen.add(stemOf(word));
  }
  return [...seen];
}

const sharedCount = (a: readonly string[], b: ReadonlySet<string>): number => a.filter((s) => b.has(s)).length;

function similar(a: Request, b: Request): boolean {
  const shared = sharedCount(a.stems, new Set(b.stems));
  return shared >= MIN_SHARED && shared / Math.min(a.stems.length, b.stems.length) >= MIN_OVERLAP;
}

/** Single-linkage groups of similar requests. Quadratic, over at most a few hundred rows. */
function groupRequests(requests: readonly Request[]): Request[][] {
  const parent = requests.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root]!;
    return root;
  };
  for (let i = 0; i < requests.length; i++) {
    for (let j = i + 1; j < requests.length; j++) {
      if (similar(requests[i]!, requests[j]!)) parent[find(j)] = find(i);
    }
  }
  const groups = new Map<number, Request[]>();
  requests.forEach((request, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), request]);
  });
  return [...groups.values()];
}

const dayOf = (at: string): string => at.slice(0, 10);
const distinctDays = (rows: readonly RequestRow[]): number => new Set(rows.map((r) => dayOf(r.at))).size;

/** The words most of the group's requests share, in the order the first request used them. */
function coreWords(group: readonly Request[]): readonly string[] {
  const counts = new Map<string, number>();
  for (const r of group) for (const s of r.stems) counts.set(s, (counts.get(s) ?? 0) + 1);
  return (group[0]?.stems ?? []).filter((s) => (counts.get(s) ?? 0) / group.length >= CORE_SHARE);
}

/** A steady rhythm of one request per day or per week, judged on the median gap between the days it came up. */
export function cadenceOf(rows: readonly RequestRow[]): SuggestionCadence | null {
  const days = [...new Set(rows.map((r) => dayOf(r.at)))].sort();
  if (days.length < MIN_REPEATS) return null;
  const gaps = days.slice(1).map((d, i) => (Date.parse(d) - Date.parse(days[i]!)) / DAY_MS);
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  if (median >= 6 && median <= 8 && sorted.every((g) => g >= 5 && g <= 9)) return 'weekly';
  if (median === 1 && days.length >= 4) return 'daily';
  return null;
}

function confidenceOf(count: number, days: number): Suggestion['confidence'] {
  if (count >= 6 && days >= 4) return 'high';
  return count >= 4 && days >= 3 ? 'medium' : 'low';
}

const excerptOf = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= EXCERPT_CHARS ? flat : `${flat.slice(0, EXCERPT_CHARS - 1).trimEnd()}…`;
};

const titleOf = (group: readonly Request[], core: readonly string[], display: ReadonlyMap<string, string>): string => {
  const words = core.map((s) => display.get(s) ?? s).slice(0, 4);
  const text = words.join(' ') || excerptOf(group[0]?.row.text ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function uncertaintyOf(count: number, days: number, cadence: SuggestionCadence | null): string {
  const rhythm = cadence === null ? 'No steady rhythm was found, so this is a workflow, not a schedule.' : `They came ${cadence === 'weekly' ? 'about once a week' : 'most days'}.`;
  return `Counted ${String(count)} similar requests over ${String(days)} days, matched by shared words, so the wording may differ. ${rhythm}`;
}

function build(members: readonly Request[], reason: Suggestion['reason'], display: ReadonlyMap<string, string>): Suggestion {
  const rows = members.map((m) => m.row);
  const days = distinctDays(rows);
  const cadence = cadenceOf(rows);
  const core = coreWords(members);
  const evidence: SuggestionEvidence[] = rows.slice(-MAX_EVIDENCE).map((r) => ({ ledgerId: r.id, at: r.at as Suggestion['firstAt'], excerpt: excerptOf(r.text) }));
  return {
    id: rows[0]!.id,
    proposes: cadence === null ? 'skill' : 'responsibility',
    title: titleOf(members, core, display),
    reason,
    cadence,
    count: rows.length,
    days,
    firstAt: rows[0]!.at as Suggestion['firstAt'],
    lastAt: rows.at(-1)!.at as Suggestion['lastAt'],
    confidence: confidenceOf(rows.length, days),
    uncertainty: uncertaintyOf(rows.length, days, cadence),
    evidence,
    memberIds: rows.map((r) => r.id),
  };
}

/**
 * What the owner's earlier answers leave of a group. Accepted work stays quiet. A declined group stays quiet
 * until enough new requests have followed the decline, and then only those new requests are the evidence.
 */
function afterDecisions(group: readonly Request[], decisions: readonly Decision[]): { members: readonly Request[]; reason: Suggestion['reason'] } | null {
  const ids = new Set(group.map((r) => r.row.id));
  const related = decisions.filter((d) => d.memberIds.some((id) => ids.has(id)));
  if (related.length === 0) return { members: group, reason: 'repeated' };
  if (related.some((d) => d.decision === 'accepted')) return null;
  const known = new Set(related.flatMap((d) => d.memberIds));
  const since = related.reduce((latest, d) => (d.decidedAt > latest ? d.decidedAt : latest), '');
  const fresh = group.filter((r) => !known.has(r.row.id) && r.row.at > since);
  const enough = fresh.length >= RESURFACE_REPEATS && distinctDays(fresh.map((r) => r.row)) >= MIN_DAYS;
  return enough ? { members: fresh, reason: 'changed' } : null;
}

/** The requests worth comparing, and the first spelling seen of each stem so titles read as words, not stems. */
function toRequests(rows: readonly RequestRow[]): { readonly requests: Request[]; readonly display: Map<string, string> } {
  const display = new Map<string, string>();
  const requests: Request[] = [];
  for (const row of rows) {
    const stems = stemsOf(row.text);
    if (stems.length < MIN_SHARED) continue;
    for (const word of row.text.toLowerCase().match(WORD) ?? []) display.set(stemOf(word), display.get(stemOf(word)) ?? word);
    requests.push({ row, stems });
  }
  return { requests, display };
}

const newestFirst = (a: Suggestion, b: Suggestion): number => {
  if (a.lastAt !== b.lastAt) return a.lastAt < b.lastAt ? 1 : -1;
  return a.id < b.id ? -1 : 1;
};

/** All suggestions the ledger supports right now, newest activity first. `rows` must be oldest first. */
export function findSuggestions(rows: readonly RequestRow[], decisions: readonly Decision[]): Suggestion[] {
  const { requests, display } = toRequests(rows);
  const out: Suggestion[] = [];
  for (const group of groupRequests(requests)) {
    if (group.length < MIN_REPEATS || coreWords(group).length < 2) continue;
    const kept = afterDecisions(group, decisions);
    if (kept === null || distinctDays(kept.members.map((m) => m.row)) < MIN_DAYS) continue;
    out.push(build(kept.members, kept.reason, display));
  }
  return out.sort(newestFirst);
}
