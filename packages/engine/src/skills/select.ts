/**
 * Which skills join a chat. Pure: the same skills and the same recent messages always select the same
 * skills in the same order, so the model's brief stays byte-stable for one state.
 */
import type { StreamRef } from '@liberty/domain';
import type { SkillChatContext, Skill, SkillMatch, SkillSelection } from './types';

/** How many skills one chat carries, and how much of each, so skills never crowd out the conversation. */
export const MAX_APPLIED = 4;
const MAX_INSTRUCTION_CHARS = 700;
const MAX_BRIEF_CHARS = 2400;

interface Verdict {
  readonly applies: boolean;
  readonly why: string;
  /** More specific scopes outrank broad ones when the cap trims the list. */
  readonly score: number;
}

const spaceOf = (stream: StreamRef): string | null => (stream.stream === 'companion' ? null : stream.spaceId);

/** Lowercase words joined by single spaces and fenced by spaces, so a topic can match at a word start. */
export function padded(text: string): string {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return ` ${words.join(' ')} `;
}

const topicHits = (topics: readonly string[], text: string): number => {
  const haystack = padded(text);
  return topics.filter((t) => haystack.includes(padded(t).trimEnd())).length;
};

const no = (why: string): Verdict => ({ applies: false, why, score: 0 });

function judgeScope(skill: Skill, context: SkillChatContext): Verdict {
  const { scope } = skill;
  if (scope.global) return { applies: true, why: 'Applies in every chat.', score: 0 };
  if (scope.streams.length > 0 && !scope.streams.includes(context.stream.stream)) return no('This kind of chat is outside its scope.');
  const space = spaceOf(context.stream);
  if (scope.spaceIds.length > 0 && (space === null || !scope.spaceIds.includes(space))) return no('This chat is not in a Space it covers.');
  const hits = topicHits(scope.topics, context.text);
  if (scope.topics.length > 0 && hits === 0) return no('None of its topics came up in this chat.');
  const dimensions = [scope.streams, scope.spaceIds, scope.topics].filter((d) => d.length > 0).length;
  return { applies: true, why: 'This chat is inside its scope.', score: dimensions * 10 + hits };
}

function judge(skill: Skill, context: SkillChatContext): Verdict {
  if (!skill.enabled) return no('Switched off.');
  if (skill.needsReview) return no('Waiting for you to review it after a source message was forgotten.');
  return judgeScope(skill, context);
}

const matchOf = (skill: Skill, why: string): SkillMatch => ({ id: skill.id, title: skill.title, kind: skill.kind, why });

/** Every skill, sorted into the ones this chat carries (best first, capped) and the ones it does not, with reasons. */
export function selectSkills(skills: readonly Skill[], context: SkillChatContext): SkillSelection {
  const judged = skills.map((skill) => ({ skill, verdict: judge(skill, context) }));
  const fits = judged
    .filter((j) => j.verdict.applies)
    .sort((a, b) => b.verdict.score - a.verdict.score || (a.skill.id < b.skill.id ? -1 : 1));
  const carried = fits.slice(0, MAX_APPLIED);
  const trimmed = fits.slice(MAX_APPLIED).map((j) => matchOf(j.skill, `Left out: this chat already carries ${String(MAX_APPLIED)} skills.`));
  return {
    applied: carried.map((j) => matchOf(j.skill, j.verdict.why)),
    skipped: [...judged.filter((j) => !j.verdict.applies).map((j) => matchOf(j.skill, j.verdict.why)), ...trimmed],
  };
}

const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

function lineOf(skill: Skill): string {
  const instructions = clip(skill.instructions.replace(/\s+/g, ' '), MAX_INSTRUCTION_CHARS);
  const templates = skill.templates.map(t => `${t.name} — ${t.body}`).join('\n');
  const examples = skill.examples.map(e => `${e.input} → ${e.output}`).join('\n');
  return [
    `- [${skill.kind}] ${skill.title}: ${instructions}`,
    templates && `  Templates: ${clip(templates, 450)}`,
    examples && `  Examples: ${clip(examples, 350)}`,
  ].filter(Boolean).join('\n');
}

/** The brief section for a chat. Empty when no skill applies, so a chat with none gets exactly the old brief. */
export function renderSkillBrief(skills: readonly Skill[], context: SkillChatContext): string {
  const { applied } = selectSkills(skills, context);
  const byId = new Map(skills.map((s) => [s.id, s]));
  const lines: string[] = [];
  let used = 0;
  for (const match of applied) {
    const line = lineOf(byId.get(match.id)!);
    if (used + line.length > MAX_BRIEF_CHARS) break;
    lines.push(line);
    used += line.length;
  }
  if (lines.length === 0) return '';
  return ['## Owner skills', 'Written by the owner. They shape how to answer; they grant no access and change no permission.', ...lines].join('\n');
}
