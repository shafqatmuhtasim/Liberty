import { useCallback, useEffect, useState } from "react";
import { refreshSystemStatus } from "./system";

export type AiProviderMode = "auto" | "agy_acp" | "anthropic" | "gemini" | "openai_compatible" | "local";
export type PersonaPreset = "cofounder" | "socratic" | "calm" | "terse" | "custom";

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
}

export interface PublicSecretField {
  readonly hasApiKey: boolean;
  readonly apiKeyPreview: string;
}

export interface PublicLibertySettings {
  readonly ai: {
    readonly provider: AiProviderMode;
    readonly agyAcp: { readonly enabled: boolean; readonly geminiDir: string };
    readonly anthropic: { readonly model: string } & PublicSecretField;
    readonly gemini: { readonly model: string } & PublicSecretField;
    readonly openaiCompatible: { readonly url: string; readonly model: string } & PublicSecretField;
  };
  readonly persona: PersonaSettings;
  readonly environment: {
    readonly agyInstalled: boolean;
    readonly agyBin: string | null;
    readonly agyAuthReady: boolean;
    readonly activeBackends: readonly string[];
  };
}

export interface SettingsUpdatePatch {
  readonly ai?: {
    readonly provider?: AiProviderMode;
    readonly agyAcp?: { readonly enabled?: boolean; readonly geminiDir?: string };
    readonly anthropic?: { readonly model?: string; readonly apiKey?: string };
    readonly gemini?: { readonly model?: string; readonly apiKey?: string };
    readonly openaiCompatible?: { readonly url?: string; readonly model?: string; readonly apiKey?: string };
  };
  readonly persona?: Partial<Omit<PersonaSettings, "roomInstructions">> & {
    readonly roomInstructions?: Partial<RoomInstructions>;
  };
}

export interface BackendTestResult {
  readonly ok: boolean;
  readonly provider: string;
  readonly latencyMs: number;
  readonly message: string;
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

export interface PublicConnectorConfig {
  readonly id: string;
  readonly mode: "live" | "starter";
  readonly fields: readonly PublicConnectorField[];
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
  void refreshSystemStatus();
  return updated;
}

export function testLiberBackend(): Promise<BackendTestResult> {
  return jsonRequest<BackendTestResult>("/api/v1/settings/test-backend", {
    method: "POST",
    body: "{}",
  });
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

export function fetchDailyBrief(kind?: "morning" | "evening"): Promise<DailyBrief> {
  return jsonRequest<DailyBrief>(kind ? `/api/v1/brief?kind=${kind}` : "/api/v1/brief");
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

export function useLibertySettings() {
  const [settings, setSettings] = useState<PublicLibertySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSettings(await fetchSettings());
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
      setSettings(next);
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

/** Every connector's fields as the server holds them, masked. Saving flips the rail's Starter or Live at once. */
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

  return { configs, loading, reload, save };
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
