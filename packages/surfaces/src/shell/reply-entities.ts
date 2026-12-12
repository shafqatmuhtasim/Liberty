import { useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import type { Item, KindName } from "@liberty/domain";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { listArtifacts } from "./artifacts/api";
import type { ArtifactSummaryWire } from "./artifacts/model";
import type { EntityReferenceSubject } from "./entity-navigation";

export interface ReplyEntityEntry {
  readonly name: string;
  readonly target: EntityReferenceSubject;
  readonly artifactKind?: string;
}

export interface EntityIndex {
  readonly entries: readonly ReplyEntityEntry[];
  readonly byName: ReadonlyMap<string, ReplyEntityEntry>;
  readonly pattern: RegExp | null;
}

export type EntitySegment =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "entity"; readonly entity: ReplyEntityEntry };

export interface EntityIndexSources {
  readonly spaces: readonly Item<"space">[];
  readonly tracks: readonly Item<"skill_track">[];
  readonly artifacts: readonly ArtifactSummaryWire[];
}

export const EMPTY_ENTITY_INDEX: EntityIndex = {
  entries: [],
  byName: new Map(),
  pattern: null,
};

const MIN_NAME_LENGTH = 2;
const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u;
const PROTECTED_SPAN = /(?:https?:\/\/|mailto:)[^\s<>()]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const CACHE_TTL_MS = 30_000;

let artifactCache: { items: readonly ArtifactSummaryWire[]; fetchedAt: number } | null = null;
let inflightArtifacts: Promise<readonly ArtifactSummaryWire[]> | null = null;

const subscribeNoop = () => () => undefined;

function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

function useOptionalItems<K extends KindName>(kind: K): readonly Item<K>[] {
  const store = useOptionalLiberty();
  const empty = useMemo<readonly Item<K>[]>(() => [], []);
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && typeof store.list === "function" ? store.list(kind) : empty),
    () => (store && typeof store.list === "function" ? store.list(kind) : empty),
  );
}

/** Test helper to seed or clear the live artifact summary cache deterministically. */
export function setReplyArtifactsCache(items: readonly ArtifactSummaryWire[] | null): void {
  artifactCache = items ? { items, fetchedAt: Date.now() } : null;
}

async function fetchLiveArtifacts(): Promise<readonly ArtifactSummaryWire[]> {
  if (artifactCache && Date.now() - artifactCache.fetchedAt < CACHE_TTL_MS) {
    return artifactCache.items;
  }
  if (!inflightArtifacts) {
    inflightArtifacts = listArtifacts({ state: "live" })
      .then((res) => {
        const items = res.ok ? res.value.items : (artifactCache?.items ?? []);
        artifactCache = { items, fetchedAt: Date.now() };
        return items;
      })
      .catch(() => artifactCache?.items ?? [])
      .finally(() => {
        inflightArtifacts = null;
      });
  }
  return inflightArtifacts;
}

function useLiveArtifacts(): readonly ArtifactSummaryWire[] {
  const [items, setItems] = useState<readonly ArtifactSummaryWire[]>(() => artifactCache?.items ?? []);
  useEffect(() => {
    let live = true;
    void fetchLiveArtifacts().then((next) => {
      if (live) setItems(next);
    });
    return () => {
      live = false;
    };
  }, []);
  return items;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function firstChar(text: string): string {
  const code = text.codePointAt(0);
  return code === undefined ? "" : String.fromCodePoint(code);
}

function lastChar(text: string): string {
  return [...text].at(-1) ?? "";
}

function hasWordBoundary(span: string, start: number, end: number, matched: string): boolean {
  const first = firstChar(matched);
  const last = lastChar(matched);
  if (WORD_CHAR.test(first) && start > 0) {
    const before = [...span.slice(Math.max(0, start - 2), start)].at(-1) ?? "";
    if (WORD_CHAR.test(before)) return false;
  }
  if (WORD_CHAR.test(last) && end < span.length) {
    const after = firstChar(span.slice(end, end + 2));
    if (WORD_CHAR.test(after)) return false;
  }
  return true;
}

function collectCandidates(sources: EntityIndexSources): readonly ReplyEntityEntry[] {
  const out: ReplyEntityEntry[] = [];
  for (const space of sources.spaces) {
    if (space.lifecycle !== "live") continue;
    const name = space.fields.name.trim();
    if (name.length >= MIN_NAME_LENGTH) out.push({ name, target: { kind: "space", id: space.id } });
  }
  for (const track of sources.tracks) {
    if (track.lifecycle !== "live") continue;
    const name = track.fields.goal.trim();
    if (name.length >= MIN_NAME_LENGTH) out.push({ name, target: { kind: "track", id: track.id } });
  }
  for (const artifact of sources.artifacts) {
    if (artifact.lifecycle !== "live") continue;
    const name = artifact.title.trim();
    if (name.length >= MIN_NAME_LENGTH) {
      out.push({ name, target: { kind: "artifact", id: artifact.id }, artifactKind: artifact.kind });
    }
  }
  return out;
}

/**
 * Builds an unambiguous entity index from live Spaces, skill tracks, and accessible artifacts.
 * Duplicate names (case-insensitive) are omitted so ambiguous words are never auto-linked.
 */
export function buildEntityIndex(sources: EntityIndexSources): EntityIndex {
  const candidates = collectCandidates(sources);
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const key = candidate.name.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const unique = candidates
    .filter((candidate) => counts.get(candidate.name.toLowerCase()) === 1)
    .toSorted((a, b) => b.name.length - a.name.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  if (unique.length === 0) return EMPTY_ENTITY_INDEX;

  const byName = new Map<string, ReplyEntityEntry>(unique.map((entry) => [entry.name, entry]));
  const pattern = new RegExp(unique.map((entry) => escapeRegExp(entry.name)).join("|"), "g");
  return { entries: unique, byName, pattern };
}

function appendTextSegment(out: EntitySegment[], text: string): void {
  if (!text) return;
  const prev = out.at(-1);
  if (prev?.kind === "text") {
    out[out.length - 1] = { kind: "text", text: prev.text + text };
    return;
  }
  out.push({ kind: "text", text });
}

function matchSpanEntities(span: string, index: EntityIndex, out: EntitySegment[]): void {
  if (!span || !index.pattern) {
    appendTextSegment(out, span);
    return;
  }
  const pattern = new RegExp(index.pattern.source, "g");
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(span)) !== null) {
    const start = match.index;
    const matched = match[0];
    const end = start + matched.length;
    const entry = index.byName.get(matched);
    if (!entry || !hasWordBoundary(span, start, end, matched)) {
      pattern.lastIndex = start + 1;
      continue;
    }
    if (start > cursor) appendTextSegment(out, span.slice(cursor, start));
    out.push({ kind: "entity", entity: entry });
    cursor = end;
  }

  if (cursor < span.length) appendTextSegment(out, span.slice(cursor));
}

/**
 * Splits a plain-prose run into text and longest-match unambiguous entity tokens at Unicode word
 * boundaries. Bare URLs and email addresses inside the run are preserved intact and never linked.
 */
export function splitProseEntities(text: string, index: EntityIndex): readonly EntitySegment[] {
  if (!text || index.entries.length === 0 || !index.pattern) {
    return text ? [{ kind: "text", text }] : [];
  }
  const out: EntitySegment[] = [];
  const protectedRe = new RegExp(PROTECTED_SPAN.source, "g");
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = protectedRe.exec(text)) !== null) {
    if (match.index > cursor) matchSpanEntities(text.slice(cursor, match.index), index, out);
    appendTextSegment(out, match[0]);
    cursor = protectedRe.lastIndex;
  }
  if (cursor < text.length) matchSpanEntities(text.slice(cursor), index, out);
  return out;
}

/** Subscribes to live Spaces, skill tracks, and accessible artifacts to build an entity index. */
export function useReplyEntityIndex(): EntityIndex {
  const spaces = useOptionalItems("space");
  const tracks = useOptionalItems("skill_track");
  const artifacts = useLiveArtifacts();
  return useMemo(() => buildEntityIndex({ spaces, tracks, artifacts }), [spaces, tracks, artifacts]);
}
