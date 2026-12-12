import type { LedgerMessage } from "@liberty/domain";
import { Button } from "@liberty/ds";
import { useEffect, useMemo, useState } from "react";
import { getArtifact } from "./artifacts/api";
import type { ArtifactWire } from "./artifacts/model";
import { useOptionalShell } from "./context";
import { useOptionalSplit } from "./split-context";

export interface VerifiedCitation {
  readonly index: number;
  readonly artifactId: string;
  readonly artifactTitle?: string;
  readonly sourceIndex: number;
  readonly title: string;
  readonly url?: string;
}

export type CitationMap = ReadonlyMap<number, VerifiedCitation>;

export type CitationSegment =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "citation"; readonly citation: VerifiedCitation };

const EMPTY_CITATIONS: CitationMap = new Map();
const CITE_PATTERN = /\[([1-9]\d*)\]/g;

/** The last copy read of each output. It only paints while the next read is on its way. */
const loadedArtifacts = new Map<string, ArtifactWire>();

/** Seeds or clears the citation cache (for deterministic unit tests). */
export function primeCitationArtifact(artifact: ArtifactWire | null, clear = false): void {
  if (clear) loadedArtifacts.clear();
  if (artifact) loadedArtifacts.set(artifact.id, artifact);
}

/** Reads an output afresh. Only "not found" and "archived" mean gone; a failed request says nothing, so the last copy stays. */
export async function refreshCitationArtifact(id: string): Promise<ArtifactWire | null> {
  const res = await getArtifact(id);
  if (!res.ok && res.status !== 404 && res.status !== 410) return loadedArtifacts.get(id) ?? null;
  if (res.ok && res.value.artifact.lifecycle === "live") {
    loadedArtifacts.set(id, res.value.artifact);
    return res.value.artifact;
  }
  loadedArtifacts.delete(id);
  return null;
}

/** Extracts 1-based verified citations strictly from `status === "read"` artifact sources. */
export function extractArtifactCitations(artifact: ArtifactWire): readonly VerifiedCitation[] {
  const out: VerifiedCitation[] = [];
  artifact.sources.forEach((source, sourceIndex) => {
    if (source.status !== "read") return;
    out.push({
      index: out.length + 1,
      artifactId: artifact.id,
      artifactTitle: artifact.title,
      sourceIndex,
      title: source.title || source.url,
      url: source.url,
    });
  });
  return out;
}

/** Indexes verified citations by 1-based number; ignores invalid or non-positive indices. */
export function buildCitationMap(citations: readonly VerifiedCitation[] | undefined): CitationMap {
  if (!citations || citations.length === 0) return EMPTY_CITATIONS;
  const map = new Map<number, VerifiedCitation>();
  for (const citation of citations) {
    if (!Number.isSafeInteger(citation.index) || citation.index < 1 || !citation.artifactId) continue;
    if (!map.has(citation.index)) map.set(citation.index, citation);
  }
  return map;
}

/**
 * Splits prose into plain text and verified `[n]` citation chips. Any bracketed number that does
 * not exist in `citations` stays plain literal text.
 */
export function splitCitations(text: string, citations: CitationMap): readonly CitationSegment[] {
  if (!text || citations.size === 0) return text ? [{ kind: "text", text }] : [];
  const out: CitationSegment[] = [];
  const pattern = new RegExp(CITE_PATTERN.source, "g");
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const num = Number(match[1]);
    const citation = citations.get(num);
    if (!citation) continue;
    if (match.index > cursor) out.push({ kind: "text", text: text.slice(cursor, match.index) });
    out.push({ kind: "citation", citation });
    cursor = pattern.lastIndex;
  }

  if (cursor < text.length) out.push({ kind: "text", text: text.slice(cursor) });
  return out;
}

/**
 * A reply numbers only the citations it is handed. No bracketed number is ever matched to a file by guesswork, and a
 * job receipt, whose words are fixed, lists its sources underneath instead.
 */
export function useMessageCitations(_message: LedgerMessage, explicit?: readonly VerifiedCitation[]): CitationMap {
  return useMemo(() => buildCitationMap(explicit), [explicit]);
}

/** The read sources of one saved output, re-read whenever a pane opens or closes, which is where outputs get removed. */
export function useArtifactCitations(artifactId: string): readonly VerifiedCitation[] {
  const { tabs } = useOptionalSplit();
  const panel = useOptionalShell()?.focus.panel ?? null;
  const [artifact, setArtifact] = useState<ArtifactWire | null>(() => loadedArtifacts.get(artifactId) ?? null);

  useEffect(() => {
    let live = true;
    void refreshCitationArtifact(artifactId).then((next) => {
      if (live) setArtifact(next);
    });
    return () => {
      live = false;
    };
  }, [artifactId, tabs, panel]);

  return useMemo(() => (artifact?.id === artifactId ? extractArtifactCitations(artifact) : []), [artifact, artifactId]);
}

/** Opens the cited output in Split View at this source's real place in its saved list, not at its citation number. */
export function useOpenCitation(): (citation: VerifiedCitation) => void {
  const split = useOptionalSplit();
  return (citation) => {
    split.openSplitTab(
      { kind: "artifact", id: citation.artifactId, sourceIndex: citation.sourceIndex },
      citation.artifactTitle ?? citation.title,
    );
  };
}

/** The number in its small tag, as it sits in a chip or at the head of a source row. */
export function CitationNumber({ index }: { readonly index: number }) {
  return <span className="inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-tag bg-cite-bg px-1 text-caption text-cite-fg tabular-nums">{index}</span>;
}

/** Numbered inline citation chip opening the matching artifact source in Split View. */
export function CitationChip({ citation }: { readonly citation: VerifiedCitation }) {
  const open = useOpenCitation();
  return (
    <Button
      variant="text"
      size="xs"
      aria-label={`Source ${String(citation.index)}: ${citation.title}`}
      title={citation.title}
      onClick={() => {
        open(citation);
      }}
      className="-mx-2 ms-0.5 h-5"
    >
      <CitationNumber index={citation.index} />
    </Button>
  );
}
