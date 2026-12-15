/** The JSON the server sends for responsibilities, reminders and review. Mirrors the engine's views. */
import type { ProspectingTerms } from "@liberty/domain";

export type { ProspectingTerms };

export type TimeRule =
  | { readonly kind: "once"; readonly date: string; readonly time: string; readonly tz: string }
  | { readonly kind: "daily"; readonly times: readonly string[]; readonly tz: string }
  | { readonly kind: "weekly"; readonly days: readonly number[]; readonly times: readonly string[]; readonly tz: string }
  | { readonly kind: "monthly"; readonly day: number; readonly times: readonly string[]; readonly tz: string };

export type ChangeKind = "lead_due" | "draft_waiting" | "call_booked" | "source_stale";
export type NotifyPreset = "quiet" | "balanced" | "proactive";
export type RoutinePreset = "morning_brief" | "pre_meeting_brief" | "weekly_review" | "compiled_watcher" | "pipeline";

export interface Terms {
  readonly prospecting?: ProspectingTerms;
  readonly objective: string;
  readonly measures: readonly string[];
  readonly helpWhen: readonly string[];
  readonly scopes: { readonly sources: readonly string[]; readonly actions: readonly string[] };
  readonly limits: { readonly prospectRunsPerWeek?: number; readonly checksPerDay: number; readonly notificationsPerDay: number; readonly followUpsPerDay: number };
  readonly notify: { readonly preset: NotifyPreset; readonly quietHours: { readonly from: string; readonly to: string; readonly tz: string } | null };
  readonly tz: string;
  readonly rules: readonly { readonly kind: "schedule" | "event"; readonly title: string; readonly why: string; readonly rule: TimeRule | null }[];
}

export interface Health {
  readonly state: "never" | "fresh" | "stale" | "failed";
  readonly lastSuccessAt: string | null;
  readonly lastFailure: string | null;
  readonly consecutiveFailures: number;
  readonly expectedBy: string | null;
}

export interface Automation {
  readonly id: string;
  readonly kind: "reminder" | "schedule" | "event";
  readonly title: string;
  readonly why: string;
  readonly responsibilityId: string | null;
  readonly status: "proposed" | "active" | "paused" | "done" | "cancelled" | "declined";
  readonly ruleText: string | null;
  readonly nextDueAt: string | null;
  readonly lastFiredAt: string | null;
  readonly action: { readonly do: string; readonly preview?: boolean };
}

export interface Usage {
  readonly metric: "checks" | "notifications" | "followUps" | "prospect_runs";
  readonly used: number;
  readonly limit: number;
}

export interface Responsibility {
  readonly id: string;
  readonly status: "proposed" | "active" | "paused" | "ended" | "declined";
  readonly terms: Terms;
  readonly pendingTerms: (Pick<Terms, "scopes" | "limits"> & { readonly prospecting?: ProspectingTerms | null }) | null;
  readonly tainted: boolean;
  readonly health: Health;
  readonly openItems: number;
  readonly nextCheckAt: string | null;
  readonly prospectingPaused?: boolean;
  readonly lastProspectJobAt?: string | null;
  readonly rules: readonly Automation[];
  readonly usage: readonly Usage[];
  readonly endReason: string | null;
}

export interface SourceLink {
  readonly kind: "lead" | "draft" | "thread" | "message";
  readonly id: string;
  readonly label: string;
}

export interface FollowUp {
  readonly state: "pending" | "forwarding" | "forwarded" | "failed";
  readonly attempts: number;
  readonly ref?: string;
  readonly error?: string;
}

export interface ReviewItem {
  readonly id: string;
  readonly responsibilityId: string;
  readonly changeKind: ChangeKind;
  readonly title: string;
  readonly sources: readonly SourceLink[];
  readonly notify: "decision" | "briefing";
  readonly status: "open" | "resolved" | "dismissed" | "superseded";
  readonly followUp: FollowUp | null;
  readonly createdAt: string;
  readonly readAt: string | null;
}

export interface Briefing {
  readonly id: string;
  readonly responsibilityId: string;
  readonly kind: "first" | "scheduled" | "manual" | "routine";
  readonly summary: {
    readonly routine?: boolean;
    readonly title?: string;
    readonly summary?: string;
    readonly artifactId?: string | null;
    readonly llmCalls?: number;
    readonly groups?: readonly { readonly kind: ChangeKind; readonly label: string; readonly count: number; readonly items: readonly { readonly id: string; readonly title: string }[] }[];
    readonly decisionsOpen?: number;
  };
  readonly createdAt: string;
  readonly readAt: string | null;
}

export interface Prefs {
  readonly quietHours: { readonly from: string; readonly to: string; readonly tz: string } | null;
  readonly quietAppliesToReminders: boolean;
  readonly globalNotificationsPerDay: number;
}
