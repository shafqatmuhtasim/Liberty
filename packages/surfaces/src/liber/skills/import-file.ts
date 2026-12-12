import type { StreamRef } from "@liberty/domain";
import { LIMITS, emptyDraft, parseBundleText, problemsOf } from "./model";
import type { SkillBundle, SkillDraft, SkillExample, SkillKind, SkillScope, SkillTemplate, StreamKind } from "./model";

export const MAX_SKILL_FILE_BYTES = 80_000;
const ENGINE_RAW_LIMIT = 64_000;
const YAML_CONSTRUCT = /^(?:&[^\s]*|\*[^\s]*|![^\s]*|<<(?:\s*:|\s*$))/;
const NESTED_OR_BLOCK = /^[|{>]/;
const ALLOWED_EXT = new Set(["json", "md", "markdown", "txt"]);
const BUNDLE_KEYS = new Set(["format", "version", "skill"]);
const DRAFT_KEYS = new Set(["kind", "title", "summary", "instructions", "templates", "examples", "scope"]);
const SCOPE_KEYS = new Set(["global", "streams", "spaceIds", "topics"]);
const TEMPLATE_KEYS = new Set(["name", "body"]);
const EXAMPLE_KEYS = new Set(["input", "output"]);
const STREAMS: ReadonlySet<string> = new Set<StreamKind>(["companion", "space", "thread"]);
const KINDS: ReadonlySet<string> = new Set<SkillKind>(["workflow", "correction"]);

export type ParseFileResult = { readonly ok: true; readonly bundle: SkillBundle } | { readonly ok: false; readonly why: string };

type Obj = Readonly<Record<string, unknown>>;
type Failure = { readonly ok: false; readonly why: string };

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const fail = (why: string): Failure => ({ ok: false, why });

/** Tab, line feed and carriage return are text; every other C0 control byte means this is not a text file. */
function looksBinary(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) return true;
  }
  return false;
}

function extensionOf(name: string): string {
  const lower = name.trim().toLowerCase();
  if (lower.endsWith(".skill.json")) return "json";
  const dot = lower.lastIndexOf(".");
  return dot < 0 ? "" : lower.slice(dot + 1);
}

function filenameTitle(name: string): string {
  const clean = name
    .trim()
    .replace(/\.skill\.json$/i, "")
    .replace(/\.(?:json|md|markdown|txt)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean || "Imported skill";
}

function unknownKeyIn(obj: Obj, allowed: ReadonlySet<string>): string | null {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return key;
  }
  return null;
}

function readStringList(raw: unknown): readonly string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || !raw.every((item) => typeof item === "string")) return null;
  return raw;
}

function readScopeFromJson(raw: unknown): { readonly ok: true; readonly scope: SkillScope } | Failure {
  if (!isObj(raw)) return fail("Skill scope must be an object.");
  const bad = unknownKeyIn(raw, SCOPE_KEYS);
  if (bad) return fail(`Unknown scope field "${bad}".`);
  if (raw["global"] !== undefined && typeof raw["global"] !== "boolean") return fail("scope.global must be true or false.");
  const streams = readStringList(raw["streams"]);
  const spaceIds = readStringList(raw["spaceIds"]);
  const topics = readStringList(raw["topics"]);
  if (!streams || !streams.every((s) => STREAMS.has(s))) return fail("scope.streams must list companion, space, or thread.");
  if (!spaceIds || !topics) return fail("scope.spaceIds and scope.topics must hold text.");
  return {
    ok: true,
    scope: { global: raw["global"] === true, streams: streams as readonly StreamKind[], spaceIds, topics },
  };
}

function readPairList<T>(raw: unknown, keys: ReadonlySet<string>, map: (item: Obj) => T | null): readonly T[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out: T[] = [];
  for (const item of raw) {
    if (!isObj(item) || unknownKeyIn(item, keys)) return null;
    const mapped = map(item);
    if (!mapped) return null;
    out.push(mapped);
  }
  return out;
}

const mapTemplate = (o: Obj): SkillTemplate | null =>
  typeof o["name"] === "string" && typeof o["body"] === "string" ? { name: o["name"], body: o["body"] } : null;

const mapExample = (o: Obj): SkillExample | null =>
  typeof o["input"] === "string" && typeof o["output"] === "string" ? { input: o["input"], output: o["output"] } : null;

function draftFromJson(rawSkill: unknown): { readonly ok: true; readonly draft: SkillDraft } | Failure {
  if (!isObj(rawSkill)) return fail('Skill JSON bundle must include a "skill" object.');
  const badSkill = unknownKeyIn(rawSkill, DRAFT_KEYS);
  if (badSkill) return fail(`Unknown field "${badSkill}" in skill.`);
  if (typeof rawSkill["kind"] !== "string" || !KINDS.has(rawSkill["kind"])) return fail("Skill kind must be workflow or correction.");
  if (typeof rawSkill["title"] !== "string" || typeof rawSkill["instructions"] !== "string") {
    return fail("Skill title and instructions must be text.");
  }
  if (rawSkill["summary"] !== undefined && typeof rawSkill["summary"] !== "string") return fail("Skill summary must be text.");
  const scope = readScopeFromJson(rawSkill["scope"]);
  if (!scope.ok) return scope;
  const templates = readPairList(rawSkill["templates"], TEMPLATE_KEYS, mapTemplate);
  const examples = readPairList(rawSkill["examples"], EXAMPLE_KEYS, mapExample);
  if (!templates || !examples) return fail("Skill templates and examples must be well-formed lists.");
  const draft: SkillDraft = {
    kind: rawSkill["kind"] as SkillKind,
    title: rawSkill["title"],
    summary: (rawSkill["summary"] as string | undefined) ?? "",
    instructions: rawSkill["instructions"],
    templates,
    examples,
    scope: scope.scope,
  };
  return validateDraft(draft);
}

function validateDraft(draft: SkillDraft): { readonly ok: true; readonly draft: SkillDraft } | Failure {
  const problems = problemsOf(draft);
  if (problems.length > 0) return fail(problems.join(". "));
  if (JSON.stringify(draft).length > ENGINE_RAW_LIMIT) return fail("Skill content exceeds the 64,000-character limit.");
  return { ok: true, draft };
}

function validateJsonBundle(normalized: string): ParseFileResult {
  const parsed = parseBundleText(normalized);
  if (!parsed.ok) return fail(parsed.why);
  const root = parsed.bundle;
  if (!isObj(root)) return fail("Skill JSON file must contain an object.");
  const badRoot = unknownKeyIn(root, BUNDLE_KEYS);
  if (badRoot) return fail(`Unknown field "${badRoot}" in skill bundle.`);
  if (root["format"] !== "liberty.skill" || root["version"] !== 1) {
    return fail('Skill JSON files must have format "liberty.skill" and version 1.');
  }
  const checked = draftFromJson(root["skill"]);
  return checked.ok ? { ok: true, bundle: { format: "liberty.skill", version: 1, skill: checked.draft } } : checked;
}

function unquoteScalar(raw: string): { readonly ok: true; readonly value: string } | Failure {
  const trimmed = raw.trim();
  if (YAML_CONSTRUCT.test(trimmed)) return fail("YAML anchors, aliases, and tags are not allowed.");
  if (NESTED_OR_BLOCK.test(trimmed)) return fail("Nested objects and block scalars are not allowed in frontmatter.");
  if (trimmed.startsWith('"')) {
    if (trimmed.length < 2 || !trimmed.endsWith('"')) return fail("Unclosed double quote in frontmatter.");
    return { ok: true, value: trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\").trim() };
  }
  if (trimmed.startsWith("'")) {
    if (trimmed.length < 2 || !trimmed.endsWith("'")) return fail("Unclosed single quote in frontmatter.");
    return { ok: true, value: trimmed.slice(1, -1).replace(/''/g, "'").trim() };
  }
  return { ok: true, value: trimmed };
}

function parseFlowTopics(raw: string): { readonly ok: true; readonly items: readonly string[] } | Failure {
  if (!raw.endsWith("]")) return fail("Unclosed topics list in frontmatter.");
  const inner = raw.slice(1, -1).trim();
  if (!inner) return { ok: true, items: [] };
  if (inner.includes("[") || inner.includes("{")) return fail("Nested objects or lists are not allowed in frontmatter topics.");
  const items: string[] = [];
  for (const part of inner.split(",")) {
    const scalar = unquoteScalar(part);
    if (!scalar.ok) return scalar;
    const clean = scalar.value.toLowerCase();
    if (clean) items.push(clean);
  }
  return { ok: true, items };
}

function parseInlineTopics(rawVal: string): { readonly ok: true; readonly items: readonly string[] } | Failure {
  if (rawVal.startsWith("[")) return parseFlowTopics(rawVal);
  const scalar = unquoteScalar(rawVal);
  if (!scalar.ok) return scalar;
  return {
    ok: true,
    items: scalar.value.split(",").map((p) => p.trim().toLowerCase()).filter((p) => p !== ""),
  };
}

function parseTopicListItem(line: string): { readonly ok: true; readonly topic: string } | Failure {
  const match = /^\s*-\s*(.*)$/.exec(line);
  if (!match) return fail("Expected a topic list item.");
  const rawItem = (match[1] ?? "").trim();
  if (!rawItem) return fail("Empty list items are not allowed in topics.");
  if (rawItem.startsWith("[") || /^[A-Za-z0-9_-]+:\s/.test(rawItem)) {
    return fail("Nested objects are not allowed in frontmatter topics.");
  }
  const scalar = unquoteScalar(rawItem);
  if (!scalar.ok) return scalar;
  const clean = scalar.value.toLowerCase();
  return clean ? { ok: true, topic: clean } : fail("Topic items cannot be empty.");
}

type Slot = "title" | "summary" | "topics";

function slotForKey(key: string): Slot | null {
  if (key === "name" || key === "title") return "title";
  if (key === "description" || key === "summary") return "summary";
  if (key === "topics") return "topics";
  return null;
}

interface Frontmatter {
  readonly title: string | null;
  readonly summary: string | null;
  readonly topics: readonly string[];
}

interface FmState {
  title: string | null;
  summary: string | null;
  readonly topics: string[];
  readonly seenSlots: Set<Slot>;
  activeSlot: Slot | null;
}

function applyFrontmatterKey(line: string, state: FmState): Failure | null {
  if (/^\s+/.test(line)) return fail("Nested objects are not allowed in skill frontmatter.");
  const trimmed = line.trim();
  if (trimmed.startsWith("-")) return fail("Unexpected list item in frontmatter.");
  if (YAML_CONSTRUCT.test(trimmed)) return fail("YAML anchors, aliases, and merge keys are not allowed.");
  const kv = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:(.*)$/.exec(trimmed);
  if (!kv) return fail("Invalid frontmatter syntax.");
  const key = kv[1] ?? "";
  const rawVal = (kv[2] ?? "").trim();
  const slot = slotForKey(key);
  if (!slot) return fail(`Unknown frontmatter field "${key}". Only name, title, description, summary, and topics are allowed.`);
  if (state.seenSlots.has(slot)) return fail(`Duplicate frontmatter field "${key}".`);
  state.seenSlots.add(slot);
  state.activeSlot = slot;
  if (slot === "topics") {
    if (rawVal === "") return null;
    const parsed = parseInlineTopics(rawVal);
    if (!parsed.ok) return parsed;
    state.topics.push(...parsed.items);
    return null;
  }
  if (rawVal === "") {
    if (slot === "title") state.title = "";
    else state.summary = "";
    return null;
  }
  const scalar = unquoteScalar(rawVal);
  if (!scalar.ok) return scalar;
  if (slot === "title") state.title = scalar.value;
  else state.summary = scalar.value;
  return null;
}

function parseFrontmatter(lines: readonly string[]): { readonly ok: true; readonly value: Frontmatter } | Failure {
  const state: FmState = { title: null, summary: null, topics: [], seenSlots: new Set(), activeSlot: null };
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    if (state.activeSlot === "topics" && /^\s*-/.test(line)) {
      const item = parseTopicListItem(line);
      if (!item.ok) return item;
      state.topics.push(item.topic);
      continue;
    }
    const problem = applyFrontmatterKey(line, state);
    if (problem) return problem;
  }
  return { ok: true, value: { title: state.title, summary: state.summary, topics: [...new Set(state.topics)] } };
}

function extractH1(lines: readonly string[]): { readonly title: string | null; readonly bodyLines: readonly string[] } {
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? "").trim();
    if (/^(?:```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const h1 = /^#\s+(.+?)\s*$/.exec(trimmed);
    if (h1?.[1]) {
      return { title: h1[1].trim(), bodyLines: [...lines.slice(0, i), ...lines.slice(i + 1)] };
    }
  }
  return { title: null, bodyLines: lines };
}

function extractFirstParagraph(instructions: string): string {
  const collected: string[] = [];
  let inFence = false;
  for (const rawLine of instructions.split("\n")) {
    const line = rawLine.trim();
    if (/^(?:```|~~~)/.test(line)) {
      if (collected.length > 0) break;
      inFence = !inFence;
      continue;
    }
    if (inFence || line === "" || /^#{1,6}\s+/.test(line)) {
      if (collected.length > 0) break;
      continue;
    }
    collected.push(line);
  }
  const joined = collected.join(" ").replace(/\s+/g, " ").trim();
  return joined.length <= LIMITS.summary ? joined : `${joined.slice(0, LIMITS.summary - 1).trimEnd()}…`;
}

function parseMarkdownOrText(name: string, normalized: string, stream: StreamRef): ParseFileResult {
  const lines = normalized.split("\n");
  let frontmatter: Frontmatter = { title: null, summary: null, topics: [] };
  let bodyLines: readonly string[] = lines;

  if ((lines[0]?.trimEnd() ?? "") === "---") {
    const closeIdx = lines.findIndex((line, index) => index > 0 && line.trimEnd() === "---");
    if (closeIdx < 0) return fail("Frontmatter starts with --- but has no closing ---.");
    const parsedFm = parseFrontmatter(lines.slice(1, closeIdx));
    if (!parsedFm.ok) return parsedFm;
    frontmatter = parsedFm.value;
    bodyLines = lines.slice(closeIdx + 1);
  }

  let title = frontmatter.title?.trim() || "";
  if (!title) {
    const h1 = extractH1(bodyLines);
    title = h1.title ?? filenameTitle(name);
    bodyLines = h1.bodyLines;
  }

  const instructions = bodyLines.join("\n").trim();
  const summary = frontmatter.summary !== null ? frontmatter.summary.trim() : extractFirstParagraph(instructions);
  const scope: SkillScope =
    frontmatter.topics.length > 0
      ? { global: false, streams: [], spaceIds: [], topics: frontmatter.topics }
      : emptyDraft(stream).scope;

  const checked = validateDraft({ kind: "workflow", title, summary, instructions, templates: [], examples: [], scope });
  return checked.ok ? { ok: true, bundle: { format: "liberty.skill", version: 1, skill: checked.draft } } : checked;
}

/**
 * Pure parser shared by both file drop and file picker.
 * Rejects oversized, empty, binary, and malformed files; constructs a safe v1 bundle for server import.
 */
export function parseSkillFile(name: string, text: string, stream: StreamRef): ParseFileResult {
  if (new TextEncoder().encode(text).length > MAX_SKILL_FILE_BYTES) {
    return fail("Skill files must be 80,000 bytes or smaller.");
  }
  if (looksBinary(text)) {
    return fail("This looks like a binary file. Upload plain JSON, Markdown, or text.");
  }
  const withoutBom = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const normalized = withoutBom.replace(/\r\n?/g, "\n");
  if (normalized.trim() === "") return fail("This file is empty.");

  const ext = extensionOf(name);
  if (!ALLOWED_EXT.has(ext)) {
    return fail("Choose a .json, .skill.json, .md, or .txt skill file.");
  }
  return ext === "json" ? validateJsonBundle(normalized) : parseMarkdownOrText(name, normalized, stream);
}
