import { safeUrl } from './markdown';
import type { ProvenanceSource } from './kinds';

export type ObservationKind = 'observed' | 'judgment' | 'missing';

export interface BriefObservation {
  readonly kind: ObservationKind;
  readonly text: string;
  /** For `observed`: the page that shows it. A fact whose page was not read cannot be evidence. */
  readonly sourceUrl?: string | null;
  readonly observedAt?: string | null;
  /** For `judgment`: 1-based positions among the observed findings that it rests on. */
  readonly basis?: readonly number[];
  /** For `missing`: what could not be established, and why. */
  readonly reason?: string;
}

export interface BriefInput {
  readonly title: string;
  readonly generatedAt: string;
  readonly summary?: string;
  readonly observations: readonly BriefObservation[];
  readonly sources: readonly ProvenanceSource[];
}

export interface BriefOutput {
  readonly markdown: string;
  /** Sources that back at least one observed finding. */
  readonly evidence: readonly ProvenanceSource[];
  /** Observations demoted to missing evidence because their source was not read. */
  readonly demoted: readonly BriefObservation[];
}

const DATE = /^\d{4}-\d{2}-\d{2}/;
const line = (s: string) => s.replace(/\s+/g, ' ').trim();
const link = (title: string, url: string) => {
  const href = safeUrl(url);
  return href ? `[${line(title).replace(/[[\]]/g, '') || href}](${href})` : line(title);
};

interface Split {
  readonly observed: { obs: BriefObservation; source: ProvenanceSource }[];
  readonly judgments: BriefObservation[];
  readonly missing: BriefObservation[];
  readonly demoted: BriefObservation[];
}

function split(input: BriefInput): Split {
  const byUrl = new Map(input.sources.map((s) => [s.url, s]));
  const out: { -readonly [K in keyof Split]: Split[K] } = { observed: [], judgments: [], missing: [], demoted: [] };
  for (const obs of input.observations) {
    if (obs.kind === 'judgment') out.judgments.push(obs);
    else if (obs.kind === 'missing') out.missing.push(obs);
    else {
      const source = obs.sourceUrl ? byUrl.get(obs.sourceUrl) : undefined;
      const dated = DATE.test(obs.observedAt ?? source?.observedAt ?? '');
      if (source?.status === 'read' && dated) out.observed.push({ obs, source });
      else {
        const demoted = { ...obs, kind: 'missing' as const, reason: source ? (source.status === 'read' ? 'no observation date' : `source ${source.status}`) : 'no source' };
        out.demoted.push(demoted);
        out.missing.push(demoted);
      }
    }
  }
  return out;
}

function sourceRow(s: ProvenanceSource): string {
  const state = s.status === 'read' ? 'read' : s.status === 'failed' ? 'could not be read' : 'not read';
  return `- ${link(s.title || s.url, s.url)} (${state}${s.observedAt ? `, ${s.observedAt.slice(0, 10)}` : ''})`;
}

/**
 * A brief from labelled observations. A finding is shown as observed only when its source was read and it has a date;
 * anything else moves to "Missing evidence", so unread pages never count as evidence.
 */
export function renderBrief(input: BriefInput): BriefOutput {
  const { observed, judgments, missing, demoted } = split(input);
  const sections: string[] = [`# ${line(input.title)}`, `Prepared ${input.generatedAt.slice(0, 10)}.`];
  if (input.summary) sections.push(line(input.summary));
  sections.push(
    '## Observed',
    observed.length === 0
      ? 'Nothing was observed from a page that was read.'
      : observed.map(({ obs, source }, i) => `${String(i + 1)}. ${line(obs.text)} Source: ${link(source.title || source.url, source.url)}, observed ${(obs.observedAt ?? source.observedAt ?? '').slice(0, 10)}.`).join('\n'),
  );
  if (judgments.length > 0) {
    sections.push('## Judgments', judgments.map((j) => `- ${line(j.text)}${j.basis && j.basis.length > 0 ? ` (based on observed ${j.basis.filter((n) => n >= 1 && n <= observed.length).join(', ')})` : ''}`).join('\n'));
  }
  if (missing.length > 0) sections.push('## Missing evidence', missing.map((m) => `- ${line(m.text)}${m.reason ? ` (${line(m.reason)})` : ''}`).join('\n'));
  sections.push('## Sources', input.sources.length === 0 ? 'No sources.' : input.sources.map(sourceRow).join('\n'));
  const used = new Set(observed.map((o) => o.source.url));
  return { markdown: sections.join('\n\n') + '\n', evidence: input.sources.filter((s) => used.has(s.url)), demoted };
}

