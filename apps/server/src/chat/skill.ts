/**
 * `/skill`: one skill the owner chose for one message. Choosing it overrides its scope, which only decides where a
 * skill joins by itself. It never overrides the switch or a pending review.
 */
import type { Skill, SkillsPort } from '@liberty/engine';

const MAX_INSTRUCTION_CHARS = 8_000;
const MAX_EXTRA_CHARS = 4_000;

export class SkillRefused extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403,
  ) {
    super(message);
  }
}

export const skillSlug = (title: string): string => (title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join('-');

const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

function find(skills: readonly Skill[], wanted: string): Skill {
  const byId = skills.find((s) => s.id === wanted);
  if (byId) return byId;
  const slug = wanted.toLowerCase();
  const named = skills.filter((s) => skillSlug(s.title) === slug);
  if (named.length > 1) throw new SkillRefused('More than one skill has that name. Choose it by id.', 400);
  if (!named[0]) throw new SkillRefused('Unknown skill', 400);
  return named[0];
}

function render(skill: Skill): string {
  const templates = skill.templates.map((t) => `${t.name} — ${t.body}`).join('\n');
  const examples = skill.examples.map((e) => `${e.input} → ${e.output}`).join('\n');
  return [
    `[${skill.kind}] ${skill.title}`,
    clip(skill.instructions, MAX_INSTRUCTION_CHARS),
    templates && `Templates:\n${clip(templates, MAX_EXTRA_CHARS)}`,
    examples && `Examples:\n${clip(examples, MAX_EXTRA_CHARS)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** The guidance for the chosen skill, or a `SkillRefused` saying why it cannot run. */
export async function invokedSkill(skillId: string, skills: Pick<SkillsPort, 'list'> | null): Promise<string> {
  const skill = find(skills ? await skills.list() : [], skillId);
  if (!skill.enabled) throw new SkillRefused(`“${skill.title}” is switched off. Turn it on in Skills to use it.`, 403);
  if (skill.needsReview) throw new SkillRefused(`“${skill.title}” is waiting for your review. Review it in Skills to use it.`, 403);
  return render(skill);
}
