import type { SkillDraftPayload, StreamRef } from "@liberty/domain";
import { textDraft, tokenKey } from "../../shell/chat-draft";
import type { ChatDraft } from "../../shell/chat-draft";

/**
 * The wire shapes of `/api/v1/skills`, as the server sends them. A skill is text that joins a chat's context:
 * nothing here names a tool, a connector, a grant or a schedule, so nothing on this screen can widen access.
 */
export const SKILL_CATALOG_IDS = [
  "weekly-review",
  "teach-me",
  "cold-outreach",
  "release-checklist",
  "redstone-helper",
  "meeting-prep",
] as const;
export type SkillCatalogId = (typeof SKILL_CATALOG_IDS)[number];

export type SkillKind = "workflow" | "correction";
export type StreamKind = StreamRef["stream"];

export interface SkillScope {
  readonly global: boolean;
  readonly streams: readonly StreamKind[];
  readonly spaceIds: readonly string[];
  readonly topics: readonly string[];
}

export interface SkillTemplate {
  readonly name: string;
  readonly body: string;
}

export interface SkillExample {
  readonly input: string;
  readonly output: string;
}

export interface SkillDraft {
  readonly kind: SkillKind;
  readonly title: string;
  readonly summary: string;
  readonly instructions: string;
  readonly templates: readonly SkillTemplate[];
  readonly examples: readonly SkillExample[];
  readonly scope: SkillScope;
}

export type SkillProgramRuntime = "node" | "python";

export type SkillProgramCapability =
  | "vfs.read"
  | "vfs.write"
  | "artifact.write"
  | "web.search"
  | "web.fetch"
  | "connector.read"
  | "proposal.create"
  | "extract";

export const SKILL_PROGRAM_CAPABILITIES: readonly { readonly id: SkillProgramCapability; readonly label: string }[] = [
  { id: "vfs.read", label: "Read workspace" },
  { id: "vfs.write", label: "Write workspace" },
  { id: "artifact.write", label: "Write Library docs" },
  { id: "web.search", label: "Web search" },
  { id: "web.fetch", label: "Read web pages" },
  { id: "connector.read", label: "Read connected apps" },
  { id: "proposal.create", label: "Propose actions" },
  { id: "extract", label: "Structured extract" },
];

export interface SkillProgram {
  readonly runtime: SkillProgramRuntime;
  readonly script: string;
  readonly sha256: string;
  readonly approvedSha256: string | null;
  readonly approved: boolean;
  readonly capabilities: readonly SkillProgramCapability[];
}

export interface CompiledSkillRunResult {
  readonly ok: boolean;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly llmCalls: number;
  readonly artifactsTouched: readonly string[];
  readonly proposalsEmitted: readonly string[];
  readonly savedFiles: readonly string[];
  readonly error?: string;
}

export interface Skill extends SkillDraft {
  readonly id: string;
  readonly catalogId?: SkillCatalogId | null;
  readonly enabled: boolean;
  readonly origin: "owner" | "imported" | "suggestion";
  readonly revision: number;
  readonly needsReview: boolean;
  readonly program?: SkillProgram | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SkillBundle {
  readonly format: "liberty.skill";
  readonly version: 1;
  readonly skill: SkillDraft;
}

export interface SkillMatch {
  readonly id: string;
  readonly title: string;
  readonly kind: SkillKind;
  readonly why: string;
}

export interface SkillSelection {
  readonly applied: readonly SkillMatch[];
  readonly skipped: readonly SkillMatch[];
}

export interface SuggestionEvidence {
  readonly ledgerId: string;
  readonly at: string;
  readonly excerpt: string;
}

export interface Suggestion {
  readonly id: string;
  readonly proposes: "skill" | "responsibility";
  readonly title: string;
  readonly reason: "repeated" | "changed";
  readonly cadence: "daily" | "weekly" | null;
  readonly count: number;
  readonly days: number;
  readonly firstAt: string;
  readonly lastAt: string;
  readonly confidence: "low" | "medium" | "high";
  readonly uncertainty: string;
  readonly evidence: readonly SuggestionEvidence[];
  readonly memberIds: readonly string[];
}

export interface SuggestionReport {
  readonly state: "ready" | "paused" | "off";
  readonly pausedUntil: string | null;
  readonly suggestions: readonly Suggestion[];
}

/** The limits the engine enforces, repeated here only to say what is wrong before a round trip. */
export const LIMITS = {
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
} as const;

const STREAM_LABEL: Readonly<Record<StreamKind, string>> = {
  companion: "companion chat",
  space: "space chats",
  thread: "threads",
};

/** What a new skill starts with: scoped to the chat the owner is looking at, never everywhere by default. */
export function emptyDraft(stream: StreamRef, kind: SkillKind = "workflow"): SkillDraft {
  const scope: SkillScope =
    stream.stream === "space"
      ? { global: false, streams: [], spaceIds: [stream.spaceId], topics: [] }
      : { global: false, streams: [stream.stream], spaceIds: [], topics: [] };
  return { kind, title: "", summary: "", instructions: "", templates: [], examples: [], scope };
}

/** The owner's writing, without the bookkeeping: what an edit sends back. */
export const draftOf = (skill: SkillDraft): SkillDraft => ({
  kind: skill.kind,
  title: skill.title,
  summary: skill.summary,
  instructions: skill.instructions,
  templates: skill.templates,
  examples: skill.examples,
  scope: skill.scope,
});

/** A suggestion's title and sources become the start of a skill; the owner writes the instructions. */
export function draftFromSuggestion(suggestion: Suggestion, stream: StreamRef): SkillDraft {
  return { ...emptyDraft(stream), title: suggestion.title.slice(0, LIMITS.title), summary: `Seen ${String(suggestion.count)} times over ${String(suggestion.days)} days.` };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Converts a Liber-authored skill draft payload into a prefilled SkillDraft for explicit owner review. */
export function draftFromPayload(payload: SkillDraftPayload, stream: StreamRef): SkillDraft {
  const rawTopics = (payload.topics ?? []).map((t) => t.trim().toLowerCase().slice(0, LIMITS.topic)).filter((t) => t !== "");
  const topics = [...new Set(rawTopics)].slice(0, LIMITS.topics);
  const spaceId = typeof payload.spaceId === "string" && UUID.test(payload.spaceId) ? payload.spaceId.toLowerCase() : null;
  const spaceIds = spaceId ? [spaceId] : [];
  const scope: SkillScope =
    spaceIds.length > 0 || topics.length > 0
      ? { global: false, streams: [], spaceIds, topics }
      : emptyDraft(stream).scope;
  return {
    kind: "workflow",
    title: payload.title.trim().slice(0, LIMITS.title),
    summary: payload.summary.trim().slice(0, LIMITS.summary),
    instructions: payload.instructions.trim().slice(0, LIMITS.instructions),
    templates: [],
    examples: [],
    scope,
  };
}

/** Starter draft queued when clicking "Create with Liber". */
export function createWithLiberDraft(): ChatDraft {
  return textDraft("Create a skill that ");
}

/** Inline skill token draft queued when clicking "Use in a chat". */
export function skillInChatDraft(skill: Pick<Skill, "id" | "title">): ChatDraft {
  return [
    { type: "text", text: "Use " },
    { type: "token", key: tokenKey("skill"), token: { kind: "skill", id: skill.id, label: skill.title } },
    { type: "text", text: " to " },
  ];
}

export const parseTopics = (text: string): string[] =>
  [...new Set(text.split(/[,\n]/).map((t) => t.trim().toLowerCase()).filter((t) => t !== ""))];

export const formatTopics = (topics: readonly string[]): string => topics.join(", ");

const hasScope = (scope: SkillScope): boolean => scope.global || scope.streams.length > 0 || scope.spaceIds.length > 0 || scope.topics.length > 0;

const tooLong = (what: string, value: string, max: number): string[] => (value.length > max ? [`${what} is over ${String(max)} characters`] : []);

function templateProblems(templates: readonly SkillTemplate[]): string[] {
  const list = templates.flatMap((t) => [...tooLong("A template name", t.name, LIMITS.templateName), ...tooLong(`Template ${t.name || "(unnamed)"}`, t.body, LIMITS.templateBody)]);
  return templates.length > LIMITS.templates ? [`At most ${String(LIMITS.templates)} templates`, ...list] : list;
}

function scopeProblems(scope: SkillScope): string[] {
  const topics = scope.topics.some((t) => t.length > LIMITS.topic) ? [`A topic is over ${String(LIMITS.topic)} characters`] : [];
  if (scope.topics.length > LIMITS.topics) topics.push(`At most ${String(LIMITS.topics)} topics`);
  return hasScope(scope) ? topics : ["Choose where this applies: everywhere, a kind of chat, this space, or a topic", ...topics];
}

/** Everything wrong with a draft that can be seen without the server. An empty list means it can be sent. */
export function problemsOf(draft: SkillDraft): string[] {
  const required = (what: string, value: string) => (value.trim() === "" ? [`${what} is required`] : []);
  return [
    ...required("A title", draft.title),
    ...required("Instructions", draft.instructions),
    ...tooLong("The title", draft.title, LIMITS.title),
    ...tooLong("The summary", draft.summary, LIMITS.summary),
    ...tooLong("The instructions", draft.instructions, LIMITS.instructions),
    ...templateProblems(draft.templates),
    ...(draft.examples.length > LIMITS.examples ? [`At most ${String(LIMITS.examples)} examples`] : []),
    ...scopeProblems(draft.scope),
  ];
}

/** One plain line on where a skill applies, for a list row. */
export function scopeSummary(scope: SkillScope): string {
  if (scope.global) return "Everywhere";
  const parts = [
    ...scope.streams.map((s) => STREAM_LABEL[s]),
    ...(scope.spaceIds.length > 0 ? [scope.spaceIds.length === 1 ? "1 space" : `${String(scope.spaceIds.length)} spaces`] : []),
    ...(scope.topics.length > 0 ? [`when talking about ${scope.topics.join(", ")}`] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : "Nowhere yet";
}

const ORIGIN_LABEL: Readonly<Record<Skill["origin"], string>> = { owner: "Written by you", imported: "Imported", suggestion: "From a suggestion" };

/** The state of a skill in one phrase, so a row never needs a colour to say it. */
export function skillState(skill: Skill): string {
  if (skill.needsReview) return "Needs review: a source message was forgotten";
  return `${skill.enabled ? "On" : "Off"} · ${ORIGIN_LABEL[skill.origin]}`;
}

export const bundleFileName = (skill: Skill): string => `${skill.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "skill"}.skill.json`;

/** A bundle the owner pasted: JSON in, or a plain reason out. */
export function parseBundleText(text: string): { readonly ok: true; readonly bundle: unknown } | { readonly ok: false; readonly why: string } {
  if (text.trim() === "") return { ok: false, why: "Paste a skill bundle first" };
  try {
    return { ok: true, bundle: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, why: "That is not valid JSON" };
  }
}

export interface ApiFailure {
  readonly status: number;
  readonly message: string;
  /** The skill as it is now, when another device edited it first. */
  readonly current: Skill | null;
}

const FALLBACK: Readonly<Record<number, string>> = {
  401: "This device is not signed in to the server",
  403: "Automatic memory is off, so nothing is inferred from what you say",
  404: "That skill or suggestion no longer exists",
  409: "Someone edited this skill first",
};

/** The sentence to show for a failed call: the server's own issues when it gave them. */
export function failureMessage(status: number, body: unknown): string {
  const b = (typeof body === "object" && body !== null ? body : {}) as { readonly issues?: unknown; readonly error?: unknown; readonly refused?: unknown };
  if (Array.isArray(b.issues) && b.issues.length > 0) return b.issues.map(String).join(". ");
  if (b.refused === true && typeof b.error === "string") return b.error;
  if (typeof b.error === "string" && status === 400) return b.error;
  return FALLBACK[status] ?? `The server refused this (${String(status)})`;
}
