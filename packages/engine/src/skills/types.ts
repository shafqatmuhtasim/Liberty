/**
 * Owner skills and their suggestions, as types only. A skill is text that joins a chat's context. It has no
 * field that names a tool, connector, grant or schedule, so there is nothing for an import or a model to widen.
 */
import type { Instant, StreamRef } from '@liberty/domain';

export const SKILL_CATALOG_IDS = [
  'weekly-review',
  'teach-me',
  'cold-outreach',
  'release-checklist',
  'redstone-helper',
  'meeting-prep',
] as const;
export type SkillCatalogId = (typeof SKILL_CATALOG_IDS)[number];

export type SkillKind = 'workflow' | 'correction';
export type SkillOrigin = 'owner' | 'imported' | 'suggestion';
export type SkillStreamKind = StreamRef['stream'];

/**
 * Where a skill may join a chat. `global` is the owner's explicit "everywhere". Otherwise every non-empty
 * list must match, and at least one list is non-empty, so a skill never applies by omission.
 */
export interface SkillScope {
  readonly global: boolean;
  readonly streams: readonly SkillStreamKind[];
  readonly spaceIds: readonly string[];
  /** Lowercase words or phrases that must appear in the recent messages of the chat. */
  readonly topics: readonly string[];
}

export interface SkillTemplate {
  readonly name: string;
  /** Plain text with `{{field}}` slots the owner fills in when applying it. */
  readonly body: string;
}

export interface SkillExample {
  readonly input: string;
  readonly output: string;
}

/** What the owner writes. Everything else on a Skill is bookkeeping. */
export interface SkillDraft {
  readonly kind: SkillKind;
  readonly title: string;
  readonly summary: string;
  readonly instructions: string;
  readonly templates: readonly SkillTemplate[];
  readonly examples: readonly SkillExample[];
  readonly scope: SkillScope;
}

export const SKILL_PROGRAM_RUNTIMES = ['node', 'python'] as const;
export type SkillProgramRuntime = (typeof SKILL_PROGRAM_RUNTIMES)[number];

export const SKILL_PROGRAM_CAPABILITIES = [
  'vfs.read',
  'web.read',
  'connector.read',
  'artifacts.write',
  'propose.action',
  'browser.read',
] as const;
export type SkillProgramCapability = (typeof SKILL_PROGRAM_CAPABILITIES)[number];

export interface SkillProgramDraft {
  readonly runtime: SkillProgramRuntime;
  readonly script: string;
  readonly capabilities?: readonly SkillProgramCapability[];
}

export interface SkillProgram {
  readonly runtime: SkillProgramRuntime;
  readonly script: string;
  readonly sha256: string;
  readonly approvedSha256: string | null;
  readonly approved: boolean;
  readonly capabilities: readonly SkillProgramCapability[];
}

export type SkillProgramVerifyResult =
  | { readonly ok: true; readonly skill: Skill; readonly program: SkillProgram }
  | {
      readonly ok: false;
      readonly reason: 'not_found' | 'disabled' | 'needs_review' | 'no_program' | 'not_approved' | 'hash_mismatch';
      readonly message: string;
    };

export interface Skill extends SkillDraft {
  readonly id: string;
  readonly catalogId: SkillCatalogId | null;
  readonly enabled: boolean;
  readonly origin: SkillOrigin;
  /** Bumped by every edit; an edit made against an older revision is refused. */
  readonly revision: number;
  /** A source message was forgotten. The skill stays off the model's context until the owner resolves it. */
  readonly needsReview: boolean;
  readonly program?: SkillProgram | null;
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
}

/** The portable form: no id, no switch, no history, no ledger links. */
export interface SkillBundle {
  readonly format: 'liberty.skill';
  readonly version: 1;
  readonly skill: SkillDraft;
}

/** The recent conversation a skill is matched against. */
export interface SkillChatContext {
  readonly stream: StreamRef;
  /** The latest user messages of the chat, newest last. */
  readonly text: string;
}

export interface SkillMatch {
  readonly id: string;
  readonly title: string;
  readonly kind: SkillKind;
  /** One plain sentence on why the skill is or is not in this chat. */
  readonly why: string;
}

export interface SkillSelection {
  readonly applied: readonly SkillMatch[];
  readonly skipped: readonly SkillMatch[];
}

export interface SuggestionEvidence {
  readonly ledgerId: string;
  readonly at: Instant;
  readonly excerpt: string;
}

export type SuggestionCadence = 'daily' | 'weekly';

export interface Suggestion {
  /** The id of the earliest message in the evidence. */
  readonly id: string;
  readonly proposes: 'skill' | 'responsibility';
  readonly title: string;
  /** `changed` is a declined suggestion that came back because enough new requests followed the decline. */
  readonly reason: 'repeated' | 'changed';
  readonly cadence: SuggestionCadence | null;
  readonly count: number;
  readonly days: number;
  readonly firstAt: Instant;
  readonly lastAt: Instant;
  readonly confidence: 'low' | 'medium' | 'high';
  readonly uncertainty: string;
  /** The newest few requests, read from the ledger now. Forgetting a message removes it from here. */
  readonly evidence: readonly SuggestionEvidence[];
  /** Every message in the evidence, so a skill made from it can link its sources. */
  readonly memberIds: readonly string[];
}

export type SuggestionState = 'ready' | 'paused' | 'off';

export interface SuggestionReport {
  readonly state: SuggestionState;
  readonly pausedUntil: Instant | null;
  readonly suggestions: readonly Suggestion[];
}

export type SkillFailure =
  | { readonly ok: false; readonly why: 'invalid'; readonly issues: readonly string[] }
  | { readonly ok: false; readonly why: 'not_found' }
  | { readonly ok: false; readonly why: 'conflict'; readonly current: Skill }
  | { readonly ok: false; readonly why: 'auto_memory_off' };
export type SkillResult<T> = { readonly ok: true; readonly value: T } | SkillFailure;

/** What the server hands a suggestion's owner-facing answer. */
export type SuggestionAnswer = 'accept' | 'decline';

export interface SkillsPort {
  list(): Promise<readonly Skill[]>;
  get(id: string): Promise<Skill | null>;
  /** `raw` is untrusted JSON. `sources` are the messages a suggestion was built from. `catalogId` marks a ready-made install. */
  create(raw: unknown, sources?: readonly string[], catalogId?: unknown): Promise<SkillResult<Skill>>;
  update(id: string, raw: unknown, expectedRevision: number): Promise<SkillResult<Skill>>;
  setProgram(id: string, raw: unknown, expectedRevision: number): Promise<SkillResult<Skill>>;
  approveProgram(id: string, expectedSha256: string): Promise<SkillResult<Skill>>;
  clearProgram(id: string, expectedRevision: number): Promise<SkillResult<Skill>>;
  setEnabled(id: string, enabled: boolean): Promise<SkillResult<Skill>>;
  remove(id: string): Promise<boolean>;
  resolveReview(id: string, choice: 'keep' | 'delete'): Promise<SkillResult<Skill | null>>;
  exportBundle(id: string): Promise<SkillResult<SkillBundle>>;
  /** Lands switched off: the owner reads it, then enables it. */
  importBundle(raw: unknown): Promise<SkillResult<Skill>>;
  select(context: SkillChatContext): Promise<SkillSelection>;
  /** `autoMemory` is the owner's setting; with it off nothing is inferred from what they said. */
  suggestions(autoMemory: boolean): Promise<SuggestionReport>;
  answer(id: string, answer: SuggestionAnswer, autoMemory: boolean): Promise<SkillResult<Suggestion>>;
  pauseSuggestions(until: Instant | null): Promise<void>;
  resumeSuggestions(): Promise<void>;
}
