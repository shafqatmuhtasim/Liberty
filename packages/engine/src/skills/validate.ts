/**
 * The only door into the skills table. Every field is read by name, trimmed and bounded, and any key it does
 * not know is refused, so a pasted bundle cannot smuggle in a grant, a tool, a schedule or a hidden switch.
 */
import type { SkillBundle, SkillCatalogId, SkillDraft, SkillExample, SkillKind, SkillScope, SkillTemplate, SkillStreamKind } from './types';
import { SKILL_CATALOG_IDS } from './types';

export const LIMITS = {
  raw: 64_000,
  title: 80,
  summary: 240,
  instructions: 4000,
  templates: 8,
  templateName: 40,
  templateBody: 2000,
  examples: 5,
  exampleText: 1200,
  topics: 12,
  topic: 40,
  spaces: 12,
} as const;

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly issues: readonly string[] };

type Obj = Readonly<Record<string, unknown>>;

const KINDS: readonly SkillKind[] = ['workflow', 'correction'];
const STREAMS: readonly SkillStreamKind[] = ['companion', 'space', 'thread'];
const DRAFT_KEYS = ['kind', 'title', 'summary', 'instructions', 'templates', 'examples', 'scope'];
const SCOPE_KEYS = ['global', 'streams', 'spaceIds', 'topics'];
const TEMPLATE_KEYS = ['name', 'body'];
const EXAMPLE_KEYS = ['input', 'output'];
const BUNDLE_KEYS = ['format', 'version', 'skill'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLOT = /\{\{([^{}]*)\}\}/g;
const SLOT_NAME = /^[a-z][a-z0-9_]{0,31}$/;
/** A key that sounds like power. These get a plain explanation instead of a generic "unknown field". */
const ACCESS_KEY = /grant|permission|allow|access|tool|connector|polic|secret|token|credential|approv|schedul|trigger|auto/i;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Drops control characters (a NUL cannot even be stored) and normalises line endings. */
export function cleanText(s: string): string {
  const unified = s.replace(/\r\n?/g, '\n');
  return Array.from(unified)
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code === 10 || code === 9 || (code >= 32 && code !== 127);
    })
    .join('')
    .trim();
}

/** The `{{slot}}` names a template body asks for, and the slots whose names are not usable. */
export function slotsOf(body: string): { readonly names: readonly string[]; readonly invalid: readonly string[] } {
  const names = new Set<string>();
  const invalid = new Set<string>();
  for (const match of body.matchAll(SLOT)) {
    const name = (match[1] ?? '').trim();
    (SLOT_NAME.test(name) ? names : invalid).add(name);
  }
  return { names: [...names], invalid: [...invalid] };
}

function readObject(raw: unknown, where: string, issues: string[]): Obj | null {
  if (isObj(raw)) return raw;
  issues.push(`${where} must be an object`);
  return null;
}

function rejectUnknown(o: Obj, allowed: readonly string[], where: string, issues: string[]): void {
  for (const key of Object.keys(o)) {
    if (allowed.includes(key)) continue;
    issues.push(ACCESS_KEY.test(key) ? `${where}.${key}: a skill cannot grant access, permissions or schedules` : `${where}.${key} is not a skill field`);
  }
}

function readText(o: Obj, key: string, where: string, limits: { readonly min: number; readonly max: number }, issues: string[]): string {
  const raw = o[key];
  if (raw === undefined && limits.min === 0) return '';
  if (typeof raw !== 'string') {
    issues.push(`${where}.${key} must be text`);
    return '';
  }
  const text = cleanText(raw);
  if (text.length < limits.min) issues.push(`${where}.${key} is required`);
  if (text.length > limits.max) issues.push(`${where}.${key} is over ${String(limits.max)} characters`);
  return text;
}

function readList(raw: unknown, where: string, max: number, issues: string[]): readonly unknown[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push(`${where} must be a list`);
    return [];
  }
  if (raw.length > max) issues.push(`${where} has more than ${String(max)} entries`);
  return raw.slice(0, max);
}

function readTemplates(raw: unknown, issues: string[]): readonly SkillTemplate[] {
  const out: SkillTemplate[] = [];
  readList(raw, 'templates', LIMITS.templates, issues).forEach((item, i) => {
    const where = `templates[${String(i)}]`;
    const o = readObject(item, where, issues);
    if (!o) return;
    rejectUnknown(o, TEMPLATE_KEYS, where, issues);
    const name = readText(o, 'name', where, { min: 1, max: LIMITS.templateName }, issues);
    const body = readText(o, 'body', where, { min: 1, max: LIMITS.templateBody }, issues);
    for (const slot of slotsOf(body).invalid) issues.push(`${where}.body: "{{${slot}}}" is not a usable slot name (use lowercase letters, digits and _)`);
    if (out.some((t) => t.name.toLowerCase() === name.toLowerCase())) issues.push(`${where}.name repeats another template`);
    out.push({ name, body });
  });
  return out;
}

function readExamples(raw: unknown, issues: string[]): readonly SkillExample[] {
  const out: SkillExample[] = [];
  readList(raw, 'examples', LIMITS.examples, issues).forEach((item, i) => {
    const where = `examples[${String(i)}]`;
    const o = readObject(item, where, issues);
    if (!o) return;
    rejectUnknown(o, EXAMPLE_KEYS, where, issues);
    const limits = { min: 1, max: LIMITS.exampleText };
    out.push({ input: readText(o, 'input', where, limits, issues), output: readText(o, 'output', where, limits, issues) });
  });
  return out;
}

function readStrings(raw: unknown, where: string, max: number, issues: string[]): readonly string[] {
  const out: string[] = [];
  for (const item of readList(raw, where, max, issues)) {
    if (typeof item === 'string') out.push(item);
    else issues.push(`${where} must hold text`);
  }
  return out;
}

function readTopics(raw: unknown, issues: string[]): readonly string[] {
  const topics = readStrings(raw, 'scope.topics', LIMITS.topics, issues).map((t) => cleanText(t).toLowerCase().replace(/\s+/g, ' '));
  if (topics.some((t) => t === '' || t.length > LIMITS.topic)) issues.push(`scope.topics entries must be 1 to ${String(LIMITS.topic)} characters`);
  return [...new Set(topics.filter((t) => t !== ''))].map((t) => t.slice(0, LIMITS.topic));
}

function readStreams(raw: unknown, issues: string[]): readonly SkillStreamKind[] {
  const names = readStrings(raw, 'scope.streams', STREAMS.length, issues);
  const known = names.filter((n): n is SkillStreamKind => (STREAMS as readonly string[]).includes(n));
  if (known.length !== names.length) issues.push('scope.streams must be companion, space or thread');
  return [...new Set(known)];
}

function readSpaces(raw: unknown, issues: string[]): readonly string[] {
  const ids = readStrings(raw, 'scope.spaceIds', LIMITS.spaces, issues).map((id) => id.toLowerCase());
  if (ids.some((id) => !UUID.test(id))) issues.push('scope.spaceIds must be space ids');
  return [...new Set(ids.filter((id) => UUID.test(id)))];
}

function readScope(raw: unknown, issues: string[]): SkillScope {
  const o = readObject(raw, 'scope', issues);
  const none: SkillScope = { global: false, streams: [], spaceIds: [], topics: [] };
  if (!o) return none;
  rejectUnknown(o, SCOPE_KEYS, 'scope', issues);
  if (o['global'] !== undefined && typeof o['global'] !== 'boolean') issues.push('scope.global must be true or false');
  const scope: SkillScope = {
    global: o['global'] === true,
    streams: readStreams(o['streams'], issues),
    spaceIds: readSpaces(o['spaceIds'], issues),
    topics: readTopics(o['topics'], issues),
  };
  const narrow = scope.streams.length + scope.spaceIds.length + scope.topics.length > 0;
  if (scope.global && narrow) issues.push('a skill that applies everywhere cannot also name a narrower scope');
  if (!scope.global && !narrow) issues.push('scope: say where this applies, or choose everywhere');
  return scope;
}

function readKind(o: Obj, issues: string[]): SkillKind {
  const kind = o['kind'];
  if (typeof kind === 'string' && (KINDS as readonly string[]).includes(kind)) return kind as SkillKind;
  issues.push('kind must be workflow or correction');
  return 'workflow';
}

/** Validates the owner's writing of a skill, whether typed in, edited, or read out of a pasted bundle. */
export function parseDraft(raw: unknown): Parsed<SkillDraft> {
  const issues: string[] = [];
  const o = readObject(raw, 'skill', issues);
  if (!o) return { ok: false, issues };
  if (JSON.stringify(o).length > LIMITS.raw) return { ok: false, issues: ['skill is too large'] };
  rejectUnknown(o, DRAFT_KEYS, 'skill', issues);
  const draft: SkillDraft = {
    kind: readKind(o, issues),
    title: readText(o, 'title', 'skill', { min: 1, max: LIMITS.title }, issues),
    summary: readText(o, 'summary', 'skill', { min: 0, max: LIMITS.summary }, issues),
    instructions: readText(o, 'instructions', 'skill', { min: 1, max: LIMITS.instructions }, issues),
    templates: readTemplates(o['templates'], issues),
    examples: readExamples(o['examples'], issues),
    scope: readScope(o['scope'], issues),
  };
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: draft };
}

/** Validates a pasted or uploaded export. Anything beyond the three envelope keys is refused. */
export function parseBundle(raw: unknown): Parsed<SkillDraft> {
  const issues: string[] = [];
  const o = readObject(raw, 'bundle', issues);
  if (!o) return { ok: false, issues };
  rejectUnknown(o, BUNDLE_KEYS, 'bundle', issues);
  if (o['format'] !== 'liberty.skill') issues.push('bundle.format must be liberty.skill');
  if (o['version'] !== 1) issues.push('bundle.version must be 1');
  if (issues.length > 0) return { ok: false, issues };
  return parseDraft(o['skill']);
}

const CATALOG_SET: ReadonlySet<string> = new Set(SKILL_CATALOG_IDS);

export function parseCatalogId(raw: unknown): Parsed<SkillCatalogId | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string' || !CATALOG_SET.has(raw)) {
    return { ok: false, issues: ['catalogId must be a known catalog skill'] };
  }
  return { ok: true, value: raw as SkillCatalogId };
}

export const toBundle = (skill: SkillDraft): SkillBundle => ({
  format: 'liberty.skill',
  version: 1,
  skill: {
    kind: skill.kind,
    title: skill.title,
    summary: skill.summary,
    instructions: skill.instructions,
    templates: skill.templates,
    examples: skill.examples,
    scope: skill.scope,
  },
});
