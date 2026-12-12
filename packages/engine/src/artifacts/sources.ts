import type { Label, ProvenanceSource, SourceStatus } from '@liberty/domain';
import { safeUrl } from '@liberty/domain';
import type { SourceTrust } from './types';

const MAX_SOURCES = 50;
const STATUSES: readonly SourceStatus[] = ['read', 'failed', 'unread'];

const clip = (text: string, max: number): string => text.replace(/\s+/g, ' ').trim().slice(0, max);

function normalizeOne(raw: unknown): ProvenanceSource | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const url = typeof r['url'] === 'string' ? safeUrl(r['url']) : null;
  const status = STATUSES.find((s) => s === r['status']);
  if (!url || !status) return null;
  const at = typeof r['observedAt'] === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r['observedAt']) ? r['observedAt'].slice(0, 40) : null;
  return { url: url.slice(0, 2000), title: clip(typeof r['title'] === 'string' ? r['title'] : '', 300), observedAt: at, status };
}

/** Keeps only well-formed web links with a known read state, so a malformed list can never claim evidence. */
export function normalizeSources(raw: unknown): ProvenanceSource[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ProvenanceSource[] = [];
  for (const entry of raw) {
    const source = normalizeOne(entry);
    if (!source || seen.has(source.url)) continue;
    seen.add(source.url);
    out.push(source);
    if (out.length >= MAX_SOURCES) break;
  }
  return out;
}

const SOURCE_LINE = /^- \[([^\]]*)\]\(([^)\s]+)\) \((read|could not be read|not read)(?:, (\d{4}-\d{2}-\d{2}))?\)$/;
const STATE: Readonly<Record<string, SourceStatus>> = { read: 'read', 'could not be read': 'failed', 'not read': 'unread' };

/** Reads back the "## Sources" list a brief writes, so a research output keeps its read states as data. */
export function sourcesFromMarkdown(markdown: string): ProvenanceSource[] {
  const lines = markdown.split('\n');
  // A brief writes its list last, so a heading quoted earlier in the text is never taken for it.
  const at = lines.findLastIndex((line) => /^## Sources\s*$/.test(line));
  if (at < 0) return [];
  const raw: unknown[] = [];
  for (const line of lines.slice(at + 1)) {
    if (/^#{1,6} /.test(line)) break;
    const m = SOURCE_LINE.exec(line.trim());
    if (m) raw.push({ title: m[1], url: m[2], status: STATE[m[3]!], observedAt: m[4] ?? null });
  }
  return normalizeSources(raw);
}

export const trustOf = (sources: readonly ProvenanceSource[]): SourceTrust => {
  const read = sources.filter((s) => s.status === 'read').length;
  return { read, unread: sources.length - read };
};

const RANK: Readonly<Record<Label, number>> = { user: 0, os: 1, assistant: 2, external: 3 };

/** The less trusted label wins, so `external` once present never washes out. */
export const joinLabel = (a: Label, b: Label): Label => (RANK[a] >= RANK[b] ? a : b);
