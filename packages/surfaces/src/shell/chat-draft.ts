import { serializeChatDocument } from "@liberty/domain";
import type { ChatDocumentSegment, ChatMentionData, ChatMentionTarget, ChatRef, SerializedChatDocument } from "@liberty/domain";
import { normalizeSegments } from "@liberty/ds";
import type { InlineSegment } from "@liberty/ds";

/** Inline token stored inside the rich composer draft and persisted message display. */
export type ComposerToken =
  | { readonly kind: "skill"; readonly id: string; readonly label: string }
  | { readonly kind: "ref"; readonly ref: ChatRef & { readonly label: string } };

/** Ordered text and inline token segments for rich chat drafts. */
export type ChatDraft = readonly InlineSegment<ComposerToken>[];

/** Pending prefill handed to a freshly created conversation composer. */
export interface DraftPrefill {
  readonly id: string;
  readonly streamKey: string;
  readonly value: ChatDraft;
  readonly mode: "chat" | "plan";
  readonly focus: boolean;
}

export const EMPTY_DRAFT: ChatDraft = [];

const REF_PLACEHOLDER = /^\[ref:([1-9]\d*)\]$/;

let tokenSequence = 0;

/** Creates a stable unique occurrence key for an inline token instance in a draft. */
export function tokenKey(prefix: string): string {
  tokenSequence += 1;
  const clean = prefix.trim() || "tok";
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : String(Date.now());
  return `${clean}:${String(tokenSequence)}:${random}`;
}

/** Wraps plain text as a normalized rich draft without tokens. */
export function textDraft(text: string): ChatDraft {
  return normalizeSegments<ComposerToken>(text ? [{ type: "text", text }] : []);
}

function toDocumentSegment(segment: InlineSegment<ComposerToken>): ChatDocumentSegment {
  if (segment.type === "text") return { kind: "text", text: segment.text };
  if (segment.token.kind === "skill") return { kind: "skill", id: segment.token.id, label: segment.token.label };
  return { kind: "ref", ref: segment.token.ref };
}

/** Converts an inline composer draft into canonical wire `{ text, refs, skillId, inline }`. */
export function draftToWire(draft: ChatDraft): SerializedChatDocument {
  return serializeChatDocument(draft.map(toDocumentSegment));
}

function tokenFromTarget(target: ChatMentionTarget): ComposerToken {
  if (target.kind === "skill") {
    return { kind: "skill", id: target.id, label: target.label.trim() || target.id };
  }
  return {
    kind: "ref",
    ref: {
      kind: target.ref.kind,
      id: target.ref.id,
      label: target.ref.label?.trim() || target.ref.id,
    },
  };
}

function inlineOccurrenceKey(start: number, target: ChatMentionTarget): string {
  if (target.kind === "skill") return `inline:${String(start)}:skill:${target.id}`;
  return `inline:${String(start)}:ref:${target.ref.kind}:${target.ref.id}`;
}

/** Hydrates persisted `{ text, inline }` message data into ordered text and token segments. */
export function draftFromInline(text: string, inline?: ChatMentionData): ChatDraft {
  if (!inline || inline.mentions.length === 0) return textDraft(text);
  const sorted = [...inline.mentions].sort((a, b) => a.start - b.start);
  const segments: InlineSegment<ComposerToken>[] = [];
  let cursor = 0;

  for (const mention of sorted) {
    if (!Number.isSafeInteger(mention.start) || !Number.isSafeInteger(mention.end)) continue;
    if (mention.start < cursor || mention.end <= mention.start || mention.end > text.length) continue;
    const span = text.slice(mention.start, mention.end);
    const valid = mention.target.kind === "skill" ? span === "[skill]" : REF_PLACEHOLDER.test(span);
    if (!valid) continue;
    if (mention.start > cursor) {
      segments.push({ type: "text", text: text.slice(cursor, mention.start) });
    }
    segments.push({
      type: "token",
      key: inlineOccurrenceKey(mention.start, mention.target),
      token: tokenFromTarget(mention.target),
    });
    cursor = mention.end;
  }

  if (cursor < text.length) {
    segments.push({ type: "text", text: text.slice(cursor) });
  }
  return normalizeSegments(segments);
}

/** Returns distinct `@` reference targets present in the draft, preserving first-seen order. */
export function extractSelectedRefs(draft: ChatDraft): readonly (ChatRef & { readonly label: string })[] {
  const seen = new Set<string>();
  const refs: (ChatRef & { readonly label: string })[] = [];
  for (const segment of draft) {
    if (segment.type !== "token" || segment.token.kind !== "ref") continue;
    const key = `${segment.token.ref.kind}:${segment.token.ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(segment.token.ref);
  }
  return refs;
}

/** Returns the active `/skill` token selected in the draft, or `null` when none is present. */
export function extractSelectedSkill(draft: ChatDraft): { readonly id: string; readonly label: string } | null {
  for (const segment of draft) {
    if (segment.type === "token" && segment.token.kind === "skill") {
      return { id: segment.token.id, label: segment.token.label };
    }
  }
  return null;
}
