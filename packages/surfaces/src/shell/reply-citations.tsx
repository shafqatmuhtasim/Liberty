import type { LedgerId, LedgerMessage } from "@liberty/domain";
import { Button } from "@liberty/ds";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { getArtifact } from "./artifacts/api";
import type { ArtifactWire } from "./artifacts/model";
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

const messageArtifacts = new Map<LedgerId, readonly string[]>();
const artifactListeners = new Set<() => void>();
const loadedArtifacts = new Map<string, ArtifactWire>();
const pendingArtifacts = new Map<string, Promise<ArtifactWire | null>>();

function notifyArtifactBindings(): void {
  for (const listener of artifactListeners) listener();
}

function subscribeArtifactBindings(listener: () => void): () => void {
  artifactListeners.add(listener);
  return () => {
    artifactListeners.delete(listener);
  };
}

/** Registers verified deliverable artifact IDs bound to a ledger message (called by JobReceipt). */
export function registerMessageArtifacts(messageId: LedgerId, artifactIds: readonly string[]): void {
  const clean = artifactIds.filter((id) => id.trim() !== "");
  const prev = messageArtifacts.get(messageId);
  if (clean.length === 0) {
    if (prev !== undefined) {
      messageArtifacts.delete(messageId);
      notifyArtifactBindings();
    }
    return;
  }
  if (prev && prev.length === clean.length && prev.every((id, index) => id === clean[index])) return;
  messageArtifacts.set(messageId, clean);
  notifyArtifactBindings();
}

/** Seeds an artifact in the citation cache (primarily for deterministic unit tests). */
export function primeCitationArtifact(artifact: ArtifactWire | null, clear = false): void {
  if (clear) loadedArtifacts.clear();
  if (artifact) loadedArtifacts.set(artifact.id, artifact);
  notifyArtifactBindings();
}

async function loadArtifactForCitations(id: string): Promise<ArtifactWire | null> {
  const cached = loadedArtifacts.get(id);
  if (cached) return cached;
  let inflight = pendingArtifacts.get(id);
  if (!inflight) {
    inflight = getArtifact(id)
      .then((res) => {
        if (!res.ok) return null;
        loadedArtifacts.set(id, res.value.artifact);
        return res.value.artifact;
      })
      .catch(() => null)
      .finally(() => {
        pendingArtifacts.delete(id);
      });
    pendingArtifacts.set(id, inflight);
  }
  return inflight;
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

/** Resolves verified citations for a ledger message from explicit citations or bound read artifact sources. */
export function useMessageCitations(
  message: LedgerMessage,
  explicit?: readonly VerifiedCitation[],
): CitationMap {
  const boundIds = useSyncExternalStore(
    subscribeArtifactBindings,
    () => messageArtifacts.get(message.id) ?? EMPTY_IDS,
    () => messageArtifacts.get(message.id) ?? EMPTY_IDS,
  );
  const [artifacts, setArtifacts] = useState<readonly ArtifactWire[]>(() =>
    boundIds.flatMap((id) => {
      const hit = loadedArtifacts.get(id);
      return hit ? [hit] : [];
    }),
  );

  const boundKey = boundIds.join("|");

  useEffect(() => {
    if (explicit || boundIds.length === 0) return;
    let live = true;
    void Promise.all(boundIds.map(loadArtifactForCitations)).then((loaded) => {
      if (!live) return;
      setArtifacts(loaded.filter((entry): entry is ArtifactWire => entry !== null));
    });
    return () => {
      live = false;
    };
  }, [explicit, boundKey, boundIds]);

  return useMemo(() => {
    if (explicit) return buildCitationMap(explicit);
    // Two bound outputs would each have their own [1], so a number would be a guess.
    const [only, ...others] = boundIds;
    if (!only || others.length > 0) return EMPTY_CITATIONS;
    const artifact = artifacts.find((each) => each.id === only);
    return artifact ? buildCitationMap(extractArtifactCitations(artifact)) : EMPTY_CITATIONS;
  }, [explicit, boundIds, artifacts]);
}

const EMPTY_IDS: readonly string[] = [];

/** Numbered inline citation chip opening the matching artifact source in Split View. */
export function CitationChip({ citation }: { readonly citation: VerifiedCitation }) {
  const split = useOptionalSplit();
  return (
    <Button
      variant="text"
      size="xs"
      aria-label={`Source ${String(citation.index)}: ${citation.title}`}
      title={citation.title}
      onClick={() => {
        split.openSplitTab(
          { kind: "artifact", id: citation.artifactId, sourceIndex: citation.sourceIndex },
          citation.artifactTitle ?? citation.title,
        );
      }}
      className="-mx-2 ms-0.5 h-5"
    >
      <span className="inline-grid h-5 min-w-5 place-items-center rounded-tag bg-cite-bg px-1 text-caption text-cite-fg tabular-nums">
        {citation.index}
      </span>
    </Button>
  );
}
