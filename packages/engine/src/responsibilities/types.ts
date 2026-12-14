/** What a device and the server's worker may do with responsibilities, reminders and review. Types only. */
import type { AutomationView, BriefingView, FollowUpProposal, NotificationPrefs, Origin, Result, ResponsibilityView, ReviewItemView } from './model';
import type { PipelineRead } from './snapshot';
import type { RoutineKind } from './terms';

export interface ProposeInput {
  /** Untrusted terms: validated and bounded here, whether a model or the owner wrote them. */
  readonly terms: unknown;
  readonly proposedBy: 'liber' | 'owner';
  /** The proposal was shaped by text read from outside. It still needs the owner's explicit Accept. */
  readonly tainted?: boolean;
  readonly origin?: Origin;
  /** The same key proposes the same responsibility once. */
  readonly originKey?: string;
}

export interface ReminderInput {
  readonly title: string;
  readonly why?: string;
  /** Untrusted typed time rule. Free text is never a trigger. */
  readonly rule: unknown;
  /** Show the title on the lock screen. Off by default. */
  readonly preview?: boolean;
  readonly originKey?: string;
}

export interface ItemFilter {
  readonly responsibilityId?: string;
  readonly status?: ReviewItemView['status'];
}

export type FollowUpOutcome = { readonly ok: true; readonly ref: string } | { readonly ok: false; readonly error: string };

export interface ResponsibilitiesUserPort {
  responsibilities(): Promise<readonly ResponsibilityView[]>;
  responsibility(id: string): Promise<ResponsibilityView | null>;
  /** Stores an inactive suggestion. Nothing runs until `accept`. */
  propose(input: ProposeInput): Promise<Result<ResponsibilityView>>;
  /** Accept as proposed, or Customize by passing the owner's edited terms. */
  accept(id: string, terms?: unknown): Promise<Result<ResponsibilityView>>;
  decline(id: string): Promise<Result<ResponsibilityView>>;
  pauseProspecting(id: string): Promise<Result<ResponsibilityView>>;
  resumeProspecting(id: string): Promise<Result<ResponsibilityView>>;
  pause(id: string): Promise<Result<ResponsibilityView>>;
  resume(id: string): Promise<Result<ResponsibilityView>>;
  end(id: string, reason?: string): Promise<Result<ResponsibilityView>>;
  /** Scope or limit changes wait for `consent`; everything else applies at once. */
  edit(id: string, terms: unknown): Promise<Result<ResponsibilityView>>;
  consent(id: string, approve: boolean): Promise<Result<ResponsibilityView>>;
  /** Queues one manual check. */
  checkNow(id: string): Promise<Result<ResponsibilityView>>;

  reminders(): Promise<readonly AutomationView[]>;
  setReminder(input: ReminderInput): Promise<Result<AutomationView>>;
  cancelReminder(id: string): Promise<Result<AutomationView>>;

  items(filter?: ItemFilter): Promise<readonly ReviewItemView[]>;
  readItem(id: string): Promise<Result<ReviewItemView>>;
  resolveItem(id: string, resolution?: string): Promise<Result<ReviewItemView>>;
  dismissItem(id: string): Promise<Result<ReviewItemView>>;
  /** Spends the day's follow-up budget and marks the handoff as forwarding. The caller then hands it on. */
  beginFollowUp(itemId: string): Promise<Result<FollowUpProposal>>;
  finishFollowUp(itemId: string, outcome: FollowUpOutcome): Promise<Result<ReviewItemView>>;

  briefings(responsibilityId?: string): Promise<readonly BriefingView[]>;
  readBriefing(id: string): Promise<Result<BriefingView>>;
  prefs(): Promise<NotificationPrefs>;
  setPrefs(raw: unknown): Promise<Result<NotificationPrefs>>;
}

export interface TickSummary {
  readonly fired: number;
  readonly checksQueued: number;
  readonly briefings: number;
}

export interface ClaimedCheck {
  readonly countLeads?: boolean;
  readonly id: string;
  readonly responsibilityId: string;
  readonly trigger: 'schedule' | 'manual' | 'reconcile' | 'event';
  readonly kind?: 'pipeline' | 'routine';
  readonly routineKind?: RoutineKind;
  readonly skillId?: string | null;
  readonly spaceId?: string | null;
  readonly lastDigestHash?: string | null;
  readonly quietWhenUnchanged?: boolean;
  readonly eventPayload?: Readonly<Record<string, unknown>> | null;
}

export interface RoutineCheckResult {
  readonly digest: string;
  readonly title: string;
  readonly summary: string;
  readonly artifactId?: string | null;
  readonly notify?: boolean;
  readonly llmCalls?: number;
  readonly detail?: Readonly<Record<string, unknown>>;
}

export type CheckOutcome =
  | { readonly ok: true; readonly read: PipelineRead }
  | { readonly ok: true; readonly routine: RoutineCheckResult }
  | { readonly ok: false; readonly error: string };
export type CheckResult = 'unchanged' | 'changed' | 'failed' | 'discarded';

export interface Notice {
  readonly id: string;
  readonly class: 'requested' | 'decision' | 'routine';
  /** Generic by default: lock-screen copy never carries lead names or draft text. */
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly tag: string;
}

export type NoticeOutcome = { readonly sent: number } | { readonly error: string };

/** The server's runner. Every method fences on the stored epoch, lease and status, so two workers cannot both act. */
export interface ResponsibilitiesWorkerPort {
  /** Fires every due rule once, queues scheduled and reconcile checks, writes due briefings. */
  tick(): Promise<TickSummary>;
  claimChecks(max: number): Promise<readonly ClaimedCheck[]>;
  /** Queues routine checks for active responsibilities matching a named event trigger (e.g. `calendar.upcoming_30m`). */
  fireEventTrigger(eventName: string, payload?: Readonly<Record<string, unknown>>, occurrenceKey?: string): Promise<number>;
  /** A result that arrives after a pause, end or newer epoch is discarded and launches nothing. */
  completeCheck(id: string, outcome: CheckOutcome): Promise<CheckResult>;
  /** Decides each due notification against current state, and returns only those to send now. */
  claimNotices(max: number): Promise<readonly Notice[]>;
  beginNotice?(id: string): Promise<boolean>;
  finishNotice(id: string, outcome: NoticeOutcome): Promise<void>;
}

export interface ResponsibilitiesService {
  user(auth: import('../ports').DeviceAuth): ResponsibilitiesUserPort;
  worker(): ResponsibilitiesWorkerPort;
}
