/**
 * The model's side of a skill draft: how it is told about it, and the receipt it gets back. It reuses the `draft`
 * tool, so there is no new tool and nothing new a model may do; the engine decides whether a card may open.
 */
import type { Rejection, ReplyPart } from '@liberty/domain';
import type { ModelText } from '@liberty/engine/ports';

/** Appended to the `draft` tool description. Static text: nothing dynamic reaches the system prompt. */
export const SKILL_DRAFT_HINT =
  ' It also writes a skill for the owner to review (standing instructions you follow in chat; not a skill_track and not a memory): ' +
  'when the owner asks you to create a skill, call draft with intent {do:"skill.draft", title (at most 80 characters), summary (one line, at most 240), ' +
  'instructions (plain text written as directions to you, at most 4000), topics? (lowercase words that should bring it into a chat), ' +
  'spaceId? (a live Space id from the Brief, only when it belongs to that Space)}. Write all of it from what they told you; ' +
  'ask one short question only when you cannot tell what the skill should do. Nothing is saved until they review the card and save it, so never say it is saved.';

export const isSkillDraft = (intent: unknown): boolean => typeof intent === 'object' && intent !== null && (intent as { do?: unknown }).do === 'skill.draft';

function refusal(rejection: Rejection): string {
  switch (rejection.why) {
    case 'invalid':
      return rejection.issues.join('; ');
    case 'needs_ui_confirmation':
      return 'this chat holds outside material, so no card can open. Tell the owner to write it on the Skills page with New skill';
    default:
      return rejection.why;
  }
}

/** Puts the card in the reply, or says why there is none. A refusal starts with `draft refused`, like any draft. */
export function settleSkillDraft(result: ReplyPart | Rejection, emit: (part: ReplyPart) => void): ModelText {
  if ('why' in result) return `draft refused: ${refusal(result)}` as ModelText;
  emit(result);
  return 'drafted: a skill draft card is in front of the user; nothing is saved until they review it and save it' as ModelText;
}
