/**
 * A skill Liber writes in chat. It only ever becomes a card: nothing here touches the skills table, which the owner
 * writes to by reading the card and saving it. The same `parseDraft` that guards that door checks the writing here,
 * so a card never opens on fields the save would refuse.
 */
import type { NonEmpty, Rejection, ReplyPart, SkillDraftIntent, SpaceId, StreamRef } from '@liberty/domain';
import { isSkillRequest } from '@liberty/domain';
import type { Sql } from '../db/pool';
import type { TurnTicket } from '../ports';
import type { SkillScope } from './types';
import { parseDraft } from './validate';

const FIELDS: readonly string[] = ['do', 'title', 'summary', 'instructions', 'topics', 'spaceId'];
/** The request may be the message being answered, or one just before it that Liber asked about or is revising. */
const RECENT_MESSAGES = 3;

/** Every caller has at least one thing to say. */
const invalid =(issues: readonly string[]): Rejection => ({ why: 'invalid', issues: issues as NonEmpty<string> });

async function ownerAsked(sql: Sql, ticket: TurnTicket): Promise<boolean> {
  if (ticket.cause !== 'user') return false;
  const rows = await sql.rows<{ content: string }>(
    `SELECT content FROM ledger_active WHERE session_id = $1 AND principal = 'user' AND label = 'user' ORDER BY at DESC, id DESC LIMIT ${String(RECENT_MESSAGES)}`,
    [ticket.session],
  );
  return rows.some((r) => isSkillRequest(r.content));
}

/** Where the card starts when Liber names no topic or Space: the kind of chat it was asked in. The owner can change it. */
function scopeOf(intent: SkillDraftIntent, stream: StreamRef): SkillScope {
  const spaceIds = intent.spaceId ? [intent.spaceId] : [];
  const topics = intent.topics ?? [];
  if (spaceIds.length > 0 || topics.length > 0) return { global: false, streams: [], spaceIds, topics };
  if (stream.stream === 'space') return { global: false, streams: [], spaceIds: [stream.spaceId], topics: [] };
  return { global: false, streams: [stream.stream], spaceIds: [], topics: [] };
}

export async function skillDraftPart(sql: Sql, ticket: TurnTicket, stream: StreamRef, intent: SkillDraftIntent): Promise<ReplyPart | Rejection> {
  if (!(await ownerAsked(sql, ticket))) return invalid(['the owner did not ask for a skill']);
  const unknown = Object.keys(intent).filter((key) => !FIELDS.includes(key));
  if (unknown.length > 0) return invalid(unknown.map((key) => `${key} is not a skill draft field; a skill cannot grant tools, permissions or schedules`));
  const parsed = parseDraft({
    kind: 'workflow',
    title: intent.title,
    summary: intent.summary,
    instructions: intent.instructions,
    templates: [],
    examples: [],
    scope: scopeOf(intent, stream),
  });
  if (!parsed.ok) return invalid(parsed.issues);
  const { title, summary, instructions, scope } = parsed.value;
  const spaceId = intent.spaceId ? scope.spaceIds[0] : undefined;
  if (spaceId && (await sql.rows("SELECT 1 FROM items WHERE id = $1 AND kind = 'space' AND lifecycle = 'live'", [spaceId])).length === 0) {
    return invalid(['spaceId must be the id of a live Space from the Brief, or left out']);
  }
  return {
    part: 'skill_draft',
    draft: {
      title,
      summary,
      instructions,
      ...(intent.topics?.length ? { topics: scope.topics } : {}),
      ...(spaceId ? { spaceId: spaceId as SpaceId } : {}),
    },
  };
}
