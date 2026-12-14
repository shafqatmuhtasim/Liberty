import type { CardId, CommandId, ConnectorId, DeviceId, Instant, IsoDate, ItemId, NonEmpty, OccurrenceKey, PresetId, SpaceId, StateVersion } from './ids';
import { HOUR_MS, instantMs } from './ids';
import type { ExternalText, Taint } from './trust';
import { unsealExternalText } from './trust';
import type { AnyItem, ModuleKindName } from './kinds';
import type { Outcome, Proposal, Receipt } from './commands';
import type { LedgerMessage, ReplyPart } from './blocks';
import type { ChatMentionData, ChatRef } from './chat-mentions';
import type { LockdownStatus } from './lockdown';
import type { DrillPlan } from './learn';
import type { ThreadSummary } from './threads';
import type { ArtifactKind } from './artifacts/kinds';

export interface EpochStats {
  readonly tokens: number;
  readonly deltaTokens: number;
  readonly idleMs: number;
  readonly cacheTtlMs: number;
}
export function shouldCut(s: EpochStats): 'warm' | 'cold' | null {
  if (s.tokens > 120_000 || s.deltaTokens > 2_000) return 'warm';
  return s.idleMs > s.cacheTtlMs && s.tokens > 30_000 ? 'cold' : null;
}

export type Predicate =
  | { readonly is: 'mentions_me' }
  | { readonly is: 'sender_in'; readonly list: 'vip' | 'client' }
  | { readonly is: 'tag_any'; readonly tags: readonly string[] }
  | { readonly is: 'keyword_any'; readonly words: readonly string[] }
  | { readonly is: 'deadline_within'; readonly hours: number }
  | { readonly is: 'awaiting_me' }
  | { readonly all: NonEmpty<Predicate> }
  | { readonly any: NonEmpty<Predicate> };
export type Urgency = 'now' | 'soon' | 'fyi';
/** Urgency rules are data. A connector has no place to put an LLM call. */
export interface UrgencyRule {
  readonly name: string;
  readonly when: Predicate;
  readonly urgency: Urgency;
}
export interface ExternalFacts {
  readonly mentionsMe: boolean;
  readonly senderLists: readonly ('vip' | 'client')[];
  readonly tags: readonly string[];
  readonly text: ExternalText;
  readonly deadline: Instant | null;
  readonly awaitingMe: boolean;
}

const URGENCY_RANK = { now: 2, soon: 1, fyi: 0 } as const satisfies Record<Urgency, number>;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Facts {
  readonly raw: ExternalFacts;
  readonly lowerText: string;
  readonly nowMs: number;
}

function holds(p: Predicate, f: Facts): boolean {
  if ('all' in p) return p.all.every((q) => holds(q, f));
  if ('any' in p) return p.any.some((q) => holds(q, f));
  switch (p.is) {
    case 'mentions_me':
      return f.raw.mentionsMe;
    case 'sender_in':
      return f.raw.senderLists.includes(p.list);
    case 'tag_any': {
      const tags = new Set(f.raw.tags.map((t) => t.toLowerCase()));
      return p.tags.some((t) => tags.has(t.toLowerCase()));
    }
    case 'keyword_any':
      return p.words.some((w) => w.trim() !== '' && new RegExp(`\\b${escapeRegExp(w.trim().toLowerCase())}\\b`, 'u').test(f.lowerText));
    case 'deadline_within':
      return f.raw.deadline !== null && instantMs(f.raw.deadline) - f.nowMs <= p.hours * HOUR_MS;
    case 'awaiting_me':
      return f.raw.awaitingMe;
  }
}

/** The most urgent matching rule wins; ties go to the earlier rule. No match is `fyi`. */
export function scoreUrgency(rules: readonly UrgencyRule[], facts: ExternalFacts, now: Instant): { readonly urgency: Urgency; readonly rule: string | null } {
  const f: Facts = { raw: facts, lowerText: unsealExternalText(facts.text).toLowerCase(), nowMs: instantMs(now) };
  let best: UrgencyRule | null = null;
  for (const rule of rules) {
    if ((best === null || URGENCY_RANK[rule.urgency] > URGENCY_RANK[best.urgency]) && holds(rule.when, f)) best = rule;
  }
  return best === null ? { urgency: 'fyi', rule: null } : { urgency: best.urgency, rule: best.name };
}

export type AgentName = 'claude_code' | 'antigravity' | 'codex' | 'chatgpt_window';
export type AgentPhase = 'working' | 'needs_input' | 'completed';
/** No titles, URLs, or prompts: nothing here can leak what was on screen. */
export type ProactiveSignal =
  | { readonly signal: 'agent'; readonly agent: AgentName; readonly phase: AgentPhase; readonly run: string }
  | { readonly signal: 'drift'; readonly category: 'social' | 'gaming' | 'adult'; readonly minutes: number }
  | { readonly signal: 'first_unlock'; readonly day: IsoDate }
  | { readonly signal: 'late_night'; readonly day: IsoDate }
  | { readonly signal: 'urgent_card'; readonly card: CardId };
export interface GateContext {
  readonly activity: 'deep_work' | 'light' | 'idle' | 'asleep';
  readonly lastNudge: Instant | null;
  readonly ignoredStreak: number;
}
export type GateVerdict =
  | { readonly deliver: true; readonly occurrence: OccurrenceKey }
  | { readonly deliver: false; readonly why: 'deep_work' | 'cooldown' | 'backoff' | 'below_threshold' };

export const NUDGE_COOLDOWN_MS = 20 * 60_000;
export const DRIFT_THRESHOLD_MIN = 15;
const MAX_BACKOFF_DOUBLINGS = 5;
const DRIFT_BUCKET_MS = 30 * 60_000;

/** Same signal at the same moment → same key on every device, so `trigger_fire` dedupes it exactly once. */
function occurrenceOf(s: ProactiveSignal, nowMs: number): OccurrenceKey {
  switch (s.signal) {
    case 'agent':
      return `agent:${s.agent}:${s.run}:${s.phase}` as OccurrenceKey;
    case 'drift':
      return `drift:${s.category}:${Math.floor(nowMs / DRIFT_BUCKET_MS)}` as OccurrenceKey;
    case 'first_unlock':
    case 'late_night':
      return `${s.signal}:${s.day}` as OccurrenceKey;
    case 'urgent_card':
      return `urgent_card:${s.card}` as OccurrenceKey;
  }
}

/** Time-critical signals reach the user through deep work, cooldown and backoff. */
const isCritical = (s: ProactiveSignal) => s.signal === 'urgent_card' || (s.signal === 'agent' && s.phase !== 'working');

export function nudgeGate(s: ProactiveSignal, c: GateContext, now: Instant): GateVerdict {
  if ((s.signal === 'agent' && s.phase === 'working') || (s.signal === 'drift' && s.minutes < DRIFT_THRESHOLD_MIN)) {
    return { deliver: false, why: 'below_threshold' };
  }
  const nowMs = instantMs(now);
  if (!isCritical(s)) {
    if (c.activity === 'deep_work' || c.activity === 'asleep') return { deliver: false, why: 'deep_work' };
    if (c.lastNudge !== null) {
      const since = nowMs - instantMs(c.lastNudge);
      if (since < NUDGE_COOLDOWN_MS) return { deliver: false, why: 'cooldown' };
      const doublings = Math.min(Math.max(0, Math.floor(c.ignoredStreak)), MAX_BACKOFF_DOUBLINGS);
      if (since < NUDGE_COOLDOWN_MS * 2 ** doublings) return { deliver: false, why: 'backoff' };
    }
  }
  return { deliver: true, occurrence: occurrenceOf(s, nowMs) };
}

export type ActivityCategory = 'coding' | 'work' | 'social' | 'gaming' | 'adult' | 'idle' | 'other';
/** Upsert REPLACES. */
export interface DayAggregate {
  readonly device: DeviceId;
  readonly day: IsoDate;
  readonly seconds: Readonly<Record<ActivityCategory, number>>;
}

export type Presence = 'resting' | 'listening' | 'thinking' | 'watching' | 'needs_you' | 'careful' | 'locked' | 'offline';
export interface PresenceInput {
  readonly link: SyncStatus['link'];
  readonly turn: 'idle' | 'listening' | 'running';
  readonly agent: AgentPhase | null;
  readonly taint: Taint;
  readonly lock: LockdownStatus['lock']['state'];
}
/** First match wins: connectivity, then lock, then Liber's own turn, then what it is watching. */
export function derivePresence(i: PresenceInput): Presence {
  if (i.link === 'offline') return 'offline';
  if (i.lock === 'locked') return 'locked';
  if (i.turn === 'listening') return 'listening';
  if (i.turn === 'running') return 'thinking';
  if (i.agent === 'needs_input') return 'needs_you';
  if (i.taint === 'tainted') return 'careful';
  if (i.agent === 'working') return 'watching';
  return 'resting';
}

export type SpotlightAction =
  | { readonly do: 'ramble' }
  | { readonly do: 'lock'; readonly preset: PresetId; readonly minutes: 45 | 120 | 'bedtime' }
  | { readonly do: 'micro_task'; readonly id: ItemId<'task'> }
  | { readonly do: 'drill'; readonly plan: DrillPlan }
  | { readonly do: 'slash'; readonly command: ModuleKindName };

export const ROOMS = {
  today: { path: '/today', rail: true },
  space: { path: '/spaces/$spaceId', rail: true },
  thread: { path: '/spaces/$spaceId/threads/$threadId', rail: false },
  /** The Life space's canvas. */
  life: { path: '/life', rail: false },
  review: { path: '/life/review', rail: false },
  learn: { path: '/learn', rail: true },
  track: { path: '/learn/$trackId', rail: false },
  inbox: { path: '/inbox', rail: true },
  lockdown: { path: '/lockdown', rail: true },
  /** Main chat, threads and the operator pages. Reached from the Liber control, not the five-room rail. */
  liber: { path: '/liber', rail: false },
  gauntlet: { path: '/lockdown/gauntlet', rail: false },
  settings: { path: '/settings/$section', rail: false },
  module_page: { path: '/m/$moduleId/$page', rail: false },
  spotlight: { path: '/spotlight', rail: false },
  denied: { path: '/denied', rail: false },
} as const;
export type RoomId = keyof typeof ROOMS;

export type { ChatRef, ChatRefKind } from './chat-mentions';
export const IMAGE_ATTACHMENT_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export type ImageAttachmentMime = (typeof IMAGE_ATTACHMENT_MIMES)[number];

export interface ImageAttachmentInput {
  readonly name: string;
  readonly mime: ImageAttachmentMime;
  /** Base64-encoded image bytes without a `data:...;base64,` prefix. */
  readonly data: string;
  readonly size: number;
  readonly caption?: string;
}

export interface UserInput {
  readonly text: string;
  readonly via: 'typed' | 'voice' | 'spotlight';
  readonly clientMessageId: CommandId;
  /** `plan` talks things through and changes nothing until the owner presses Start. Absent means a normal turn. */
  readonly mode?: 'plan';
  /** Read-only reference data for this turn. It is resolved by the server and never becomes part of `text`. */
  readonly refs?: readonly ChatRef[];
  /** A skill the owner invoked with `/`, by id or title slug. The server refuses one that is off or unreviewed. */
  readonly skillId?: string;
  /** Validated inline mention spans mapping `[skill]` and `[ref:N]` placeholders back to UI labels. */
  readonly inline?: ChatMentionData;
  /** Image attachments sent natively as multimodal content alongside the message. */
  readonly images?: readonly ImageAttachmentInput[];
}

export interface BrowserApprovalPrompt {
  readonly approvalId: string;
  readonly action: string;
  readonly reason: string;
  readonly url: string;
  readonly targetLabel: string;
  readonly status: 'pending' | 'approved' | 'denied';
}

export type BackendId = 'pc_agy_acp' | 'vps_cloud';
export type RunMode = 'live_turn' | 'background' | 'subagent' | 'routine';
export type WorkerStatus = 'queued' | 'running' | 'done' | 'failed';
export type TurnEvent =
  | { readonly ev: 'backend'; readonly id: BackendId }
  | {
      readonly ev: 'run';
      readonly runId: string;
      readonly mode: RunMode;
    }
  | {
      readonly ev: 'worker';
      readonly workerId: string;
      readonly label: string;
      readonly status: WorkerStatus;
      readonly detail?: string;
      readonly runId?: string;
    }
  | {
      readonly ev: 'step';
      readonly id: string;
      readonly label: string;
      readonly status: 'running' | 'done' | 'error';
      readonly source?: string;
      readonly detail?: string;
    }
  | { readonly ev: 'text'; readonly delta: string }
  | { readonly ev: 'part'; readonly part: ReplyPart }
  | {
      readonly ev: 'artifact';
      readonly action: 'created' | 'updated';
      readonly artifactId: string;
      readonly title: string;
      readonly kind: ArtifactKind;
      readonly rev: number;
    }
  | {
      readonly ev: 'browser_frame';
      readonly sessionId: string;
      readonly url: string;
      readonly title: string;
      readonly imageBase64: string;
      readonly approval?: BrowserApprovalPrompt;
    }
  | { readonly ev: 'outcome'; readonly outcome: Outcome }
  | { readonly ev: 'done'; readonly message: LedgerMessage }
  | { readonly ev: 'interrupted'; readonly why: 'cancelled' | 'backend_lost' | 'containment' | 'forgotten' };
export interface CalendarSpan {
  readonly start: Instant;
  readonly end: Instant;
}
export interface CardMeta {
  readonly id: CardId;
  readonly source: ConnectorId;
  readonly spaceId: SpaceId | null;
  readonly urgency: Urgency;
  readonly rule: string | null;
  readonly event: CalendarSpan | null;
}
export interface CardView extends CardMeta {
  readonly sender: ExternalText;
  readonly subject: ExternalText;
  readonly summary: ExternalText;
  readonly ref: string;
}

export type SyncEntity =
  | { readonly e: 'item'; readonly v: AnyItem }
  | { readonly e: 'card'; readonly v: CardMeta }
  | { readonly e: 'proposal'; readonly v: Proposal }
  | { readonly e: 'receipt'; readonly v: Receipt }
  | { readonly e: 'thread'; readonly v: ThreadSummary };
/** Option B: only items and card metadata may reach IndexedDB. */
export type Persistable = Extract<SyncEntity, { e: 'item' | 'card' }>;
export const isPersistable = (s: SyncEntity): s is Persistable => s.e === 'item' || s.e === 'card';
export interface Delta {
  readonly to: StateVersion;
  /** Joined from CURRENT rows: the feed holds no content to replay. */
  readonly upserts: readonly SyncEntity[];
  readonly purged: readonly { readonly e: SyncEntity['e'] | 'ledger'; readonly id: string }[];
  readonly reset: boolean;
  /** Stream keys whose history moved. Chat rows never ride the feed, so a device reloads these streams itself. */
  readonly refresh?: readonly string[];
}
export interface SyncStatus {
  readonly link: 'live' | 'catching_up' | 'offline';
  readonly unsent: number;
  readonly at: StateVersion;
}
