import { ATTACHED_MARK } from './delegation';

/** What the owner can point at with `@`. */
export type ChatRefKind = 'space' | 'artifact' | 'thread' | 'connector';

export interface ChatRef {
  readonly kind: ChatRefKind;
  readonly id: string;
  /** What the composer showed. The server looks the thing up by id and never puts this in front of a model. */
  readonly label?: string;
}

export type ChatMentionTarget =
  | { readonly kind: 'ref'; readonly ref: ChatRef }
  | { readonly kind: 'skill'; readonly id: string; readonly label: string };

export interface ChatMention {
  readonly start: number;
  readonly end: number;
  readonly target: ChatMentionTarget;
}

export interface ChatMentionData {
  readonly version: 1;
  readonly mentions: readonly ChatMention[];
}

export type ChatDocumentSegment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'ref'; readonly ref: ChatRef }
  | { readonly kind: 'skill'; readonly id: string; readonly label: string };

export interface SerializedChatDocument {
  readonly text: string;
  readonly refs?: readonly ChatRef[];
  readonly skillId?: string;
  readonly inline?: ChatMentionData;
}

export type ChatMentionValidationResult =
  | { readonly ok: true; readonly value: ChatMentionData | undefined }
  | { readonly ok: false; readonly error: string };

export const MAX_CHAT_REFS = 8;
export const MAX_CHAT_MENTIONS = 32;
export const MAX_CHAT_MENTION_LABEL = 200;
export const MAX_CHAT_SKILL_ID = 120;

const REF_KINDS: ReadonlySet<string> = new Set(['space', 'artifact', 'thread', 'connector'] satisfies ChatRefKind[]);
const REF_PLACEHOLDER = /^\[ref:([1-9]\d*)\]$/;

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnlyKeys = (o: Obj, allowed: readonly string[]): boolean => Object.keys(o).every((k) => allowed.includes(k));

const normalizeWhitespace = (s: string): string => s.replace(/\r\n?/g, '\n').replaceAll('\u00A0', ' ');

function clipSafe(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? max - 1 : max;
  return text.slice(0, end);
}

function normalizeLabel(raw: string): string {
  return clipSafe(normalizeWhitespace(raw).trim(), MAX_CHAT_MENTION_LABEL);
}

/**
 * Converts ordered text and mention segments into canonical wire `{ text, refs, skillId, inline }`.
 * Replaces skill tokens with `[skill]` and ref tokens with deduplicated 1-based `[ref:N]` placeholders
 * so untrusted client labels never enter model-facing user text.
 */
export function serializeChatDocument(segments: readonly ChatDocumentSegment[]): SerializedChatDocument {
  let raw = '';
  const refs: ChatRef[] = [];
  const refOrdinalByKey = new Map<string, number>();
  let skillId: string | undefined;
  const rawMentions: ChatMention[] = [];

  for (const segment of segments) {
    if (segment.kind === 'text') {
      raw += normalizeWhitespace(segment.text);
      continue;
    }
    if (rawMentions.length >= MAX_CHAT_MENTIONS) {
      throw new TypeError(`At most ${String(MAX_CHAT_MENTIONS)} inline mentions are allowed per message`);
    }
    if (segment.kind === 'skill') {
      if (typeof segment.id !== 'string' || segment.id.trim() === '' || segment.id.length > MAX_CHAT_SKILL_ID) {
        throw new TypeError(`Skill mention id must be text of 1 to ${String(MAX_CHAT_SKILL_ID)} characters`);
      }
      if (typeof segment.label !== 'string') {
        throw new TypeError('Skill mention label must be text');
      }
      const label = normalizeLabel(segment.label);
      if (label === '') {
        throw new TypeError('Skill mention label must be non-empty');
      }
      if (skillId !== undefined && skillId !== segment.id) {
        throw new TypeError('At most one distinct skill can be invoked per message');
      }
      skillId = segment.id;
      const start = raw.length;
      raw += '[skill]';
      const end = raw.length;
      rawMentions.push({ start, end, target: { kind: 'skill', id: segment.id, label } });
      continue;
    }

    const { ref } = segment;
    if (!REF_KINDS.has(ref.kind)) {
      throw new TypeError('Ref mention kind must be space, artifact, thread or connector');
    }
    if (typeof ref.id !== 'string' || ref.id.trim() === '') {
      throw new TypeError('Ref mention id must be non-empty');
    }
    if (ref.label !== undefined && typeof ref.label !== 'string') {
      throw new TypeError('Ref mention label must be text');
    }
    const label = ref.label === undefined ? '' : normalizeLabel(ref.label);
    const key = `${ref.kind}:${ref.id}`;
    let ordinal = refOrdinalByKey.get(key);
    if (ordinal === undefined) {
      if (refs.length >= MAX_CHAT_REFS) {
        throw new TypeError(`At most ${String(MAX_CHAT_REFS)} distinct @ mentions are allowed per message`);
      }
      ordinal = refs.length + 1;
      refOrdinalByKey.set(key, ordinal);
      refs.push({ kind: ref.kind, id: ref.id, ...(label !== '' ? { label } : {}) });
    }
    const existingLabel = refs[ordinal - 1]!.label;
    const mentionLabel = label !== '' ? label : existingLabel;
    const start = raw.length;
    raw += `[ref:${String(ordinal)}]`;
    const end = raw.length;
    rawMentions.push({
      start,
      end,
      target: {
        kind: 'ref',
        ref: { kind: ref.kind, id: ref.id, ...(mentionLabel ? { label: mentionLabel } : {}) },
      },
    });
  }

  const leadingTrimmed = raw.length - raw.trimStart().length;
  const text = raw.trim();
  const attachAt = text.indexOf(ATTACHED_MARK);
  const mentions: ChatMention[] = rawMentions.map((m) => {
    const start = m.start - leadingTrimmed;
    const end = m.end - leadingTrimmed;
    if (attachAt !== -1 && end > attachAt) {
      throw new TypeError('Inline mentions cannot appear inside attached context');
    }
    return { start, end, target: m.target };
  });

  return {
    text,
    ...(refs.length > 0 ? { refs } : {}),
    ...(skillId !== undefined ? { skillId } : {}),
    ...(mentions.length > 0 ? { inline: { version: 1, mentions } } : {}),
  };
}

function validateRefTarget(rawTarget: Obj, slice: string, refs: readonly ChatRef[] | undefined): { readonly ok: true; readonly target: ChatMentionTarget } | { readonly ok: false; readonly error: string } {
  if (!hasOnlyKeys(rawTarget, ['kind', 'ref'])) return { ok: false, error: 'input.inline.mentions[].target has unexpected fields' };
  const rawRef = rawTarget['ref'];
  if (!isObj(rawRef) || !hasOnlyKeys(rawRef, ['kind', 'id', 'label'])) {
    return { ok: false, error: 'input.inline.mentions[].target.ref must be an object' };
  }
  const refKind = rawRef['kind'];
  const refId = rawRef['id'];
  const refLabel = rawRef['label'];
  if (typeof refKind !== 'string' || !REF_KINDS.has(refKind)) {
    return { ok: false, error: 'input.inline.mentions[].target.ref.kind is invalid' };
  }
  if (typeof refId !== 'string' || refId.trim() === '') {
    return { ok: false, error: 'input.inline.mentions[].target.ref.id must be non-empty' };
  }
  if (refLabel !== undefined && (typeof refLabel !== 'string' || refLabel.length > MAX_CHAT_MENTION_LABEL)) {
    return { ok: false, error: `input.inline.mentions[].target.ref.label must be text of at most ${String(MAX_CHAT_MENTION_LABEL)} characters` };
  }
  const match = REF_PLACEHOLDER.exec(slice);
  if (!match) {
    return { ok: false, error: 'input.inline.mentions[] ref span must match [ref:N] in text' };
  }
  const ordinal = Number(match[1]);
  if (!Array.isArray(refs) || refs.length > MAX_CHAT_REFS || ordinal < 1 || ordinal > refs.length) {
    return { ok: false, error: 'input.inline.mentions[] ref ordinal does not match input.refs' };
  }
  const wireRef = refs[ordinal - 1]!;
  if (wireRef.kind !== refKind || wireRef.id !== refId) {
    return { ok: false, error: 'input.inline.mentions[] ref target disagrees with input.refs' };
  }
  return {
    ok: true,
    target: {
      kind: 'ref',
      ref: { kind: refKind as ChatRefKind, id: refId, ...(refLabel === undefined ? {} : { label: refLabel }) },
    },
  };
}

/** Validates untrusted `inline` mention metadata against `text`, `refs`, and `skillId`. */
export function validateChatMentions(
  raw: unknown,
  text: string,
  refs?: readonly ChatRef[],
  skillId?: string,
): ChatMentionValidationResult {
  if (raw === undefined) return { ok: true, value: undefined };
  if (!isObj(raw)) return { ok: false, error: 'input.inline must be an object' };
  if (!hasOnlyKeys(raw, ['version', 'mentions'])) return { ok: false, error: 'input.inline has unexpected fields' };
  if (raw['version'] !== 1) return { ok: false, error: 'input.inline.version must be 1' };
  if (!Array.isArray(raw['mentions'])) return { ok: false, error: 'input.inline.mentions must be a list' };
  if (raw['mentions'].length > MAX_CHAT_MENTIONS) {
    return { ok: false, error: `input.inline.mentions must have at most ${String(MAX_CHAT_MENTIONS)} entries` };
  }
  if (raw['mentions'].length === 0) return { ok: true, value: undefined };

  const attachAt = text.indexOf(ATTACHED_MARK);
  const mainEnd = attachAt === -1 ? text.length : attachAt;
  const validated: ChatMention[] = [];
  let prevEnd = 0;
  let seenSkillId: string | null = null;

  for (const item of raw['mentions']) {
    if (!isObj(item) || !hasOnlyKeys(item, ['start', 'end', 'target'])) {
      return { ok: false, error: 'input.inline.mentions[] must be an object with start, end, and target' };
    }
    const start = item['start'];
    const end = item['end'];
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return { ok: false, error: 'input.inline.mentions[] offsets must be integers' };
    }
    if (start < 0 || end <= start || end > text.length) {
      return { ok: false, error: 'input.inline.mentions[] offsets are out of bounds' };
    }
    if (end > mainEnd) {
      return { ok: false, error: 'input.inline.mentions[] cannot appear inside attached context' };
    }
    if (start < prevEnd) {
      return { ok: false, error: 'input.inline.mentions[] must be ordered and non-overlapping' };
    }
    prevEnd = end;

    const rawTarget = item['target'];
    if (!isObj(rawTarget)) return { ok: false, error: 'input.inline.mentions[].target must be an object' };
    const slice = text.slice(start, end);

    if (rawTarget['kind'] === 'skill') {
      if (!hasOnlyKeys(rawTarget, ['kind', 'id', 'label'])) {
        return { ok: false, error: 'input.inline.mentions[].target has unexpected fields' };
      }
      const id = rawTarget['id'];
      const label = rawTarget['label'];
      if (typeof id !== 'string' || id.trim() === '' || id.length > MAX_CHAT_SKILL_ID) {
        return { ok: false, error: `input.inline.mentions[].target.id must be text of 1 to ${String(MAX_CHAT_SKILL_ID)} characters` };
      }
      if (typeof label !== 'string' || label.trim() === '' || label.length > MAX_CHAT_MENTION_LABEL) {
        return { ok: false, error: `input.inline.mentions[].target.label must be text of 1 to ${String(MAX_CHAT_MENTION_LABEL)} characters` };
      }
      if (slice !== '[skill]') {
        return { ok: false, error: 'input.inline.mentions[] skill span must match [skill] in text' };
      }
      if (typeof skillId !== 'string' || id !== skillId) {
        return { ok: false, error: 'input.inline.mentions[] skill disagrees with input.skillId' };
      }
      if (seenSkillId !== null && seenSkillId !== id) {
        return { ok: false, error: 'input.inline.mentions[] may reference at most one distinct skill' };
      }
      seenSkillId = id;
      validated.push({ start, end, target: { kind: 'skill', id, label } });
      continue;
    }

    if (rawTarget['kind'] === 'ref') {
      const refResult = validateRefTarget(rawTarget, slice, refs);
      if (!refResult.ok) return refResult;
      validated.push({ start, end, target: refResult.target });
      continue;
    }

    return { ok: false, error: 'input.inline.mentions[].target.kind must be ref or skill' };
  }

  return { ok: true, value: { version: 1, mentions: validated } };
}

function readableTargetLabel(target: ChatMentionTarget): string {
  if (target.kind === 'skill') return target.label.trim() || target.id;
  return target.ref.label?.trim() || target.ref.id;
}

/** Replaces `[skill]` and `[ref:N]` spans with readable labels for titles, copy text, search, and accessibility. */
export function displayChatText(text: string, inline?: ChatMentionData): string {
  if (!inline || inline.mentions.length === 0) return text;
  const sorted = [...inline.mentions].sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;
  for (const mention of sorted) {
    if (!Number.isSafeInteger(mention.start) || !Number.isSafeInteger(mention.end)) continue;
    if (mention.start < cursor || mention.end <= mention.start || mention.end > text.length) continue;
    const span = text.slice(mention.start, mention.end);
    const validSpan =
      mention.target.kind === 'skill' ? span === '[skill]' : REF_PLACEHOLDER.test(span);
    if (!validSpan) continue;
    out += text.slice(cursor, mention.start);
    out += readableTargetLabel(mention.target);
    cursor = mention.end;
  }
  out += text.slice(cursor);
  return out;
}
