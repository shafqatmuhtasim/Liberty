import { browserDevice, useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { MAX_CHAT_MENTIONS, MAX_CHAT_REFS } from "@liberty/domain";
import type { Item, ThreadSummary } from "@liberty/domain";
import {
  ChatIcon,
  ClockIcon,
  DocIcon,
  PulseIcon,
  SearchIcon,
  ShieldIcon,
  SpaceMark,
  SuggestionList,
  WandIcon,
  replaceSegments,
  segmentsLength,
  suggestionOptionId,
  toast,
  tokenBeforeOffset,
} from "@liberty/ds";
import type { EditorSelection, InlineEditorHandle, InlineSegment, SuggestionOption } from "@liberty/ds";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { listArtifacts } from "./artifacts/api";
import type { ArtifactSummaryWire } from "./artifacts/model";
import { tokenKey } from "./chat-draft";
import type { ChatDraft, ComposerToken } from "./chat-draft";
import { threadName } from "./conversation-model";
import { ArtifactMiniBadge, artifactBadgeAppearance } from "./entity-navigation";
import { sourceLook } from "./signals";
import { spaceHue, spaceIcon } from "./space-look";
import { CONNECTOR_NAME, useSystemStatus } from "./system";

export type MentionRefKind = "space" | "artifact" | "thread" | "connector";

/** Structured reference attached via @ mention (never prepended into prompt text). */
export interface MentionRef {
  readonly kind: MentionRefKind;
  readonly id: string;
  readonly label: string;
}

/** Explicitly selected /skill attached to the current composer draft. */
export interface SelectedSkill {
  readonly id: string;
  readonly title: string;
  readonly slug?: string;
}

/** Active `/` or `@` trigger detected immediately before a collapsed caret. */
export interface TriggerMatch {
  readonly mode: "/" | "@";
  readonly query: string;
  readonly start: number;
  readonly end: number;
}

export interface SkillWire {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly description?: string;
  readonly enabled?: boolean;
  readonly state?: string;
  readonly status?: string;
  readonly trust?: string;
}

interface MenuOption {
  readonly id: string;
  readonly kind: "command" | "skill" | "ref";
  readonly name: string;
  readonly description: string;
  readonly icon: ReactNode;
  readonly commandText?: string;
  readonly skill?: SelectedSkill;
  readonly ref?: MentionRef;
}

const SLASH_COMMANDS: readonly { readonly cmd: string; readonly label: string; readonly description: string; readonly icon: ReactNode }[] = [
  { cmd: "/research ", label: "/research", description: "Deep web research and cited brief", icon: <SearchIcon /> },
  { cmd: "/artifact ", label: "/artifact", description: "Create a doc, sheet, PDF, or slides", icon: <DocIcon /> },
  { cmd: "/reminder ", label: "/reminder", description: "Schedule a one-off or recurring reminder", icon: <ClockIcon /> },
  { cmd: "/responsibility ", label: "/responsibility", description: "Set up ongoing monitoring and briefings", icon: <ShieldIcon /> },
  { cmd: "/pipeline", label: "/pipeline", description: "Review sales pipeline and follow-ups", icon: <PulseIcon /> },
];

const TRIGGER_RE = /(?:^|\s)([/@])([^\s/@]*)$/;

function matchTrailingTrigger(text: string): { readonly mode: "/" | "@"; readonly query: string; readonly offsetInText: number } | null {
  const normalized = text.replace(/\u00a0/g, " ");
  const nl = normalized.lastIndexOf("\n");
  const lineStart = nl >= 0 ? nl + 1 : 0;
  const line = normalized.slice(lineStart);
  const match = TRIGGER_RE.exec(line);
  if (!match) return null;
  const mode = match[1] as "/" | "@";
  const query = match[2] ?? "";
  return { mode, query, offsetInText: lineStart + match.index + match[0].indexOf(mode) };
}

/** Detects an active trailing `/query` or `@query` trigger at the end of a plain text draft. */
export function detectTrigger(draft: string): { readonly mode: "/" | "@"; readonly query: string; readonly start: number } | null {
  const matched = matchTrailingTrigger(draft);
  return matched ? { mode: matched.mode, query: matched.query, start: matched.offsetInText } : null;
}

/**
 * Inspects ONLY contiguous text immediately before a collapsed caret, stopping at token boundaries and
 * newlines, and requiring start-of-text or whitespace before `/` or `@`.
 */
export function detectTriggerAtCaret(segments: ChatDraft, selection: EditorSelection): TriggerMatch | null {
  if (selection.start !== selection.end) return null;
  const caret = selection.start;
  if (caret <= 0) return null;

  let cursor = 0;
  let runStart = 0;
  let runParts: string[] = [];

  for (const segment of segments) {
    if (segment.type === "token") {
      const next = cursor + 1;
      if (caret <= next) return null;
      cursor = next;
      runStart = cursor;
      runParts = [];
      continue;
    }
    const segEnd = cursor + segment.text.length;
    if (caret <= segEnd) {
      runParts.push(segment.text.slice(0, caret - cursor));
      const matched = matchTrailingTrigger(runParts.join(""));
      // A run that follows a token is not the start of the message: its trigger still needs a space before it.
      if (!matched || (runStart > 0 && matched.offsetInText === 0)) return null;
      return { mode: matched.mode, query: matched.query, start: runStart + matched.offsetInText, end: caret };
    }
    runParts.push(segment.text);
    cursor = segEnd;
  }
  return null;
}

function charAtOffset(segments: ChatDraft, offset: number): string | null {
  if (offset < 0) return null;
  let cursor = 0;
  for (const segment of segments) {
    if (segment.type === "token") {
      if (offset === cursor) return null;
      cursor += 1;
      continue;
    }
    const end = cursor + segment.text.length;
    if (offset < end) return segment.text.charAt(offset - cursor);
    cursor = end;
  }
  return null;
}

function findOtherSkillOffset(segments: ChatDraft, keepKey: string): number | null {
  let cursor = 0;
  for (const segment of segments) {
    if (segment.type === "token") {
      if (segment.token.kind === "skill" && segment.key !== keepKey) return cursor;
      cursor += 1;
    } else {
      cursor += segment.text.length;
    }
  }
  return null;
}

function skillRemovalRange(segments: ChatDraft, oldStart: number): EditorSelection {
  const total = segmentsLength(segments);
  const atStart = oldStart === 0;
  const atEnd = oldStart + 1 === total;
  const spaceBefore = !atStart && charAtOffset(segments, oldStart - 1) === " ";
  const spaceAfter = !atEnd && charAtOffset(segments, oldStart + 1) === " ";
  if (atStart && spaceAfter) return { start: 0, end: 2 };
  if (atEnd && spaceBefore) return { start: oldStart - 1, end: oldStart + 1 };
  if (spaceBefore && spaceAfter) return { start: oldStart, end: oldStart + 2 };
  return { start: oldStart, end: oldStart + 1 };
}

/**
 * Replaces `[range.start, range.end]` with `[tokenSegment, " "]`. When inserting a `/skill`, cleanly
 * removes any prior `/skill` token (preserving single-skill semantics) without mangling surrounding text.
 */
export function applyMentionToken(
  segments: ChatDraft,
  range: EditorSelection,
  token: ComposerToken,
): { readonly segments: ChatDraft; readonly selection: EditorSelection } {
  const tokenSeg: InlineSegment<ComposerToken> = { type: "token", key: tokenKey(token.kind), token };
  const step1 = replaceSegments(segments, range, [tokenSeg, { type: "text", text: " " }]);
  if (token.kind !== "skill") return step1;

  const oldStart = findOtherSkillOffset(step1.segments, tokenSeg.key);
  if (oldStart === null) return step1;

  const remove = skillRemovalRange(step1.segments, oldStart);
  const cleaned = replaceSegments(step1.segments, remove, []);
  const removedLen = remove.end - remove.start;
  const caret = remove.start < step1.selection.start ? Math.max(remove.start, step1.selection.start - removedLen) : step1.selection.start;
  return { segments: cleaned.segments, selection: { start: caret, end: caret } };
}

/** Computes the trigger insertion (`/` or `@`) at `selection`, adding a leading space when adjacent text/token needs separation. */
export function buildTriggerInsertion(segments: ChatDraft, selection: EditorSelection, mode: "/" | "@"): string {
  const pos = Math.max(0, Math.min(segmentsLength(segments), selection.start));
  if (pos === 0) return mode;
  if (tokenBeforeOffset(segments, pos) !== null) return ` ${mode}`;
  const prevChar = charAtOffset(segments, pos - 1);
  return prevChar !== null && !/\s/.test(prevChar) ? ` ${mode}` : mode;
}

/** Checks domain mention limits (max 8 distinct refs, max 32 total inline mentions) before inserting a token. */
export function canInsertMention(segments: ChatDraft, token: ComposerToken): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  let totalTokens = 0;
  const distinctRefs = new Set<string>();
  for (const segment of segments) {
    if (segment.type !== "token") continue;
    totalTokens += 1;
    if (segment.token.kind === "ref") distinctRefs.add(`${segment.token.ref.kind}:${segment.token.ref.id}`);
  }
  if (token.kind === "skill") {
    const hasSkill = segments.some((segment) => segment.type === "token" && segment.token.kind === "skill");
    if (!hasSkill && totalTokens >= MAX_CHAT_MENTIONS) {
      return { ok: false, reason: `A message can include up to ${String(MAX_CHAT_MENTIONS)} inline mentions.` };
    }
    return { ok: true };
  }
  if (totalTokens >= MAX_CHAT_MENTIONS) {
    return { ok: false, reason: `A message can include up to ${String(MAX_CHAT_MENTIONS)} inline mentions.` };
  }
  const key = `${token.ref.kind}:${token.ref.id}`;
  if (!distinctRefs.has(key) && distinctRefs.size >= MAX_CHAT_REFS) {
    return { ok: false, reason: `A message can reference up to ${String(MAX_CHAT_REFS)} items.` };
  }
  return { ok: true };
}

function isUsableSkill(skill: SkillWire): boolean {
  if (skill.enabled === false) return false;
  if (skill.state === "disabled" || skill.state === "quarantined" || skill.state === "unreviewed") return false;
  if (skill.status === "disabled" || skill.status === "pending_review") return false;
  if (skill.trust === "unreviewed" || skill.trust === "blocked") return false;
  return true;
}

export interface LiveSkillsSnapshot {
  readonly status: "idle" | "loading" | "ready" | "error";
  readonly all: readonly SkillWire[];
  readonly usable: readonly SkillWire[];
}

export interface LiveArtifactsSnapshot {
  readonly status: "idle" | "loading" | "ready" | "error";
  readonly items: readonly ArtifactSummaryWire[];
  readonly complete: boolean;
}

let skillsSnap: LiveSkillsSnapshot = { status: "idle", all: [], usable: [] };
let skillsInflight: Promise<void> | null = null;
const skillsListeners = new Set<() => void>();

function notifySkills() {
  for (const listener of skillsListeners) listener();
}

export function refreshLiveSkills(): void {
  if (skillsInflight || typeof fetch !== "function") return;
  skillsSnap = { ...skillsSnap, status: "loading" };
  notifySkills();
  skillsInflight = fetch("/api/v1/skills", {
    headers: { "x-liberty-device": browserDevice(), accept: "application/json" },
    cache: "no-store",
  })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error("skills"))))
    .then((data: unknown) => {
      const raw = data && typeof data === "object" && Array.isArray((data as { skills?: unknown }).skills) ? (data as { skills: SkillWire[] }).skills : [];
      skillsSnap = { status: "ready", all: raw, usable: raw.filter(isUsableSkill) };
    })
    .catch(() => {
      skillsSnap = { ...skillsSnap, status: "error" };
    })
    .finally(() => {
      skillsInflight = null;
      notifySkills();
    });
}

const subscribeSkills = (listener: () => void) => {
  skillsListeners.add(listener);
  return () => {
    skillsListeners.delete(listener);
  };
};
const getSkillsSnapshot = () => skillsSnap;

/** Shared reactive skills list, fetched once when demanded by `/` menu or persisted skill links. */
export function useLiveSkills(active: boolean): LiveSkillsSnapshot {
  const snap = useSyncExternalStore(subscribeSkills, getSkillsSnapshot, getSkillsSnapshot);
  useEffect(() => {
    if (active && snap.status === "idle") refreshLiveSkills();
  }, [active, snap.status]);
  return snap;
}

let artifactsSnap: LiveArtifactsSnapshot = { status: "idle", items: [], complete: false };
let artifactsInflight: Promise<void> | null = null;
const artifactsListeners = new Set<() => void>();

function notifyArtifacts() {
  for (const listener of artifactsListeners) listener();
}

export function refreshLiveArtifacts(): void {
  if (artifactsInflight || typeof fetch !== "function") return;
  artifactsSnap = { ...artifactsSnap, status: "loading" };
  notifyArtifacts();
  artifactsInflight = listArtifacts({ state: "live" })
    .then((out) => {
      if (out.ok) {
        artifactsSnap = { status: "ready", items: out.value.items, complete: out.value.next === null };
      } else {
        artifactsSnap = { ...artifactsSnap, status: "error" };
      }
    })
    .catch(() => {
      artifactsSnap = { ...artifactsSnap, status: "error" };
    })
    .finally(() => {
      artifactsInflight = null;
      notifyArtifacts();
    });
}

const subscribeArtifacts = (listener: () => void) => {
  artifactsListeners.add(listener);
  return () => {
    artifactsListeners.delete(listener);
  };
};
const getArtifactsSnapshot = () => artifactsSnap;

/** Shared reactive live artifacts list, fetched once when demanded by `@` menu or persisted artifact links. */
export function useLiveArtifacts(active: boolean): LiveArtifactsSnapshot {
  const snap = useSyncExternalStore(subscribeArtifacts, getArtifactsSnapshot, getArtifactsSnapshot);
  useEffect(() => {
    if (active && snap.status === "idle") refreshLiveArtifacts();
  }, [active, snap.status]);
  return snap;
}

const subscribeNoop = () => () => undefined;
const EMPTY_SPACES: readonly Item<"space">[] = [];
const EMPTY_THREADS: readonly ThreadSummary[] = [];

function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

function useOptionalSpaces(): readonly Item<"space">[] {
  const store = useOptionalLiberty();
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store ? store.list("space") : EMPTY_SPACES),
    () => (store ? store.list("space") : EMPTY_SPACES),
  );
}

function useOptionalThreads(): readonly ThreadSummary[] {
  const store = useOptionalLiberty();
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store ? store.threads() : EMPTY_THREADS),
    () => (store ? store.threads() : EMPTY_THREADS),
  );
}

function ConnectorMenuIcon({ id }: { readonly id: string }) {
  const Glyph = sourceLook(id).icon;
  return <Glyph />;
}

function buildSlashOptions(skills: readonly SkillWire[], query: string): readonly MenuOption[] {
  const skillOpts: MenuOption[] = skills.map((s) => ({
    id: `skill:${s.id}`,
    kind: "skill",
    name: `/${s.title}`,
    description: s.summary ?? s.description ?? "Saved Liber skill",
    icon: <WandIcon />,
    skill: { id: s.id, title: s.title },
  }));
  const cmdOpts: MenuOption[] = SLASH_COMMANDS.map((c) => ({
    id: `cmd:${c.label}`,
    kind: "command",
    name: c.label,
    description: c.description,
    icon: c.icon,
    commandText: c.cmd,
  }));
  const all = [...skillOpts, ...cmdOpts];
  return query ? all.filter((o) => o.name.toLowerCase().includes(query) || o.description.toLowerCase().includes(query)) : all;
}

function buildMentionOptions(
  spaces: readonly Item<"space">[],
  artifacts: readonly ArtifactSummaryWire[],
  threads: readonly ThreadSummary[],
  connectors: readonly { readonly id: string; readonly mode: "live" | "starter" }[],
  query: string,
): readonly MenuOption[] {
  const spaceOpts: MenuOption[] = spaces.map((s) => ({
    id: `space:${s.id}`,
    kind: "ref",
    name: s.fields.name,
    description: "Space",
    icon: <SpaceMark name={s.fields.name} icon={spaceIcon(s)} hue={spaceHue(s)} size="xs" />,
    ref: { kind: "space", id: s.id, label: s.fields.name },
  }));
  const artifactOpts: MenuOption[] = artifacts.slice(0, 12).map((a) => ({
    id: `artifact:${a.id}`,
    kind: "ref",
    name: a.title,
    description: artifactBadgeAppearance(a.kind).label,
    icon: <ArtifactMiniBadge kind={a.kind} />,
    ref: { kind: "artifact", id: a.id, label: a.title },
  }));
  const connectorOpts: MenuOption[] = connectors
    .filter((c) => c.mode === "live")
    .map((c) => {
      const title = CONNECTOR_NAME[c.id] ?? c.id;
      return {
        id: `connector:${c.id}`,
        kind: "ref",
        name: title,
        description: "Connected source",
        icon: <ConnectorMenuIcon id={c.id} />,
        ref: { kind: "connector", id: c.id, label: title },
      };
    });
  const threadOpts: MenuOption[] = threads
    .filter((t) => t.kind !== "main" && !t.archived)
    .slice(0, 6)
    .map((t) => {
      const title = threadName(t);
      return {
        id: `thread:${t.key}`,
        kind: "ref",
        name: title,
        description: "Chat",
        icon: <ChatIcon />,
        ref: { kind: "thread", id: t.key, label: title },
      };
    });
  const all = [...spaceOpts, ...artifactOpts, ...connectorOpts, ...threadOpts];
  return query ? all.filter((o) => o.name.toLowerCase().includes(query) || o.description.toLowerCase().includes(query)) : all.slice(0, 10);
}

export interface UseComposerMentionsOptions {
  readonly draft: ChatDraft;
  readonly selection: EditorSelection;
  readonly editorRef: RefObject<InlineEditorHandle<ComposerToken> | null>;
  readonly onDraftChange: (next: ChatDraft, selection: EditorSelection, focus?: boolean) => void;
  readonly disabled?: boolean;
}

export interface ComposerMentionsState {
  readonly menuOpen: boolean;
  readonly mode: "/" | "@" | null;
  readonly listboxId: string | undefined;
  readonly activeOptionId: string | undefined;
  readonly artifactKinds: ReadonlyMap<string, string>;
  insertTrigger(mode: "/" | "@"): void;
  closeMenu(): void;
  onEditorKeyDown(event: KeyboardEvent<HTMLDivElement>): void;
  readonly menuElement: ReactNode;
}

interface DismissedTrigger {
  readonly draft: ChatDraft;
  readonly start: number;
  readonly end: number;
}

/**
 * Coordinates selection-aware `/` Skills & Commands and `@` Mentions inside the rich `InlineEditor`,
 * rendering DS `SuggestionList` and inserting/replacing inline tokens right at the caret.
 */
export function useComposerMentions({
  draft,
  selection,
  editorRef,
  onDraftChange,
  disabled = false,
}: UseComposerMentionsOptions): ComposerMentionsState {
  const listboxId = useId();
  const [dismissed, setDismissed] = useState<DismissedTrigger | null>(null);
  const [cursor, setCursor] = useState(0);

  const detected = useMemo(() => (disabled ? null : detectTriggerAtCaret(draft, selection)), [disabled, draft, selection]);
  const triggerSuppressed =
    detected !== null && dismissed !== null && dismissed.draft === draft && dismissed.start === detected.start && dismissed.end === detected.end;
  const mode: "/" | "@" | null = triggerSuppressed ? null : (detected?.mode ?? null);
  const query = (detected?.query ?? "").trim().toLowerCase();

  const spaces = useOptionalSpaces();
  const threads = useOptionalThreads();
  const system = useSystemStatus();
  const skillsSnap = useLiveSkills(mode === "/");
  const artifactsSnap = useLiveArtifacts(mode === "@");

  const artifactKinds = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of artifactsSnap.items) map.set(item.id, item.kind);
    return map;
  }, [artifactsSnap.items]);

  const options = useMemo<readonly MenuOption[]>(() => {
    if (mode === "/") return buildSlashOptions(skillsSnap.usable, query);
    if (mode === "@") return buildMentionOptions(spaces, artifactsSnap.items, threads, system?.connectors ?? [], query);
    return [];
  }, [mode, query, skillsSnap.usable, spaces, artifactsSnap.items, threads, system]);

  const safeIndex = options.length > 0 ? Math.min(cursor, options.length - 1) : 0;
  const menuOpen = mode !== null;

  const replaceRange = (range: EditorSelection, replacement: readonly InlineSegment<ComposerToken>[], suppressAfter = false) => {
    const editor = editorRef.current;
    if (editor) {
      editor.focus();
      editor.replace(range, replacement);
    } else {
      const next = replaceSegments(draft, range, replacement);
      onDraftChange(next.segments, next.selection, true);
    }
    if (!suppressAfter) setDismissed(null);
  };

  const pickOption = (option: MenuOption) => {
    const range: EditorSelection = detected ? { start: detected.start, end: detected.end } : selection;
    if (option.kind === "command" && option.commandText) {
      const next = replaceSegments(draft, range, [{ type: "text", text: option.commandText }]);
      const suppress = !option.commandText.endsWith(" ");
      setDismissed(suppress ? { draft: next.segments, start: range.start, end: next.selection.end } : null);
      replaceRange(range, [{ type: "text", text: option.commandText }], suppress);
      setCursor(0);
      return;
    }

    const token: ComposerToken | null =
      option.kind === "skill" && option.skill
        ? { kind: "skill", id: option.skill.id, label: option.skill.title }
        : option.kind === "ref" && option.ref
          ? { kind: "ref", ref: { kind: option.ref.kind, id: option.ref.id, label: option.ref.label } }
          : null;
    if (!token) return;

    const verdict = canInsertMention(draft, token);
    if (!verdict.ok) {
      toast(verdict.reason);
      return;
    }

    const hasPriorSkill = token.kind === "skill" && draft.some((segment) => segment.type === "token" && segment.token.kind === "skill");
    if (hasPriorSkill || !editorRef.current) {
      const applied = applyMentionToken(draft, range, token);
      onDraftChange(applied.segments, applied.selection, true);
    } else {
      const tokenSeg: InlineSegment<ComposerToken> = { type: "token", key: tokenKey(token.kind), token };
      editorRef.current.focus();
      editorRef.current.replace(range, [tokenSeg, { type: "text", text: " " }]);
    }
    setDismissed(null);
    setCursor(0);
  };

  const closeMenu = () => {
    if (detected) setDismissed({ draft, start: detected.start, end: detected.end });
  };

  const insertTrigger = (nextMode: "/" | "@") => {
    if (disabled) return;
    const editor = editorRef.current;
    const currentSel = editor?.getSelection() ?? selection;
    const text = buildTriggerInsertion(draft, currentSel, nextMode);
    setDismissed(null);
    setCursor(0);
    if (editor) {
      editor.focus();
      editor.replace(currentSel, [{ type: "text", text }]);
    } else {
      const next = replaceSegments(draft, currentSel, [{ type: "text", text }]);
      onDraftChange(next.segments, next.selection, true);
    }
  };

  const onEditorKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // While an IME is composing, Enter and the arrows belong to it.
    if (!menuOpen || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (options.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursor((prev) => (prev + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursor((prev) => (prev - 1 + options.length) % options.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      const chosen = options[safeIndex];
      if (chosen) {
        event.preventDefault();
        pickOption(chosen);
      }
    }
  };

  const activeOption = options[safeIndex];
  const activeOptionId = menuOpen && activeOption ? suggestionOptionId(listboxId, activeOption.id) : undefined;
  const suggestionOptions: readonly SuggestionOption[] = options.map((option) => ({
    id: option.id,
    label: option.name,
    description: option.description,
    icon: option.icon,
  }));

  const menuElement = menuOpen ? (
    <SuggestionList
      id={listboxId}
      label={mode === "/" ? "Skills and commands" : "Mention context"}
      heading={mode === "/" ? "Skills & commands" : "Mention"}
      options={suggestionOptions}
      {...(activeOptionId ? { activeId: activeOptionId } : {})}
      emptyText={mode === "/" ? "No matching commands or skills." : "No matching spaces, docs, chats or connected sources."}
      onPick={(id) => {
        const found = options.find((option) => option.id === id);
        if (found) pickOption(found);
      }}
      onHover={setCursor}
      onClose={closeMenu}
    />
  ) : null;

  return {
    menuOpen,
    mode,
    listboxId: menuOpen && options.length > 0 ? listboxId : undefined,
    activeOptionId,
    artifactKinds,
    insertTrigger,
    closeMenu,
    onEditorKeyDown,
    menuElement,
  };
}
