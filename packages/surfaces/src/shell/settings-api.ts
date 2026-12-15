import type { GauntletAttemptId, GauntletInput, LockdownStatus, SearchProviderId, SearchSettings, SearchTestResult } from "@liberty/domain";
import { useCallback, useEffect, useState } from "react";
import { refreshSystemStatus } from "./system";

export type { SearchProviderId, SearchSettings, SearchTestResult };

export type AiProviderMode = "auto" | "agy_acp" | "anthropic" | "gemini" | "openai_compatible" | "local";
export type PersonaPreset = "cofounder" | "socratic" | "calm" | "terse" | "custom";
export type SystemOneProvider = "heuristic" | "fast_llm" | "jev";

export interface RoomInstructions {
  readonly today: string;
  readonly space: string;
  readonly learn: string;
  readonly inbox: string;
  readonly lockdown: string;
}

export interface PersonaSettings {
  readonly preset: PersonaPreset;
  readonly tone: string;
  readonly rules: string;
  readonly userProfile: string;
  readonly roomInstructions: RoomInstructions;
  /** Whether Liber saves durable facts on its own after chat turns. On when the server hasn't said. */
  readonly autoMemory?: boolean;
}

export interface PublicSecretField {
  readonly hasApiKey: boolean;
  readonly apiKeyPreview: string;
}

/** How long agy acp lets the model reason before it answers. */
export type ThoughtLevel = string;

export interface AgyEffortOption {
  readonly id: string;
  readonly label: string;
}

export interface AgyModelOption {
  readonly id: string;
  readonly name: string;
  readonly effortOptions?: readonly AgyEffortOption[];
  readonly defaultEffort?: string;
}

const EFFORT_LOW_HIGH: readonly AgyEffortOption[] = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

const EFFORT_LOW_EXTRA: readonly AgyEffortOption[] = [
  ...EFFORT_LOW_HIGH,
  { id: "xhigh", label: "Extra" },
];

/** What agy 1.5 runs, until the server reads the live list from agy itself. */
export const AGY_FALLBACK_MODELS: readonly AgyModelOption[] = [
  { id: "gemini-4-neon", name: "Gemini 4 Neon", effortOptions: EFFORT_LOW_EXTRA, defaultEffort: "high" },
  { id: "gemini-4-carbon", name: "Gemini 4 Carbon", effortOptions: EFFORT_LOW_HIGH, defaultEffort: "high" },
  { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", effortOptions: EFFORT_LOW_EXTRA, defaultEffort: "high" },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", effortOptions: EFFORT_LOW_HIGH, defaultEffort: "medium" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", effortOptions: EFFORT_LOW_HIGH, defaultEffort: "medium" },
  { id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)", effortOptions: [] },
  { id: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)", effortOptions: [] },
  { id: "gemini-pro-orchestrator-argon", name: "Orchestrator (Argon)", effortOptions: [] },
];

/** The models agy reports on this machine, or the known list while it hasn't said. */
export function agyModelsOf(settings: PublicLibertySettings): readonly AgyModelOption[] {
  const live = settings.environment.agyModels ?? [];
  return live.length > 0 ? live : AGY_FALLBACK_MODELS;
}

export const THOUGHT_LEVELS: readonly { readonly value: ThoughtLevel; readonly label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra" },
];

export const isThoughtLevel = (value: string): value is ThoughtLevel => value === "" || /^[a-z0-9_-]{1,24}$/i.test(value.trim());

/** Effort options offered for `modelId` from live ACP metadata or known fallback. Empty array means fixed by model. */
export function effortOptionsForModel(models: readonly AgyModelOption[], modelId: string): readonly AgyEffortOption[] {
  const found = models.find((each) => each.id === modelId);
  if (found?.effortOptions !== undefined) return found.effortOptions;
  const fallback = AGY_FALLBACK_MODELS.find((each) => each.id === modelId);
  if (fallback?.effortOptions !== undefined) return fallback.effortOptions;
  return EFFORT_LOW_HIGH;
}

/** Clamps `current` to a supported effort option for `modelId`, or `""` when the model takes no effort setting. */
export function effectiveEffortFor(models: readonly AgyModelOption[], modelId: string, current: string): string {
  const opts = effortOptionsForModel(models, modelId);
  if (opts.length === 0) return "";
  if (current && opts.some((each) => each.id === current)) return current;
  const order = ["low", "medium", "high", "xhigh"];
  const idx = order.indexOf(current);
  if (idx !== -1) {
    for (let i = idx - 1; i >= 0; i--) {
      if (opts.some((each) => each.id === order[i])) return order[i]!;
    }
    for (let i = idx + 1; i < order.length; i++) {
      if (opts.some((each) => each.id === order[i])) return order[i]!;
    }
  }
  const found = models.find((each) => each.id === modelId) ?? AGY_FALLBACK_MODELS.find((each) => each.id === modelId);
  if (found?.defaultEffort && opts.some((each) => each.id === found.defaultEffort)) return found.defaultEffort;
  return opts[opts.length - 1]!.id;
}

export interface PublicLibertySettings {
  readonly notifications?: { readonly showSensitivePreviews: boolean };
  readonly search?: SearchSettings;
  readonly ai: {
    readonly provider: AiProviderMode;
    readonly agyAcp: {
      readonly enabled: boolean;
      readonly geminiDir: string;
      readonly model: string;
      readonly thoughtLevel: ThoughtLevel;
      /** Move to the next signed-in account when the active one runs out of quota. */
      readonly autoSwitch?: boolean;
      readonly reservePercent?: number;
      readonly background?: boolean;
      /** A model this profile offers for unattended work. Empty means the chat model. */
      readonly backgroundModel?: string;
    };
    readonly anthropic: { readonly model: string } & PublicSecretField;
    readonly gemini: { readonly model: string } & PublicSecretField;
    readonly openaiCompatible: { readonly url: string; readonly model: string } & PublicSecretField;
    readonly openrouter?: { readonly titleModel: string } & PublicSecretField;
    readonly systemOne?: {
      readonly provider: SystemOneProvider;
      readonly jevUrl: string;
      readonly jevModel: string;
      readonly timeoutMs: number;
    } & PublicSecretField;
  };
  readonly persona: PersonaSettings;
  readonly environment: {
    readonly agyInstalled: boolean;
    readonly agyBin: string | null;
    readonly agyAuthReady: boolean;
    readonly agyModels?: readonly AgyModelOption[];
    /** Whether optional model work may start, which model it would use, and why not and what to do when it may not. */
    readonly agyBackground?: AgyBackgroundStatus;
    /** Google accounts signed in to agy on the server, the active one included. */
    readonly agyAccounts?: readonly AgyAccount[];
    readonly activeBackends: readonly string[];
  };
}

export interface AgyBackgroundStatus {
  readonly ready: boolean;
  readonly why: "off" | "provider" | "unread" | "unavailable" | "unlisted" | "reserved" | null;
  /** The reason and the next step, in the server's words. Empty when ready. */
  readonly message: string;
  readonly model: string;
  readonly label: string;
  /** Why the chosen background model is not the one in use, when it is not. */
  readonly note: string | null;
  /** Share of the quota left, 0 to 1, when it is known. */
  readonly remaining: number | null;
}

export interface SettingsUpdatePatch {
  readonly notifications?: { readonly showSensitivePreviews: boolean };
  readonly search?: Partial<Record<keyof SearchSettings, string | null>>;
  readonly ai?: {
    readonly provider?: AiProviderMode;
    readonly agyAcp?: {
      readonly enabled?: boolean;
      readonly geminiDir?: string;
      readonly model?: string;
      readonly thoughtLevel?: ThoughtLevel;
      readonly autoSwitch?: boolean;
      readonly reservePercent?: number;
      readonly background?: boolean;
      readonly backgroundModel?: string;
    };
    readonly anthropic?: { readonly model?: string; readonly apiKey?: string };
    readonly gemini?: { readonly model?: string; readonly apiKey?: string };
    readonly openaiCompatible?: { readonly url?: string; readonly model?: string; readonly apiKey?: string };
    readonly openrouter?: { readonly titleModel?: string; readonly apiKey?: string };
    readonly systemOne?: {
      readonly provider?: SystemOneProvider;
      readonly jevUrl?: string;
      readonly jevModel?: string;
      readonly jevApiKey?: string;
      readonly timeoutMs?: number;
    };
  };
  readonly persona?: Partial<Omit<PersonaSettings, "roomInstructions">> & {
    readonly roomInstructions?: Partial<RoomInstructions>;
  };
}

/** One Google account agy is signed in with on the server, by its profile folder. */
export interface AgyAccount {
  readonly geminiDir: string;
  readonly email: string | null;
  readonly signedIn: boolean;
}

export interface AgyQuotaGroup {
  readonly name: string;
  readonly models: readonly string[];
  readonly buckets: readonly { readonly id: string; readonly window: string; readonly remaining: number; readonly resetsAt: string | null }[];
}

export type AgyQuotaBucket = AgyQuotaGroup["buckets"][number];

const normalizeKey = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Finds the quota pool governing `modelId` (exact model list match, falling back to Claude/GPT vs Gemini family). */
export function quotaGroupForModel(
  groups: readonly AgyQuotaGroup[] | null | undefined,
  modelId: string,
  modelName?: string,
): AgyQuotaGroup | null {
  if (!groups || groups.length === 0) return null;
  const targetId = normalizeKey(modelId);
  const targetName = normalizeKey(modelName ?? "");
  for (const group of groups) {
    if (group.models.some((m) => {
      const k = normalizeKey(m);
      return k === targetId || (targetName !== "" && k === targetName);
    })) {
      return group;
    }
  }
  const familyKey = `${modelId} ${modelName ?? ""}`.toLowerCase();
  if (familyKey.includes("claude") || familyKey.includes("gpt") || familyKey.includes("sonnet") || familyKey.includes("opus")) {
    const byFamily = groups.find((g) => /claude|gpt/i.test(g.name));
    if (byFamily) return byFamily;
  }
  if (familyKey.includes("gemini") || familyKey.includes("orchestrator")) {
    const byFamily = groups.find((g) => /gemini/i.test(g.name));
    if (byFamily) return byFamily;
  }
  return groups[0] ?? null;
}

/** Splits a group's quota buckets into its 5-hour rolling window and weekly window. */
export function quotaWindowsOf(group: AgyQuotaGroup | null | undefined): {
  readonly fiveHour: AgyQuotaBucket | null;
  readonly weekly: AgyQuotaBucket | null;
} {
  if (!group) return { fiveHour: null, weekly: null };
  let fiveHour: AgyQuotaBucket | null = null;
  let weekly: AgyQuotaBucket | null = null;
  for (const bucket of group.buckets) {
    const win = bucket.window.toLowerCase();
    const id = bucket.id.toLowerCase();
    if (!fiveHour && (win === "5h" || id.includes("5h"))) fiveHour = bucket;
    else if (!weekly && (win === "weekly" || id.includes("week"))) weekly = bucket;
  }
  return { fiveHour, weekly };
}

/** Concise countdown until a quota reset timestamp (`"now"`, `"<1m"`, `"42m"`, `"2h 15m"`, `"4d 6h"`). */
export function formatResetIn(resetsAt: string | null, nowMs = Date.now()): string {
  if (!resetsAt) return "";
  const target = Date.parse(resetsAt);
  if (!Number.isFinite(target)) return "";
  const diffMs = target - nowMs;
  if (diffMs <= 0) return "now";
  if (diffMs < 60_000) return "<1m";
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 60) return `${String(totalMinutes)}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (totalHours < 24) return mins > 0 ? `${String(totalHours)}h ${String(mins)}m` : `${String(totalHours)}h`;
  const days = Math.floor(totalHours / 24);
  const hrs = totalHours % 24;
  return hrs > 0 ? `${String(days)}d ${String(hrs)}h` : `${String(days)}d`;
}

export interface AgyLoginStart {
  readonly id: string;
  readonly geminiDir: string;
  readonly url: string;
}

export interface BackendTestResult {
  readonly ok: boolean;
  readonly provider: string;
  readonly latencyMs: number;
  readonly message: string;
  /** The models agy reported it can run, when the test reached it. */
  readonly availableModels?: readonly AgyModelOption[];
}

export interface InboxRuleEntry {
  readonly id: string;
  readonly name: string;
  readonly urgency: "now" | "soon" | "fyi";
  readonly matchType: "mentions_me" | "sender_vip" | "sender_client" | "keyword" | "tag" | "awaiting_me" | "deadline_hours";
  readonly value: string;
  readonly connector: string;
  readonly enabled: boolean;
}

export interface LockdownPresetConfig {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  readonly defaultMinutes: number;
  readonly domains: readonly string[];
  readonly processes: readonly string[];
  readonly allowUrls: readonly string[];
  readonly strict: boolean;
}

export interface LockdownSchedule {
  readonly id: string;
  readonly name: string;
  readonly presetId: string;
  readonly days: readonly string[];
  readonly startTime: string;
  readonly endTime: string;
  readonly enabled: boolean;
}

export interface LockdownHistoryEntry {
  readonly id: string;
  readonly preset: string;
  readonly startedAt: string;
  readonly until: string;
  readonly minutes: number;
  readonly why: string;
  readonly outcome: "completed" | "active" | "extended" | "broken_out";
  readonly endedAt?: string;
  readonly source?: "manual" | "schedule" | "liber";
}

export interface InboxRulesSaved {
  readonly rules: readonly InboxRuleEntry[];
  /** Live cards the server checked and re-scored against the new rules. */
  readonly rescored?: { readonly checked: number; readonly updated: number };
}

export interface PublicConnectorField {
  readonly key: string;
  readonly label: string;
  readonly placeholder: string;
  readonly secret: boolean;
  readonly requiredForLive: boolean;
  readonly value: string;
  readonly hasValue: boolean;
  readonly preview: string;
  readonly source: "settings" | "env" | "none";
}

export type ConnectorOAuthFlow = "github_device" | "google_pkce" | "discord_bot" | "manual";

export interface PublicConnectorOAuth {
  readonly flow: ConnectorOAuthFlow;
  readonly ready: boolean;
  readonly clientId: string;
  readonly hasClientSecret: boolean;
  readonly hasRefreshToken: boolean;
  readonly expiresAt: string | null;
  readonly account: string | null;
  readonly callbackPath?: string;
}

export interface PublicConnectorConfig {
  readonly id: string;
  readonly mode: "live" | "starter";
  readonly fields: readonly PublicConnectorField[];
  readonly oauth?: PublicConnectorOAuth;
}

export type ConnectorOAuthStartResult =
  | {
      readonly kind: "device";
      readonly flowId: string;
      readonly userCode: string;
      readonly verificationUri: string;
      readonly expiresIn: number;
      readonly interval: number;
    }
  | {
      readonly kind: "pkce";
      readonly flowId: string;
      readonly authorizeUrl: string;
      readonly redirectUri: string;
      readonly expiresIn: number;
    }
  | {
      readonly kind: "discord_bot";
      readonly inviteUrl: string;
    };

export type ConnectorOAuthPollResult =
  | { readonly status: "pending"; readonly interval?: number }
  | { readonly status: "connected"; readonly account: string | null; readonly connectors?: readonly PublicConnectorConfig[] }
  | { readonly status: "error"; readonly error: string };

export interface ConnectorSkillSummary {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly enabled: boolean;
  readonly catalogId?: string;
}

export interface ConnectorTestResult {
  readonly ok: boolean;
  readonly id: string;
  readonly mode: "live" | "starter";
  readonly latencyMs: number;
  readonly message: string;
}

export type BriefKind = "morning" | "afternoon" | "evening";

export interface DailyBrief {
  readonly kind: BriefKind;
  readonly at: string;
  readonly day: string;
  readonly headline: string;
  readonly priorities: readonly {
    readonly id: string;
    readonly title: string;
    readonly state: string;
    readonly due: string | null;
    readonly carried: boolean;
    readonly spaceName: string | null;
  }[];
  readonly tasks: { readonly open: number; readonly doing: number; readonly done: number; readonly carried: number; readonly micro: number };
  readonly habits: { readonly doneToday: number; readonly total: number; readonly remaining: readonly string[] };
  readonly inbox: { readonly total: number; readonly now: number; readonly soon: number; readonly fyi: number; readonly bySource: Readonly<Record<string, number>> };
  readonly learn: {
    readonly activeTrackGoal: string | null;
    readonly trackId: string | null;
    readonly masteredCount: number;
    readonly totalSubskills: number;
    readonly dueCount: number;
    readonly nextSubskill: string | null;
  };
  readonly lockdown: {
    readonly locked: boolean;
    readonly activePreset: string | null;
    readonly until: string | null;
    readonly completed7d: number;
    readonly brokenOut7d: number;
    readonly nextWindow: { readonly name: string; readonly startsAt: string; readonly openNow: boolean } | null;
  };
  readonly checkIn: { readonly loggedToday: boolean; readonly energy: string | null; readonly mood: number | null };
}

export interface LockdownConfig {
  readonly presets: readonly LockdownPresetConfig[];
  readonly schedules: readonly LockdownSchedule[];
  readonly history: readonly LockdownHistoryEntry[];
}

export const PERSONA_PRESET_TEMPLATES: Readonly<Record<Exclude<PersonaPreset, "custom">, { readonly label: string; readonly summary: string; readonly tone: string; readonly rules: string }>> = {
  cofounder: {
    label: "Sharp Co-Founder",
    summary: "Direct, ambitious, candid, zero filler.",
    tone: "Direct, ambitious, candid, zero filler. Speak like a sharp technical co-founder who respects my time and pushes for clean execution.",
    rules: "Cut pleasantries. Lead with the highest-leverage move. Challenge vague priorities and turn half-thoughts into crisp tasks, ADRs, or specs.",
  },
  socratic: {
    label: "Rigorous Mentor",
    summary: "Probing questions first, demands genuine proof.",
    tone: "Incisive, patient, and demanding of true understanding. Never let hand-waving slide.",
    rules: "Ask probing questions before explaining. Force first-principles teach-backs and concrete edge cases before revealing answers.",
  },
  calm: {
    label: "Calm Strategist",
    summary: "Grounded, steady, protects deep focus.",
    tone: "Steady, grounded, warm, and unhurried. Reduce noise and protect focus.",
    rules: "Keep choices small and concrete. De-escalate overwhelm into one tiny next step and protect sleep and deep work boundaries.",
  },
  terse: {
    label: "Executive / Terse",
    summary: "Ultra-concise bullets, numbers, and live blocks.",
    tone: "Ultra-concise, structured, high-density. Bullet points, bold lead-ins, and concrete numbers over long paragraphs.",
    rules: "Keep answers under 120 words unless drafting a doc or teaching a concept. Prefer tables, lists, and live UI blocks.",
  },
};

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(detail || `Request failed (${String(res.status)})`);
  }
  return (await res.json()) as T;
}

export function fetchSettings(): Promise<PublicLibertySettings> {
  return jsonRequest<PublicLibertySettings>("/api/v1/settings");
}

export async function saveSettings(patch: SettingsUpdatePatch): Promise<PublicLibertySettings> {
  const updated = await jsonRequest<PublicLibertySettings>("/api/v1/settings", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
  publishSettings(updated);
  void refreshSystemStatus();
  return updated;
}

export async function testLiberBackend(): Promise<BackendTestResult> {
  const res = await jsonRequest<BackendTestResult>("/api/v1/settings/test-backend", {
    method: "POST",
    body: "{}",
  });
  if (res.availableModels && res.availableModels.length > 0 && sharedSettings) {
    publishSettings({
      ...sharedSettings,
      environment: { ...sharedSettings.environment, agyModels: res.availableModels },
    });
  }
  return res;
}

export function testSearchProvider(provider: SearchProviderId): Promise<SearchTestResult> {
  return jsonRequest<SearchTestResult>("/api/v1/research/search/test", {
    method: "POST",
    body: JSON.stringify({ provider }),
  });
}

/** The server's words for a failed request, out of its `{ error }` body when it sent one. */
export function requestError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {
    // Not JSON: the text is the message.
  }
  return raw;
}

async function refreshSettings(): Promise<void> {
  publishSettings(await fetchSettings());
  void refreshSystemStatus();
}

/** Quota left on each agy account, by profile folder. `fresh` skips the server's two-minute cache. */
export async function fetchAgyUsage(fresh = false): Promise<Readonly<Record<string, readonly AgyQuotaGroup[] | null>>> {
  const res = await jsonRequest<{ readonly usage: Readonly<Record<string, readonly AgyQuotaGroup[] | null>> }>(`/api/v1/agy/usage${fresh ? "?fresh=1" : ""}`);
  sharedAgyUsage = res.usage;
  sharedAgyUsageAt = Date.now();
  emitUsage();
  // Reading usage is what lets the server say whether background work may start, so show its answer.
  void refreshSettings().catch(() => undefined);
  return res.usage;
}

export async function switchAgyAccount(geminiDir: string): Promise<void> {
  await jsonRequest("/api/v1/agy/accounts/use", { method: "POST", body: JSON.stringify({ geminiDir }) });
  sharedAgyUsageAt = 0;
  await refreshSettings();
  void refreshAgyUsage(true);
}

export async function removeAgyAccount(geminiDir: string): Promise<void> {
  await jsonRequest("/api/v1/agy/accounts/remove", { method: "POST", body: JSON.stringify({ geminiDir }) });
  sharedAgyUsageAt = 0;
  await refreshSettings();
  void refreshAgyUsage(true);
}

/** Starts a Google sign-in for a new agy account on the server and returns the link to open. */
export function startAgyLogin(): Promise<AgyLoginStart> {
  return jsonRequest<AgyLoginStart>("/api/v1/agy/login", { method: "POST", body: "{}" });
}

/** Hands the server the code Google showed, finishing the sign-in. */
export async function finishAgyLogin(id: string, code: string): Promise<AgyAccount> {
  const res = await jsonRequest<{ readonly account: AgyAccount }>(`/api/v1/agy/login/${encodeURIComponent(id)}`, {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  await refreshSettings();
  return res.account;
}

export function cancelAgyLogin(id: string): Promise<unknown> {
  return jsonRequest(`/api/v1/agy/login/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function fetchInboxRules(): Promise<readonly InboxRuleEntry[]> {
  const res = await jsonRequest<{ readonly rules: readonly InboxRuleEntry[] }>("/api/v1/inbox/rules");
  return res.rules;
}

export function saveInboxRules(rules: readonly InboxRuleEntry[]): Promise<InboxRulesSaved> {
  return jsonRequest<InboxRulesSaved>("/api/v1/inbox/rules", {
    method: "PUT",
    body: JSON.stringify({ rules }),
  });
}

export async function fetchConnectorConfigs(): Promise<readonly PublicConnectorConfig[]> {
  const res = await jsonRequest<{ readonly connectors: readonly PublicConnectorConfig[] }>("/api/v1/connectors/config");
  return res.connectors;
}

/** Saves connector values by key. A masked preview leaves the saved value alone; an empty string clears it. */
export async function saveConnectorSecrets(values: Readonly<Record<string, string>>): Promise<readonly PublicConnectorConfig[]> {
  const res = await jsonRequest<{ readonly connectors: readonly PublicConnectorConfig[] }>("/api/v1/connectors/config", {
    method: "PUT",
    body: JSON.stringify({ values }),
  });
  void refreshSystemStatus();
  return res.connectors;
}

export function testConnector(id: string): Promise<ConnectorTestResult> {
  return jsonRequest<ConnectorTestResult>(`/api/v1/connectors/${encodeURIComponent(id)}/test`, {
    method: "POST",
    body: "{}",
  });
}

export function startConnectorOAuth(
  id: string,
  body: { readonly clientId?: string; readonly clientSecret?: string; readonly origin?: string } = {},
): Promise<ConnectorOAuthStartResult> {
  return jsonRequest<ConnectorOAuthStartResult>(`/api/v1/connectors/${encodeURIComponent(id)}/oauth/start`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function pollConnectorOAuth(id: string, flowId: string): Promise<ConnectorOAuthPollResult> {
  const res = await jsonRequest<ConnectorOAuthPollResult>(`/api/v1/connectors/${encodeURIComponent(id)}/oauth/poll`, {
    method: "POST",
    body: JSON.stringify({ flowId }),
  });
  if (res.status === "connected") void refreshSystemStatus();
  return res;
}

export async function completeConnectorOAuth(
  id: string,
  flowId: string,
  codeOrUrl: string,
): Promise<{ readonly ok: true; readonly account: string | null; readonly connectors: readonly PublicConnectorConfig[] }> {
  const res = await jsonRequest<{ readonly ok: true; readonly account: string | null; readonly connectors: readonly PublicConnectorConfig[] }>(
    `/api/v1/connectors/${encodeURIComponent(id)}/oauth/complete`,
    {
      method: "POST",
      body: JSON.stringify({ flowId, codeOrUrl }),
    },
  );
  void refreshSystemStatus();
  return res;
}

export async function disconnectConnector(id: string): Promise<readonly PublicConnectorConfig[]> {
  const res = await jsonRequest<{ readonly connectors: readonly PublicConnectorConfig[] }>(
    `/api/v1/connectors/${encodeURIComponent(id)}/disconnect`,
    {
      method: "POST",
      body: "{}",
    },
  );
  void refreshSystemStatus();
  return res.connectors;
}

export async function fetchConnectorSkills(): Promise<readonly ConnectorSkillSummary[]> {
  try {
    const res = await jsonRequest<{ readonly skills?: readonly unknown[] }>("/api/v1/skills");
    const rows = Array.isArray(res.skills) ? res.skills : [];
    const out: ConnectorSkillSummary[] = [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const rec = row as Readonly<Record<string, unknown>>;
      if (typeof rec["id"] !== "string" || typeof rec["title"] !== "string") continue;
      out.push({
        id: rec["id"],
        title: rec["title"],
        summary: typeof rec["summary"] === "string" ? rec["summary"] : "",
        enabled: rec["enabled"] === true,
        ...(typeof rec["catalogId"] === "string" ? { catalogId: rec["catalogId"] } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function fetchDailyBrief(kind?: "morning" | "evening"): Promise<DailyBrief> {
  return jsonRequest<DailyBrief>(kind ? `/api/v1/brief?kind=${kind}` : "/api/v1/brief");
}

/** Wipes every item, chat, card and lock record on the server, and the replica resets with it. */
export async function resetWorkspace(): Promise<{ readonly ok: true; readonly version: number }> {
  const done = await jsonRequest<{ readonly ok: true; readonly version: number }>("/api/v1/workspace/reset", {
    method: "POST",
    body: JSON.stringify({ confirm: true }),
  });
  void refreshSystemStatus();
  return done;
}

/** Starts the four-station unlock gauntlet on this PC: cool down, confess, Liber's turn, hold. Refused in relay mode. */
export function startLockdownGauntlet(): Promise<LockdownStatus> {
  return jsonRequest<LockdownStatus>("/api/v1/lockdown/gauntlet/start", {
    method: "POST",
    body: "{}",
  });
}

/** Sends one move to the local gauntlet, or polls it with `{ in: "poll" }`, and returns where it stands. */
export function stepLockdownGauntlet(attempt: GauntletAttemptId, input: GauntletInput): Promise<LockdownStatus> {
  return jsonRequest<LockdownStatus>("/api/v1/lockdown/gauntlet/step", {
    method: "POST",
    body: JSON.stringify({ attempt, input }),
  });
}

export function fetchLockdownConfig(): Promise<LockdownConfig> {
  return jsonRequest<LockdownConfig>("/api/v1/lockdown/config");
}

export function saveLockdownConfig(patch: Partial<LockdownConfig>): Promise<LockdownConfig> {
  return jsonRequest<LockdownConfig>("/api/v1/lockdown/config", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

let sharedSettings: PublicLibertySettings | null = null;
const settingsListeners = new Set<(next: PublicLibertySettings) => void>();

function publishSettings(next: PublicLibertySettings) {
  sharedSettings = next;
  for (const listener of settingsListeners) listener(next);
}

export function useLibertySettings() {
  const [settings, setSettings] = useState<PublicLibertySettings | null>(() => sharedSettings);
  const [loading, setLoading] = useState(() => sharedSettings === null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onChange = (next: PublicLibertySettings) => {
      setSettings(next);
      setLoading(false);
      setError(null);
    };
    settingsListeners.add(onChange);
    return () => {
      settingsListeners.delete(onChange);
    };
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await fetchSettings();
      publishSettings(fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const update = useCallback(async (patch: SettingsUpdatePatch) => {
    setSaving(true);
    setError(null);
    try {
      const next = await saveSettings(patch);
      return next;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save settings";
      setError(msg);
      throw err;
    } finally {
      setSaving(false);
    }
  }, []);

  return { settings, loading, saving, error, reload, update };
}

export function useInboxRules() {
  const [rules, setRules] = useState<readonly InboxRuleEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setRules(await fetchInboxRules());
    } catch {
      // Keep previous rules when offline.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(async (next: readonly InboxRuleEntry[]) => {
    setRules(next);
    const saved = await saveInboxRules(next);
    setRules(saved.rules);
    return saved;
  }, []);

  return { rules, loading, reload, save };
}

/** Every connector's fields as the server holds them, masked. Saving flips the rail's Not connected or Live at once. */
export function useConnectorConfigs() {
  const [configs, setConfigs] = useState<readonly PublicConnectorConfig[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setConfigs(await fetchConnectorConfigs());
    } catch {
      // Keep the last known fields when offline.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(async (values: Readonly<Record<string, string>>) => {
    const next = await saveConnectorSecrets(values);
    setConfigs(next);
    return next;
  }, []);

  const disconnect = useCallback(async (id: string) => {
    const next = await disconnectConnector(id);
    setConfigs(next);
    return next;
  }, []);

  return { configs, loading, reload, save, apply: setConfigs, disconnect };
}

/** The server's brief for today, asked again whenever `kind` or `nonce` moves. */
export function useDailyBrief(kind?: "morning" | "evening", nonce = 0) {
  const [state, setState] = useState<{ readonly brief: DailyBrief | null; readonly loading: boolean; readonly failed: boolean }>({ brief: null, loading: true, failed: false });

  useEffect(() => {
    let live = true;
    setState((last) => ({ ...last, loading: true }));
    fetchDailyBrief(kind)
      .then((brief) => {
        if (live) setState({ brief, loading: false, failed: false });
      })
      .catch(() => {
        if (live) setState((last) => ({ brief: last.brief, loading: false, failed: true }));
      });
    return () => {
      live = false;
    };
  }, [kind, nonce]);

  return state;
}

export function useLockdownConfig() {
  const [config, setConfig] = useState<LockdownConfig | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setConfig(await fetchLockdownConfig());
    } catch {
      // Keep last known config when offline.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(async (patch: Partial<LockdownConfig>) => {
    const persisted = await saveLockdownConfig(patch);
    setConfig(persisted);
    return persisted;
  }, []);

  return { config, loading, reload, save };
}

export interface AgyUsageState {
  readonly usage: Readonly<Record<string, readonly AgyQuotaGroup[] | null>>;
  readonly loading: boolean;
  readonly reload: (fresh?: boolean) => Promise<void>;
}

const AGY_USAGE_TTL_MS = 60_000;
let sharedAgyUsage: Readonly<Record<string, readonly AgyQuotaGroup[] | null>> = {};
let sharedAgyUsageAt = 0;
let sharedAgyUsageLoading = false;
let inflightAgyUsage: Promise<Readonly<Record<string, readonly AgyQuotaGroup[] | null>>> | null = null;
const usageListeners = new Set<() => void>();

function emitUsage() {
  for (const listener of usageListeners) listener();
}

export async function refreshAgyUsage(fresh = false): Promise<Readonly<Record<string, readonly AgyQuotaGroup[] | null>>> {
  if (!fresh && inflightAgyUsage) return inflightAgyUsage;
  if (!fresh && sharedAgyUsageAt > 0 && Date.now() - sharedAgyUsageAt < AGY_USAGE_TTL_MS) {
    return sharedAgyUsage;
  }
  sharedAgyUsageLoading = true;
  emitUsage();
  const work = fetchAgyUsage(fresh)
    .then((usage) => {
      sharedAgyUsage = usage;
      sharedAgyUsageAt = Date.now();
      return usage;
    })
    .catch(() => sharedAgyUsage)
    .finally(() => {
      sharedAgyUsageLoading = false;
      if (inflightAgyUsage === work) inflightAgyUsage = null;
      emitUsage();
    });
  inflightAgyUsage = work;
  return work;
}

export function useAgyUsage(enabled = true): AgyUsageState {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    usageListeners.add(bump);
    if (enabled && sharedAgyUsageAt === 0 && !inflightAgyUsage) {
      void refreshAgyUsage(false);
    }
    return () => {
      usageListeners.delete(bump);
    };
  }, [enabled]);

  const reload = useCallback(async (fresh = false) => {
    await refreshAgyUsage(fresh);
  }, []);

  return { usage: sharedAgyUsage, loading: sharedAgyUsageLoading, reload };
}
