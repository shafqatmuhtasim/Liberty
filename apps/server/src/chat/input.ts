/** The `@` and `/` parts of a chat message, read from untrusted JSON. A refusal is a TypeError, which answers 400. */
import { IMAGE_ATTACHMENT_MIMES, validateChatMentions } from '@liberty/domain';
import type { ChatMentionData, ChatRef, ChatRefKind, ImageAttachmentInput, ImageAttachmentMime } from '@liberty/domain';

export const MAX_REFS = 8;
export const MAX_SKILL_ID = 120;
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_NAME = 120;
const MAX_IMAGE_CAPTION = 400;
const ALLOWED_IMAGE_MIMES: ReadonlySet<string> = new Set(IMAGE_ATTACHMENT_MIMES);
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const KINDS: ReadonlySet<string> = new Set(['space', 'artifact', 'thread', 'connector'] satisfies ChatRefKind[]);

const refuse = (message: string): never => {
  throw new TypeError(message);
};

function refOf(raw: unknown): ChatRef {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return refuse('input.refs[] must be an object');
  const { kind, id, label } = raw as Readonly<Record<string, unknown>>;
  if (typeof kind !== 'string' || !KINDS.has(kind)) return refuse('input.refs[].kind must be space, artifact, thread or connector');
  if (typeof id !== 'string' || id.trim() === '') return refuse('input.refs[].id must be non-empty');
  if (label !== undefined && typeof label !== 'string') return refuse('input.refs[].label must be text');
  return { kind: kind as ChatRefKind, id, ...(label === undefined ? {} : { label }) };
}

export function refsOf(raw: unknown): readonly ChatRef[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > MAX_REFS) return refuse(`input.refs must be a list of at most ${String(MAX_REFS)}`);
  return raw.map(refOf);
}

export function skillIdOf(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.trim() === '' || raw.length > MAX_SKILL_ID) {
    return refuse(`input.skillId must be text of 1 to ${String(MAX_SKILL_ID)} characters`);
  }
  return raw;
}

export function inlineOf(raw: unknown, text: string, refs?: readonly ChatRef[], skillId?: string): ChatMentionData | undefined {
  const result = validateChatMentions(raw, text, refs, skillId);
  if (!result.ok) return refuse(result.error);
  return result.value;
}

export function imagesOf(raw: unknown): readonly ImageAttachmentInput[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > MAX_IMAGES) return refuse(`input.images must be a list of at most ${String(MAX_IMAGES)}`);
  const out: ImageAttachmentInput[] = [];
  let totalBytes = 0;

  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return refuse('input.images[] must be an object');
    const rec = item as Readonly<Record<string, unknown>>;
    const rawName = rec['name'];
    if (typeof rawName !== 'string') return refuse('input.images[].name must be text');
    const name = rawName.replace(/\s+/g, ' ').trim().slice(0, MAX_IMAGE_NAME);
    if (!name) return refuse('input.images[].name must be non-empty');

    const rawMime = rec['mime'];
    if (typeof rawMime !== 'string' || !ALLOWED_IMAGE_MIMES.has(rawMime)) {
      return refuse('input.images[].mime must be PNG, JPEG, GIF or WebP');
    }

    const rawData = rec['data'];
    if (typeof rawData !== 'string') return refuse('input.images[].data must be base64');
    const data = rawData.replace(/\s+/g, '');
    if (!data || data.length % 4 !== 0 || !BASE64_PATTERN.test(data)) {
      return refuse('input.images[].data must be valid base64');
    }
    const decodedBytes = Buffer.from(data, 'base64').byteLength;
    if (decodedBytes <= 0 || decodedBytes > MAX_IMAGE_BYTES) {
      return refuse(`each attached image must be under ${String(MAX_IMAGE_BYTES / (1024 * 1024))} MB`);
    }
    totalBytes += decodedBytes;
    if (totalBytes > MAX_TOTAL_IMAGE_BYTES) {
      return refuse(`total attached images must be under ${String(MAX_TOTAL_IMAGE_BYTES / (1024 * 1024))} MB`);
    }

    const size = typeof rec['size'] === 'number' && Number.isSafeInteger(rec['size']) && rec['size'] > 0 ? rec['size'] : decodedBytes;
    const rawCaption = rec['caption'];
    if (rawCaption !== undefined && typeof rawCaption !== 'string') return refuse('input.images[].caption must be text');
    const caption = typeof rawCaption === 'string' ? rawCaption.trim().slice(0, MAX_IMAGE_CAPTION) : undefined;

    out.push({
      name,
      mime: rawMime as ImageAttachmentMime,
      data,
      size,
      ...(caption ? { caption } : {}),
    });
  }

  return out;
}
