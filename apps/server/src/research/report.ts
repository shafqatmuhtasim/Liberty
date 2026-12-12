import { sourcesFromMarkdown } from '@liberty/engine';
import { criterionLabel, suggestApproach } from './observe';
import type { Observation, PageRecord } from './observe';
import { prospectSearch } from './request';
import type { Item, State, Verdict } from './state';
import { countVerdicts, targetOf, verdictOf } from './state';

/** Page-derived words go into Markdown as plain text: no link, code or tag syntax survives from them. */
export function plain(text: string, max = 160): string {
  return text
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/[`<>]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** Evidence is shown as a code span so the renderer cannot treat it as formatting. */
function code(text: string): string {
  return `\`${plain(text, 220).replace(/'/g, '’')}\``;
}

function href(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    // Quotes and backticks can survive in an address, and the Library refuses a source that carries one.
    return parsed.href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/'/g, '%27').replace(/`/g, '%60').replace(/\s/g, '%20');
  } catch {
    return null;
  }
}

/** A clickable link whose address is one the executor actually requested or was given. Falls back to plain text. */
function link(label: string, url: string): string {
  const target = href(url);
  const text = plain(label, 100) || 'link';
  return target ? `[${text}](${target})` : text;
}

function when(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function observationLine(o: Observation, observedAt: string): string {
  const evidence = o.evidence ? ` Evidence: ${code(o.evidence)}` : '';
  return `  - ${plain(o.claim, 240)}.${evidence} (observed ${when(observedAt)})`;
}

/** The number each read page carries in the saved source list, by its address. */
type Marks = ReadonlyMap<string, number>;

const pageName = (page: PageRecord): string => page.title || new URL(page.url).hostname;

function pageLine(item: Item, marks: Marks): string[] {
  const page = item.page;
  if (!page) return [`- Page: not read${item.readNote ? ` (${plain(item.readNote, 200)})` : ''}`];
  const note = page.truncated ? '; only the first part of a long page was read' : '';
  const mark = marks.get(href(page.url) ?? '');
  return [`- Page read: ${link(pageName(page), page.url)}, HTTP ${String(page.status)}, ${when(page.observedAt)}${note}${mark ? ` [${String(mark)}]` : ''}`];
}

function listingLine(item: Item): string[] {
  if (!item.listing) return [];
  return [`- Found via: ${link(item.listing.label, item.listing.url)}, observed ${when(item.listing.observedAt)}`];
}

function crmLine(item: Item): string[] {
  if (item.kind !== 'candidate' || item.crm === 'n/a') return [];
  if (item.crm === 'pending') return ['- Zitemaker check: not run yet'];
  const stamp = item.crmCheckedAt ? `, checked ${when(item.crmCheckedAt)}` : '';
  const note = item.crmNote ? ` (${plain(item.crmNote, 160)})` : '';
  const text = { new: 'no matching lead found', existing: 'matching lead exists', ambiguous: 'possible match, needs a human look', unknown: 'could not be determined' }[item.crm];
  return [`- Zitemaker check: ${text}${stamp}${note}`];
}

function judgmentLine(verdict: Verdict, state: State): string[] {
  const criteria = state.plan.criteria;
  if (!verdict.outcome) return [];
  if (criteria.length === 0) return ['- Judgment: no fit criteria were given, so this is a discovery match, not a judged fit'];
  const asked = criteria.map(criterionLabel).join('; ');
  if (!verdict.outcome.met) return [`- Judgment: does not show what was asked (${asked})`];
  return [`- Judgment: shows what was asked (${asked}), based on the observations above`];
}

function observationLines(item: Item): string[] {
  const page = item.page;
  if (!page) return [];
  const excerpt = page.excerpt ? [`- Page excerpt: ${plain(page.excerpt, 300)}`] : [];
  if (!page.observations.length) return excerpt;
  return [...excerpt, '- What the page shows:', ...page.observations.map((o) => observationLine(o, page.observedAt))];
}

function conclusionLines(verdict: Verdict): string[] {
  if (verdict.status === 'qualified') {
    const approach = suggestApproach(verdict.outcome?.matched ?? []);
    return approach ? [`- Suggested approach: ${approach}`] : [];
  }
  return verdict.reasons.length > 0 ? [`- Why: ${verdict.reasons.map((r) => plain(r, 200)).join('; ')}`] : [];
}

function itemBlock(item: Item, verdict: Verdict, state: State, number: number, marks: Marks): string[] {
  const name = item.kind === 'candidate' && item.page ? link(item.name, item.page.url) : plain(item.name, 120);
  const address = item.address ? [`- Address (as listed): ${plain(item.address, 160)}`] : [];
  return [`### ${String(number)}. ${name}`, ...address, ...listingLine(item), ...pageLine(item, marks), ...observationLines(item), ...judgmentLine(verdict, state), ...crmLine(item), ...conclusionLines(verdict)];
}

const CANDIDATE_SECTIONS: readonly { readonly title: string; readonly status: readonly Verdict['status'][]; readonly empty: string }[] = [
  { title: 'Qualified', status: ['qualified'], empty: 'None qualified.' },
  { title: 'Unresolved', status: ['unresolved'], empty: 'None.' },
  { title: 'Excluded', status: ['excluded', 'not_examined'], empty: 'None.' },
];

function rowsWith(state: State, status: readonly Verdict['status'][]): { readonly item: Item; readonly verdict: Verdict }[] {
  return state.items.map((item) => ({ item, verdict: verdictOf(item, state.plan) })).filter((row) => status.includes(row.verdict.status));
}

function section({ title, status, empty }: (typeof CANDIDATE_SECTIONS)[number], state: State, marks: Marks): string[] {
  const rows = rowsWith(state, status);
  if (rows.length === 0) return [`## ${title}`, empty, ''];
  const out = [`## ${title}`];
  rows.forEach((row, index) => out.push(...itemBlock(row.item, row.verdict, state, index + 1, marks), ''));
  return out;
}

function discoveryLines(state: State): string[] {
  const d = state.discovery;
  if (d.status === 'skipped') return [];
  if (d.status === 'unavailable') return [`- Discovery: unavailable. ${plain(d.note ?? 'No source answered', 300)}`];
  const place = d.resolvedPlace ? `; place matched as “${plain(d.resolvedPlace, 120)}”` : '';
  const asOf = d.dataAsOf ? `; source data from ${when(d.dataAsOf)}` : '';
  const more = d.truncated ? '; more entries existed than were examined' : '';
  return [`- Discovery: ${plain(d.providerLabel ?? 'source', 80)} returned ${String(d.total)} entries, queried ${when(d.observedAt ?? state.startedAt)}${place}${asOf}${more}`];
}

function crmSummary(state: State): string[] {
  if (!state.items.some((i) => i.kind === 'candidate')) return [];
  const eligible = state.items.filter((i) => i.kind === 'candidate' && i.read === 'done' && verdictOf(i, state.plan).outcome?.met);
  const incomplete = eligible.filter((i) => i.crm === 'unknown' || i.crm === 'pending').length;
  if (incomplete === 0) return ['- Zitemaker duplicate check: complete for every candidate that met the criteria. It was read-only; nothing was written to Zitemaker.'];
  return [`- Zitemaker duplicate check: INCOMPLETE for ${String(incomplete)} candidate${incomplete === 1 ? '' : 's'}. They are listed as unresolved, not as new.`];
}

function summary(state: State): string[] {
  const c = countVerdicts(state);
  const lines: string[] = [];
  if (state.discovery.status === 'done' && prospectSearch(state.plan)) {
    const target = targetOf(state.plan);
    const given = state.plan.target === null ? ` (no number was given, so ${String(target)} was assumed)` : '';
    const short = c.qualified < target ? ` Fewer than requested qualified, so this is the complete set found.` : '';
    lines.push(`- Qualified: ${String(c.qualified)} of ${String(target)} requested${given}.${short}`);
    lines.push(`- Excluded: ${String(c.excluded)} · Unresolved: ${String(c.unresolved)} · Not examined: ${String(c.not_examined)}`);
  }
  if (state.items.some((i) => i.kind === 'url')) {
    const label = state.items.some((i) => i.kind === 'url' && i.listing) ? 'Search results' : 'Supplied pages';
    lines.push(`- ${label}: ${String(c.read)} read, ${String(c.unread)} not read.`);
  }
  if (state.plan.droppedUrls > 0) lines.push(`- ${String(state.plan.droppedUrls)} supplied URL${state.plan.droppedUrls === 1 ? ' was' : 's were'} not read because only the first 10 are taken.`);
  return [...lines, ...discoveryLines(state), ...crmSummary(state)];
}

function urlSections(state: State, marks: Marks): string[] {
  const rows = state.items.filter((i) => i.kind === 'url');
  if (rows.length === 0) return [];
  const read = rows.filter((i) => i.read === 'done');
  const unread = rows.filter((i) => i.read !== 'done');
  const out = ['## Pages read'];
  if (read.length === 0) out.push('No supplied page could be read.', '');
  read.forEach((item, index) => out.push(...itemBlock(item, verdictOf(item, state.plan), state, index + 1, marks), ''));
  if (unread.length > 0) {
    out.push('## Pages not read', 'These contribute no evidence to this brief.');
    unread.forEach((item) => out.push(`- ${link(item.url, item.url)}: ${plain(item.readNote ?? 'not read', 200)}`));
    out.push('');
  }
  return out;
}

function candidateSections(state: State, marks: Marks): string[] {
  if (!state.items.some((i) => i.kind === 'candidate')) return [];
  return CANDIDATE_SECTIONS.flatMap((each) => section(each, state, marks));
}

function sourceRow(label: string, url: string, status: string): string[] {
  const target = href(url);
  return target ? [`- [${plain(label, 100) || 'link'}](${target}) (${status})`] : [];
}

/**
 * The "## Sources" list the Library saves as data: every page this run read, in the order the brief shows them, then
 * every page it tried and could not read. Listing entries and pages never fetched are not sources.
 */
function sourceRows(state: State): string[] {
  const shown = [...CANDIDATE_SECTIONS.flatMap((each) => rowsWith(state, each.status).map((row) => row.item)), ...state.items.filter((i) => i.kind === 'url')];
  const read = shown.flatMap((item) => (item.read === 'done' && item.page ? sourceRow(pageName(item.page), item.page.url, `read, ${item.page.observedAt.slice(0, 10)}`) : []));
  const failed = shown.flatMap((item) => (item.read === 'failed' ? sourceRow(item.name, item.url, 'could not be read') : []));
  return ['## Sources', ...(read.length + failed.length > 0 ? [...read, ...failed] : ['No sources.'])];
}

/** Numbered by reading the list back exactly as the Library will, so a mark in the text and a saved source cannot disagree. */
function marksFor(rows: readonly string[]): Marks {
  const read = sourcesFromMarkdown(rows.join('\n')).filter((source) => source.status === 'read');
  return new Map(read.map((source, index) => [source.url, index + 1]));
}

/** Strips anything a model could use to smuggle links, headings, tags or fresh instructions into the saved brief. */
export function sanitizeModelText(text: string): string {
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '(link removed)')
    .replace(/^[#>\-*+\s]+/gm, '')
    .replace(/[`[\]]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1500);
}

function synthesisLines(state: State): string[] {
  const s = state.synthesis;
  if (s.status === 'done' && s.text) {
    const quoted = sanitizeModelText(s.text).split('\n').map((line) => `> ${line}`.trimEnd());
    return ['## Model reading of the evidence (judgment, not evidence)', 'Written by a model with no tools from the observations above. It cannot add sources, and nothing here is a verified fact.', '', ...quoted, ''];
  }
  if (s.status === 'failed') return ['## Model reading of the evidence', `Not available: ${plain(s.note ?? 'the analysis did not complete', 200)}. The observations above stand on their own.`, ''];
  return [];
}

function limitLines(state: State): string[] {
  const lines = [
    '## How this was made',
    '- Read-only. Only public pages were read, one page per site (the address given), within time and size limits. robots.txt was respected. Nothing was posted, submitted or saved elsewhere.',
    '- “What the page shows” lists facts copied from the page on the date shown. “Judgment” and “Suggested approach” are rule-based conclusions from those facts.',
    '- A missing item (such as online booking) only means it was not found on the page read. Pages that need a browser to display are marked not read.',
  ];
  if (state.discovery.attribution) lines.push(`- Discovery data: ${plain(state.discovery.attribution, 200)}`);
  return lines;
}

function noteLines(state: State): string[] {
  if (state.notes.length === 0) return [];
  return ['## Changes while this ran', ...state.notes.map((n) => `- ${plain(n, 300)}`), ''];
}

function titleOf(state: State): string {
  const { category, place, urls } = state.plan;
  if (state.items.some((i) => i.kind === 'candidate') && category && place) return `Prospect research: ${category.label}s in ${plain(place, 60)}`;
  if (urls.length > 0) return `Source brief: ${String(urls.length)} public page${urls.length === 1 ? '' : 's'}`;
  return 'Public web research';
}

/** The saved brief. Every link is an address the executor read or was given; every claim traces to a dated observation. */
export function renderReport(state: State): { title: string; body: string } {
  const sources = sourceRows(state);
  const marks = marksFor(sources);
  const lines = [
    `# ${titleOf(state)}`,
    '',
    `Researched ${when(state.startedAt)} from public sources.`,
    '',
    '## Summary',
    ...summary(state),
    '',
    ...noteLines(state),
    ...candidateSections(state, marks),
    ...urlSections(state, marks),
    ...synthesisLines(state),
    ...limitLines(state),
    '',
    // Last on purpose: the reader takes the final list, so nothing quoted above can stand in for it.
    ...sources,
  ];
  return { title: titleOf(state), body: lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n' };
}
