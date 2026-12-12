/** The `@` and `/` parts of a chat message, read from untrusted JSON. A refusal is a TypeError, which answers 400. */
import type { ChatMentionData, ChatRef, ChatRefKind } from '@liberty/domain';
import { validateChatMentions } from '@liberty/domain';

export const MAX_REFS = 8;
export const MAX_SKILL_ID = 120;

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
