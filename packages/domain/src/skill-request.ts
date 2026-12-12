/**
 * The owner asking Liber, in their own words, to write a skill. One definition for the three places that must agree:
 * the engine only opens a skill draft card after one, a background job never takes one, and the offline companion
 * answers one.
 */
import type { SkillDraftPayload } from './blocks';

/** What Liber hands the `draft` tool to open a skill draft card. It is never a confirm card and saves nothing. */
export type SkillDraftIntent = { readonly do: 'skill.draft' } & SkillDraftPayload;

const opening = /^(?:(?:hey|hi|ok|okay)[,!]?\s+)?(?:liber[,:!]?\s+)?(?:(?:please|can you|could you|would you|will you|i want you to|i need you to|i['’]d like you to|help me|let['’]s)\s+){0,2}/i;
/** "skill track", "skill tree" and "skill graph" are Learn, not a skill Liber follows. */
const noun = String.raw`skill\b(?![\s-]*(?:track|tree|graph)\b)`;
const requests: readonly RegExp[] = [
  new RegExp(String.raw`^(?:create|make|draft|write|build|add|set ?up)\s+(?:me\s+)?(?:(?:a|an|another|one)\s+)?(?:(?:new|reusable|custom|liber)\s+){0,2}${noun}`, 'i'),
  new RegExp(String.raw`^(?:turn|save|make|keep)\s+(?:this|that|it)\s+(?:into|as)\s+(?:a\s+)?(?:(?:new|reusable)\s+)?${noun}`, 'i'),
  new RegExp(String.raw`^i(?: want| need| would like|['’]d like)\s+(?:a|another)\s+(?:new\s+)?${noun}\s+(?:that|which|for|to)\b`, 'i'),
  /^new skill\s*:/i,
];

export function isSkillRequest(input: string): boolean {
  const text = input.trim().replace(opening, '');
  return requests.some((pattern) => pattern.test(text));
}
