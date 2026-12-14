import type { LockdownStatus, NonEmpty, SearchSettings, SystemOneConfig, SystemOneProvider } from '@liberty/domain';
import { isSystemOneProvider } from '@liberty/domain';
export type StoredSearchSettings = SearchSettings;
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AgyModelOption, AgyThoughtLevel, ModelBackend } from '@liberty/liber';
import {
  createAgyAcpBackend,
  createAnthropicBackend,
  createLocalCompanionBackend,
  createOpenAICompatibleBackend,
  findAgyBin,
  probeAgyAcp,
  resolveAgyGeminiDir,
} from '@liberty/liber';
import {
  createAnthropicSummarizer,
  createDynamicSummarizer,
  createLocalSummarizer,
  createOpenAISummarizer,
  type QuarantinedSummarizer,
} from '@liberty/mirror';
import type { PublicConnectorOAuth } from './integrations/oauth';
import {
  type AgyAccount,
  type AgyQuotaGroup,
  type BackgroundReadiness,
  backgroundReadiness,
  createSwitchingBackend,
  DEFAULT_PROFILE,
  fetchAgyUsage,
  isLibertyProfile,
  listAgyAccounts,
} from './agy-accounts';

export type AiProviderMode = 'auto' | 'agy_acp' | 'anthropic' | 'gemini' | 'openai_compatible' | 'local';
export type PersonaPreset = 'cofounder' | 'socratic' | 'calm' | 'terse' | 'custom';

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
  readonly autoMemory: boolean;
  readonly roomInstructions: RoomInstructions;
}

export interface StoredAiSettings {
  readonly provider: AiProviderMode;
  readonly agyAcp: {
    readonly enabled: boolean;
    readonly geminiDir: string;
    readonly model: string;
    readonly thoughtLevel: AgyThoughtLevel;
    /** Move to the next signed-in account when the active one runs out of quota. */
    readonly autoSwitch: boolean;
    readonly reservePercent: number;
    readonly background: boolean;
    /** A model this profile offers for unattended work. Empty means the chat model. Never another provider or account. */
    readonly backgroundModel: string;
  };
  readonly anthropic: { readonly model: string; readonly apiKey: string };
  readonly gemini: { readonly model: string; readonly apiKey: string };
  readonly openaiCompatible: { readonly url: string; readonly model: string; readonly apiKey: string };
  readonly openrouter: { readonly titleModel: string; readonly apiKey: string };
  readonly systemOne?: SystemOneConfig;
}

export interface InboxRuleEntry {
  readonly id: string;
  readonly name: string;
  readonly urgency: 'now' | 'soon' | 'fyi';
  readonly matchType: 'mentions_me' | 'sender_vip' | 'sender_client' | 'keyword' | 'tag' | 'awaiting_me' | 'deadline_hours';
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
  readonly endedAt?: string;
  readonly minutes: number;
  readonly why: string;
  readonly outcome: 'completed' | 'active' | 'extended' | 'broken_out';
  readonly source?: 'manual' | 'schedule' | 'liber';
}

export interface LockdownConfig {
  readonly presets: readonly LockdownPresetConfig[];
  readonly schedules: readonly LockdownSchedule[];
  readonly history: readonly LockdownHistoryEntry[];
}

export type ConnectorSecretMap = Readonly<Record<string, string>>;

export interface PublicConnectorField {
  readonly key: string;
  readonly label: string;
  readonly placeholder: string;
  readonly secret: boolean;
  readonly requiredForLive: boolean;
  readonly value: string;
  readonly hasValue: boolean;
  readonly preview: string;
  readonly source: 'settings' | 'env' | 'none';
}

export interface PublicConnectorConfig {
  readonly id: string;
  readonly mode: 'live' | 'starter';
  readonly fields: readonly PublicConnectorField[];
  readonly oauth: PublicConnectorOAuth;
}

export interface StoredLibertySettings {
  readonly notifications: { readonly showSensitivePreviews: boolean };
  readonly search: StoredSearchSettings;
  readonly ai: StoredAiSettings;
  readonly persona: PersonaSettings;
  readonly inboxRules: readonly InboxRuleEntry[];
  readonly lockdown: LockdownConfig;
  readonly connectorSecrets: ConnectorSecretMap;
}

export interface PublicSecretField {
  readonly hasApiKey: boolean;
  readonly apiKeyPreview: string;
}

export interface PublicLibertySettings {
  readonly notifications: { readonly showSensitivePreviews: boolean };
  readonly search: StoredSearchSettings;
  readonly ai: {
    readonly provider: AiProviderMode;
    readonly agyAcp: {
      readonly enabled: boolean;
      readonly geminiDir: string;
      readonly model: string;
      readonly thoughtLevel: AgyThoughtLevel;
      readonly autoSwitch: boolean;
      readonly reservePercent: number;
      readonly background: boolean;
      readonly backgroundModel: string;
    };
    readonly anthropic: { readonly model: string } & PublicSecretField;
    readonly gemini: { readonly model: string } & PublicSecretField;
    readonly openaiCompatible: { readonly url: string; readonly model: string } & PublicSecretField;
    readonly openrouter: { readonly titleModel: string } & PublicSecretField;
    readonly systemOne: {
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
    readonly agyModels: readonly AgyModelOption[];
    /** Whether optional model work may start now, which model it would use, and if it is paused, why and what to do. */
    readonly agyBackground: BackgroundReadiness;
    /** Google accounts signed in to agy on this server, the active one included. */
    readonly agyAccounts: readonly AgyAccount[];
    readonly activeBackends: readonly string[];
  };
}

const EFFORT_LOW_HIGH = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
] as const;

const EFFORT_LOW_EXTRA = [
  ...EFFORT_LOW_HIGH,
  { id: 'xhigh', label: 'Extra' },
] as const;

const DEFAULT_AGY_MODELS: readonly AgyModelOption[] = [
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', effortOptions: EFFORT_LOW_EXTRA, defaultEffort: 'high' },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', effortOptions: EFFORT_LOW_HIGH, defaultEffort: 'high' },
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', effortOptions: EFFORT_LOW_EXTRA, defaultEffort: 'high' },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', effortOptions: EFFORT_LOW_HIGH, defaultEffort: 'medium' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', effortOptions: EFFORT_LOW_HIGH, defaultEffort: 'medium' },
  { id: 'gemini-pro-orchestrator-neon', name: 'Orchestrator (Neon)', effortOptions: [] },
  { id: 'gemini-pro-orchestrator', name: 'Orchestrator (Carbon)', effortOptions: [] },
  { id: 'gemini-pro-orchestrator-argon', name: 'Orchestrator (Argon)', effortOptions: [] },
];

export const PERSONA_PRESETS: Readonly<Record<Exclude<PersonaPreset, 'custom'>, { readonly label: string; readonly tone: string; readonly rules: string }>> = {
  cofounder: {
    label: 'Sharp Co-Founder',
    tone: 'Direct, ambitious, candid, zero filler. Speak like a sharp technical co-founder who respects my time and pushes for clean execution.',
    rules: 'Cut pleasantries. Lead with the highest-leverage move. Challenge vague priorities and turn half-thoughts into crisp tasks, ADRs, or specs.',
  },
  socratic: {
    label: 'Rigorous Mentor',
    tone: 'Incisive, patient, and demanding of true understanding. Never let hand-waving slide.',
    rules: 'Ask probing questions before explaining. Force first-principles teach-backs and concrete edge cases before revealing answers.',
  },
  calm: {
    label: 'Calm Strategist',
    tone: 'Steady, grounded, warm, and unhurried. Reduce noise and protect focus.',
    rules: 'Keep choices small and concrete. De-escalate overwhelm into one tiny next step and protect sleep and deep work boundaries.',
  },
  terse: {
    label: 'Executive / Terse',
    tone: 'Ultra-concise, structured, high-density. Bullet points, bold lead-ins, and concrete numbers over long paragraphs.',
    rules: 'Keep answers under 120 words unless drafting a doc or teaching a concept. Prefer tables, lists, and live UI blocks.',
  },
};

const DEFAULT_INBOX_RULES: readonly InboxRuleEntry[] = [
  { id: 'rule-client-now', name: 'Client & VIP direct messages', urgency: 'now', matchType: 'sender_vip', value: 'vip, client', connector: 'all', enabled: true },
  { id: 'rule-mention-now', name: 'Direct @mentions & review pings', urgency: 'now', matchType: 'mentions_me', value: '@me', connector: 'all', enabled: true },
  { id: 'rule-urgent-tags-now', name: 'CI failures, security & urgent alerts', urgency: 'now', matchType: 'tag', value: 'ci_failed, security_alert, priority_urgent, site_down', connector: 'all', enabled: true },
  { id: 'rule-deadline-now', name: 'Deadlines & meetings within 12h', urgency: 'now', matchType: 'deadline_hours', value: '12', connector: 'gcal', enabled: true },
  { id: 'rule-awaiting-soon', name: 'Threads awaiting my reply', urgency: 'soon', matchType: 'awaiting_me', value: 'reply needed', connector: 'all', enabled: true },
  { id: 'rule-bugs-soon', name: 'Production bugs & checkout alerts', urgency: 'soon', matchType: 'keyword', value: 'bug, outage, refund, broken, crash', connector: 'all', enabled: true },
  { id: 'rule-release-fyi', name: 'Release digests & community chatter', urgency: 'fyi', matchType: 'tag', value: 'digest, changelog, general', connector: 'discord', enabled: true },
];

interface ConnectorFieldSpec {
  readonly key: string;
  readonly label: string;
  readonly placeholder: string;
  readonly secret: boolean;
  readonly requiredForLive: boolean;
}

export const CONNECTOR_FIELD_SPECS: Readonly<Record<string, readonly ConnectorFieldSpec[]>> = {
  github: [
    { key: 'GITHUB_TOKEN', label: 'Personal access token', placeholder: 'ghp_… or github_pat_…', secret: true, requiredForLive: true },
    { key: 'GITHUB_WEBHOOK_SECRET', label: 'Webhook secret', placeholder: 'Shared HMAC-SHA256 secret', secret: true, requiredForLive: false },
    { key: 'GITHUB_WRITE_REPOS', label: 'Repositories Liberty may write to', placeholder: 'owner/name, owner/other', secret: false, requiredForLive: false },
  ],
  'zitemaker-crm': [
    { key: 'ZITEMAKER_MCP_URL', label: 'Dashboard MCP URL', placeholder: 'https://dashboard.example.com/mcp', secret: false, requiredForLive: true },
    { key: 'ZITEMAKER_AGENT_KEY', label: 'Agent key', placeholder: 'zk_key_…', secret: true, requiredForLive: true },
  ],
  zitemaker: [
    { key: 'ZITEMAKER_API_URL', label: 'API base URL', placeholder: 'https://api.zitemaker.com', secret: false, requiredForLive: true },
    { key: 'ZITEMAKER_API_KEY', label: 'API key', placeholder: 'zm_live_…', secret: true, requiredForLive: true },
    { key: 'ZITEMAKER_WEBHOOK_SECRET', label: 'Webhook secret', placeholder: 'Shared HMAC-SHA256 secret', secret: true, requiredForLive: false },
  ],
  discord: [
    { key: 'DISCORD_BOT_TOKEN', label: 'Bot token', placeholder: 'MTIz…', secret: true, requiredForLive: true },
    { key: 'DISCORD_CHANNEL_IDS', label: 'Channel IDs', placeholder: '1234567890, 9876543210', secret: false, requiredForLive: false },
    { key: 'DISCORD_USER_ID', label: 'Your Discord user ID', placeholder: 'For @mention detection', secret: false, requiredForLive: false },
    { key: 'DISCORD_WRITE_CHANNEL_IDS', label: 'Channels Liberty may post to', placeholder: '1234567890', secret: false, requiredForLive: false },
  ],
  gmail: [
    { key: 'GMAIL_ACCESS_TOKEN', label: 'OAuth access token', placeholder: 'ya29.…', secret: true, requiredForLive: true },
    { key: 'GMAIL_SEND_TO', label: 'Allowed recipients', placeholder: 'me@example.com, @example.com', secret: false, requiredForLive: false },
  ],
  gcal: [
    { key: 'GCAL_ACCESS_TOKEN', label: 'OAuth access token', placeholder: 'ya29.…', secret: true, requiredForLive: true },
  ],
  mcp: [
    { key: 'MCP_SERVER_URL', label: 'MCP server URL', placeholder: 'https://example.com/mcp', secret: false, requiredForLive: true },
    { key: 'MCP_SERVER_TOKEN', label: 'Bearer token', placeholder: 'Optional', secret: true, requiredForLive: false },
    { key: 'MCP_READ_TOOLS', label: 'Read-only tools', placeholder: 'list_invoices, search_docs', secret: false, requiredForLive: false },
    { key: 'MCP_ALLOWED_TOOLS', label: 'Allowed tools', placeholder: 'create_note, send_update', secret: false, requiredForLive: false },
    { key: 'MCP_DECISION_TOOLS', label: 'Reviewable MCP actions (JSON)', placeholder: '[]', secret: false, requiredForLive: false },
  ],
};

const INTERNAL_CONNECTOR_KEYS = new Set([
  'GITHUB_OAUTH_CLIENT_ID',
  'GITHUB_ACCOUNT',
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'GMAIL_REFRESH_TOKEN',
  'GMAIL_TOKEN_EXPIRES_AT',
  'GMAIL_ACCOUNT',
  'GCAL_REFRESH_TOKEN',
  'GCAL_TOKEN_EXPIRES_AT',
  'GCAL_ACCOUNT',
  'DISCORD_CLIENT_ID',
]);

const KNOWN_CONNECTOR_KEYS = new Set([
  ...Object.values(CONNECTOR_FIELD_SPECS).flatMap((specs) => specs.map((s) => s.key)),
  ...INTERNAL_CONNECTOR_KEYS,
]);

const DEFAULT_LOCKDOWN: LockdownConfig = {
  presets: [
    {
      id: 'focus',
      name: 'Deep Code',
      tagline: 'Blocks social, video, and games. Keeps docs and dev tools open.',
      defaultMinutes: 90,
      domains: ['x.com', 'twitter.com', 'youtube.com', 'reddit.com', 'twitch.tv', 'instagram.com', 'tiktok.com', 'news.ycombinator.com'],
      processes: ['Discord.exe', 'Steam.exe', 'javaw.exe', 'EpicGamesLauncher.exe'],
      allowUrls: ['docs.rs', 'developer.mozilla.org', 'github.com'],
      strict: false,
    },
    {
      id: 'writing',
      name: 'Writing',
      tagline: 'Blocks social, video, and chat.',
      defaultMinutes: 60,
      domains: ['x.com', 'youtube.com', 'reddit.com', 'twitch.tv', 'discord.com', 'slack.com', 'instagram.com'],
      processes: ['Discord.exe', 'Steam.exe', 'Spotify.exe'],
      allowUrls: ['localhost'],
      strict: false,
    },
    {
      id: 'bedtime',
      name: 'Bedtime',
      tagline: 'Blocks entertainment sites overnight.',
      defaultMinutes: 480,
      domains: ['x.com', 'youtube.com', 'reddit.com', 'twitch.tv', 'netflix.com', 'instagram.com', 'tiktok.com', 'discord.com', 'github.com'],
      processes: ['Discord.exe', 'Steam.exe', 'javaw.exe', 'Code.exe'],
      allowUrls: [],
      strict: true,
    },
  ],
  schedules: [
    { id: 'sched-morning', name: 'Morning Deep Build', presetId: 'focus', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], startTime: '09:00', endTime: '12:00', enabled: false },
    { id: 'sched-bedtime', name: 'Sleep Wall', presetId: 'bedtime', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], startTime: '23:30', endTime: '07:00', enabled: false },
  ],
  history: [],
};

function maskKey(key: string): PublicSecretField {
  const trimmed = key.trim();
  if (!trimmed) return { hasApiKey: false, apiKeyPreview: '' };
  const tail = trimmed.length > 4 ? trimmed.slice(-4) : '••••';
  return { hasApiKey: true, apiKeyPreview: `••••${tail}` };
}

function defaultSettings(env: Readonly<Record<string, string | undefined>>): StoredLibertySettings {
  return {
    notifications: { showSensitivePreviews: false },
    search: { searxngUrl: '', overpassUrl: '', tavilyApiKey: '', serperApiKey: '', braveApiKey: '' },
    ai: {
      provider: env['LIBERTY_USE_AGY_ACP'] === '1' ? 'agy_acp' : env['LIBERTY_LLM_URL'] ? 'openai_compatible' : 'auto',
      agyAcp: {
        enabled: true,
        geminiDir: env['LIBERTY_AGY_GEMINI_DIR']?.trim() || '.liberty-acp',
        model: env['LIBERTY_AGY_MODEL']?.trim() || 'gemini-4-neon',
        thoughtLevel: parseThoughtLevel(env['LIBERTY_AGY_THOUGHT_LEVEL'], 'high'),
        autoSwitch: true,
        reservePercent: 25,
        background: true,
        backgroundModel: '',
      },
      anthropic: {
        model: env['LIBERTY_ANTHROPIC_MODEL']?.trim() || 'claude-sonnet-4-20250514',
        apiKey: env['ANTHROPIC_API_KEY']?.trim() || '',
      },
      gemini: {
        model: env['LIBERTY_GEMINI_MODEL']?.trim() || 'gemini-2.5-pro',
        apiKey: env['GEMINI_API_KEY']?.trim() || '',
      },
      openaiCompatible: {
        url: env['LIBERTY_LLM_URL']?.trim() || 'https://api.openai.com/v1',
        model: env['LIBERTY_LLM_MODEL']?.trim() || 'gpt-4.1',
        apiKey: env['LIBERTY_LLM_API_KEY']?.trim() || '',
      },
      openrouter: {
        titleModel: env['LIBERTY_OPENROUTER_TITLE_MODEL']?.trim() || 'openrouter/free',
        apiKey: env['OPENROUTER_API_KEY']?.trim() || '',
      },
      systemOne: {
        provider: isSystemOneProvider(env['LIBERTY_SYSTEM_ONE_PROVIDER']?.trim())
          ? (env['LIBERTY_SYSTEM_ONE_PROVIDER']!.trim() as SystemOneProvider)
          : 'heuristic',
        jevUrl: env['LIBERTY_JEV_URL']?.trim() || '',
        jevApiKey: env['LIBERTY_JEV_API_KEY']?.trim() || '',
        jevModel: env['LIBERTY_JEV_MODEL']?.trim() || 'typesafe/jev-nano',
        timeoutMs: Number.isFinite(Number(env['LIBERTY_SYSTEM_ONE_TIMEOUT_MS']))
          ? Math.max(250, Math.min(15_000, Number(env['LIBERTY_SYSTEM_ONE_TIMEOUT_MS'])))
          : 2_500,
      },
    },
    persona: {
      preset: 'cofounder',
      tone: PERSONA_PRESETS.cofounder.tone,
      rules: PERSONA_PRESETS.cofounder.rules,
      userProfile: '',
      autoMemory: true,
      roomInstructions: {
        today: 'Keep me locked onto at most 3 real needle-movers. Split brain-dumps cleanly into tasks and micro-tasks.',
        space: 'Think like a staff architect and product co-founder: crisp specs, explicit trade-offs in Decisions, and shippable milestones.',
        learn: 'Be a rigorous Socratic tutor. Never hand me the answer before I attempt an explanation. Drill edge cases and demand proof of mastery.',
        inbox: 'Separate real urgency from noise ruthlessly. Summarize external cards objectively and draft crisp responses only when asked.',
        lockdown: 'Hold the boundary cleanly without lecturing. Offer crisp duration presets and protect sleep.',
      },
    },
    inboxRules: DEFAULT_INBOX_RULES,
    lockdown: DEFAULT_LOCKDOWN,
    connectorSecrets: {},
  };
}

export interface SettingsStore {
  get(): StoredLibertySettings;
  publicView(): PublicLibertySettings;
  systemOneConfig(): SystemOneConfig;
  updateSettings(patch: unknown): PublicLibertySettings;
  getInboxRules(): readonly InboxRuleEntry[];
  setInboxRules(rules: readonly InboxRuleEntry[]): readonly InboxRuleEntry[];
  getLockdownConfig(): LockdownConfig;
  setLockdownConfig(config: Partial<LockdownConfig>): LockdownConfig;
  appendLockHistory(entry: Omit<LockdownHistoryEntry, 'id'>): void;
  clearLockHistory(): void;
  /** Reconciles open/expired locks against active history rows so early gauntlet releases record `broken_out`. */
  reconcileLockHistory(status: LockdownStatus, nowIso: string): boolean;
  recordLockBreakout(nowIso: string, why?: string): void;
  getConnectorSecret(name: string): string;
  hasLiveConnectorSecret(connectorId: string): boolean;
  publicConnectorsConfig(): readonly PublicConnectorConfig[];
  updateConnectorSecrets(patch: unknown): readonly PublicConnectorConfig[];
  backends(): NonEmpty<ModelBackend>;
  backendNames(): readonly string[];
  /** Quarantined tool-less summarizer wired to the configured AI provider, with deterministic local fallback. */
  mirrorSummarizer(): QuarantinedSummarizer;
  personaPrompt(room?: string): string;
  /** Signed-in agy accounts, the active one first. */
  agyAccounts(): readonly AgyAccount[];
  /** Makes a signed-in account the one Liber answers with. */
  useAgyAccount(geminiDir: string): PublicLibertySettings;
  /** Signs an account out of this server by deleting its profile folder. The active one can't be removed. */
  removeAgyAccount(geminiDir: string): PublicLibertySettings;
  /** Quota left on each account, by profile folder; null where agy couldn't say. Cached for two minutes. */
  agyUsage(force?: boolean): Promise<Readonly<Record<string, readonly AgyQuotaGroup[] | null>>>;
  /** The models agy offers on this machine: its own list once it has given one, the known list before that. */
  agyModels(): readonly AgyModelOption[];
  agyBin(): string | null;
  testBackend(): Promise<{
    readonly ok: boolean;
    readonly provider: string;
    readonly latencyMs: number;
    readonly message: string;
    readonly availableModels?: readonly AgyModelOption[];
  }>;
}

function parseThoughtLevel(raw: unknown, fallback: AgyThoughtLevel): AgyThoughtLevel {
  if (raw === '') return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^[a-z0-9_-]{1,24}$/i.test(trimmed)) return trimmed;
  }
  return fallback;
}

const GEMINI_OPENAI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const percent = (v: unknown, fallback: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100 ? v : fallback;

export function mergeDiscoveredAgyModels(
  prev: readonly AgyModelOption[],
  incoming: readonly AgyModelOption[],
): readonly AgyModelOption[] {
  if (incoming.length === 0) return prev;
  const byId = new Map(prev.map((m) => [m.id, m]));
  return incoming.map((m) => {
    const old = byId.get(m.id);
    if (!old) return m;
    return {
      ...m,
      ...(m.effortOptions !== undefined
        ? { effortOptions: m.effortOptions }
        : old.effortOptions !== undefined
          ? { effortOptions: old.effortOptions }
          : {}),
      ...(m.defaultEffort
        ? { defaultEffort: m.defaultEffort }
        : old.defaultEffort
          ? { defaultEffort: old.defaultEffort }
          : {}),
    };
  });
}

export function createSettingsStore(options: { readonly filePath?: string; readonly env?: Readonly<Record<string, string | undefined>> } = {}): SettingsStore {
  const env = options.env ?? process.env;
  const filePath = options.filePath;
  let state: StoredLibertySettings = defaultSettings(env);

  if (filePath && existsSync(filePath)) {
    try {
      const disk = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<StoredLibertySettings>;
      if (isRecord(disk)) {
        state = mergeStored(state, disk);
      }
    } catch {
      // Corrupt or unreadable settings file falls back cleanly to defaults.
    }
  }

  let cachedBackends: NonEmpty<ModelBackend> | null = null;
  let cachedNames: readonly string[] = ['local companion'];
  // One warm agy backend per account, made the first time that account answers.
  let warmAgyBin: string | null = null;
  const warmAgy = new Map<string, ModelBackend>();
  let usageCache: { readonly at: number; readonly usage: Readonly<Record<string, readonly AgyQuotaGroup[] | null>> } | null = null;
  let discoveredAgyModels: readonly AgyModelOption[] = DEFAULT_AGY_MODELS;

  const persist = () => {
    if (!filePath) return;
    try {
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
    } catch {
      // Best-effort persistence on disk.
    }
  };

  const agyInfo = () => {
    const agyBin = findAgyBin(env);
    const geminiDir = state.ai.agyAcp.geminiDir.trim() || DEFAULT_PROFILE;
    const absGeminiDir = resolveAgyGeminiDir(geminiDir);
    const authReady = agyBin !== null && existsSync(absGeminiDir);
    return { agyInstalled: agyBin !== null, agyBin, agyAuthReady: authReady, geminiDir, absGeminiDir };
  };

  const rebuildBackends = (): NonEmpty<ModelBackend> => {
    const chain: ModelBackend[] = [];
    const names: string[] = [];
    const agy = agyInfo();
    const { ai } = state;

    const wantsAgy = (ai.provider === 'auto' || ai.provider === 'agy_acp') && ai.agyAcp.enabled && agy.agyBin !== null;
    if (!wantsAgy || warmAgyBin !== agy.agyBin) {
      for (const stale of warmAgy.values()) void stale.dispose?.().catch(() => undefined);
      warmAgy.clear();
      warmAgyBin = wantsAgy ? agy.agyBin : null;
    }

    const pushAgy = () => {
      const agyBin = agy.agyBin;
      if (!ai.agyAcp.enabled || !agyBin) return;
      const backendFor = (geminiDir: string): ModelBackend => {
        let backend = warmAgy.get(geminiDir);
        if (!backend) {
          backend = createAgyAcpBackend({
            agyBin,
            geminiDir,
            getConfig: () => ({ model: state.ai.agyAcp.model, thoughtLevel: state.ai.agyAcp.thoughtLevel }),
            onModelsDiscovered: (models) => {
              if (models.length > 0) discoveredAgyModels = mergeDiscoveredAgyModels(discoveredAgyModels, models);
            },
            skipAuthCheck: env['LIBERTY_AGY_SKIP_AUTH_CHECK'] === '1',
          });
          warmAgy.set(geminiDir, backend);
        }
        return backend;
      };
      chain.push(
        createSwitchingBackend({
          order: () => {
            const active = state.ai.agyAcp.geminiDir.trim() || DEFAULT_PROFILE;
            if (!state.ai.agyAcp.autoSwitch) return [active];
            return [active, ...listAgyAccounts(active).filter((a) => a.signedIn && a.geminiDir !== active).map((a) => a.geminiDir)];
          },
          backendFor,
          onSwitch: (from, to) => {
            state = { ...state, ai: { ...state.ai, agyAcp: { ...state.ai.agyAcp, geminiDir: to } } };
            usageCache = null;
            persist();
            rebuildBackends();
            const spent = warmAgy.get(from);
            warmAgy.delete(from);
            void spent?.dispose?.().catch(() => undefined);
            process.stdout.write(`[liberty] agy account ${from} is out of quota; switched to ${to}\n`);
          },
        }),
      );
      const label = ai.agyAcp.model.trim() || 'default';
      const who = agy.agyAuthReady ? (listAgyAccounts(agy.geminiDir).find((a) => a.geminiDir === agy.geminiDir)?.email ?? agy.geminiDir) : 'login needed';
      names.push(`agy acp · ${label} (${who})`);
    };
    const pushAnthropic = () => {
      if (ai.anthropic.apiKey.trim() && ai.anthropic.model.trim()) {
        chain.push(createAnthropicBackend({ apiKey: ai.anthropic.apiKey.trim(), model: ai.anthropic.model.trim() }));
        names.push(`Anthropic · ${ai.anthropic.model.trim()}`);
      }
    };
    const pushGemini = () => {
      if (ai.gemini.apiKey.trim() && ai.gemini.model.trim()) {
        chain.push(createOpenAICompatibleBackend({ url: GEMINI_OPENAI_URL, model: ai.gemini.model.trim(), apiKey: ai.gemini.apiKey.trim() }));
        names.push(`Gemini · ${ai.gemini.model.trim()}`);
      }
    };
    const pushOpenAi = () => {
      if (ai.openaiCompatible.url.trim() && ai.openaiCompatible.model.trim()) {
        const hasKey = ai.openaiCompatible.apiKey.trim() !== '';
        const isLocalEndpoint = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\b/i.test(ai.openaiCompatible.url.trim());
        if (hasKey || isLocalEndpoint) {
          chain.push(
            createOpenAICompatibleBackend({
              url: ai.openaiCompatible.url.trim(),
              model: ai.openaiCompatible.model.trim(),
              ...(hasKey ? { apiKey: ai.openaiCompatible.apiKey.trim() } : {}),
            }),
          );
          names.push(`${ai.openaiCompatible.model.trim()} (${new URL(ai.openaiCompatible.url.trim()).host})`);
        }
      }
    };

    switch (ai.provider) {
      case 'agy_acp':
        pushAgy();
        break;
      case 'anthropic':
        pushAnthropic();
        break;
      case 'gemini':
        pushGemini();
        break;
      case 'openai_compatible':
        pushOpenAi();
        break;
      case 'local':
        break;
      case 'auto':
      default:
        pushAgy();
        pushAnthropic();
        pushGemini();
        pushOpenAi();
        break;
    }

    // Only use the deterministic offline companion when the user explicitly selected `local`
    // or has zero real AI providers configured — never silently swallow real provider errors.
    if (ai.provider === 'local' || chain.length === 0) {
      chain.push(createLocalCompanionBackend());
      names.push('local companion');
    }
    cachedBackends = chain as [ModelBackend, ...ModelBackend[]];
    cachedNames = names;
    return cachedBackends;
  };

  rebuildBackends();

  const initialAgy = agyInfo();
  if (
    initialAgy.agyAuthReady &&
    initialAgy.agyBin &&
    !env['VITEST'] &&
    env['NODE_ENV'] !== 'test' &&
    env['LIBERTY_AGY_AUTO_PROBE'] !== '0'
  ) {
    void probeAgyAcp({ agyBin: initialAgy.agyBin, geminiDir: initialAgy.geminiDir })
      .then((probe) => {
        if (probe.ok && probe.availableModels && probe.availableModels.length > 0) {
          discoveredAgyModels = mergeDiscoveredAgyModels(discoveredAgyModels, probe.availableModels);
        }
      })
      .catch(() => undefined);
  }

  const search = (): StoredSearchSettings => ({
    searxngUrl: state.search.searxngUrl || env.LIBERTY_SEARXNG_URL?.trim() || '',
    overpassUrl: state.search.overpassUrl || env.LIBERTY_OVERPASS_URL?.trim() || '',
    tavilyApiKey: state.search.tavilyApiKey || env.LIBERTY_TAVILY_API_KEY?.trim() || '',
    serperApiKey: state.search.serperApiKey || env.LIBERTY_SERPER_API_KEY?.trim() || '',
    braveApiKey: state.search.braveApiKey || env.LIBERTY_BRAVE_SEARCH_KEY?.trim() || '',
  });
  const publicView = (): PublicLibertySettings => {
    const agy = agyInfo();
    return {
      ai: {
        provider: state.ai.provider,
        agyAcp: { ...state.ai.agyAcp },
        anthropic: { model: state.ai.anthropic.model, ...maskKey(state.ai.anthropic.apiKey) },
        gemini: { model: state.ai.gemini.model, ...maskKey(state.ai.gemini.apiKey) },
        openaiCompatible: { url: state.ai.openaiCompatible.url, model: state.ai.openaiCompatible.model, ...maskKey(state.ai.openaiCompatible.apiKey) },
        openrouter: { titleModel: state.ai.openrouter.titleModel, ...maskKey(state.ai.openrouter.apiKey) },
        systemOne: (() => {
          const s1 = state.ai.systemOne ?? {
            provider: 'heuristic' as SystemOneProvider,
            jevUrl: '',
            jevApiKey: '',
            jevModel: 'typesafe/jev-nano',
            timeoutMs: 2_500,
          };
          return {
            provider: s1.provider,
            jevUrl: s1.jevUrl,
            jevModel: s1.jevModel,
            timeoutMs: s1.timeoutMs,
            ...maskKey(s1.jevApiKey),
          };
        })(),
      },
      search: {
        searxngUrl: search().searxngUrl, overpassUrl: search().overpassUrl,
        tavilyApiKey: maskKey(search().tavilyApiKey).apiKeyPreview,
        serperApiKey: maskKey(search().serperApiKey).apiKeyPreview,
        braveApiKey: maskKey(search().braveApiKey).apiKeyPreview,
      },
      notifications: state.notifications,
      persona: state.persona,
      environment: {
        agyInstalled: agy.agyInstalled,
        agyBin: agy.agyBin,
        agyAuthReady: agy.agyAuthReady,
        agyModels: discoveredAgyModels,
        agyBackground: backgroundReadiness({
          enabled: state.ai.agyAcp.background,
          agyFirst: (cachedBackends ?? rebuildBackends())[0].id === 'pc_agy_acp',
          chatModel: state.ai.agyAcp.model,
          backgroundModel: state.ai.agyAcp.backgroundModel,
          reservePercent: state.ai.agyAcp.reservePercent,
          models: discoveredAgyModels,
          // Only what the last reading said: this view never starts agy.
          usage: usageCache?.usage[agy.geminiDir],
        }),
        agyAccounts: listAgyAccounts(agy.geminiDir),
        activeBackends: cachedNames,
      },
    };
  };

  return {
    get: () => ({ ...state, search: search() }),
    publicView,
    systemOneConfig: () =>
      state.ai.systemOne ?? {
        provider: 'heuristic',
        jevUrl: '',
        jevApiKey: '',
        jevModel: 'typesafe/jev-nano',
        timeoutMs: 2_500,
      },
    updateSettings(patch: unknown) {
      if (!isRecord(patch)) throw new TypeError('settings patch must be an object');
      let nextAi = state.ai;
      if (isRecord(patch['ai'])) {
        const ai = patch['ai'];
        const rawProvider = ai['provider'];
        const provider: AiProviderMode =
          rawProvider === 'auto' ||
          rawProvider === 'agy_acp' ||
          rawProvider === 'anthropic' ||
          rawProvider === 'gemini' ||
          rawProvider === 'openai_compatible' ||
          rawProvider === 'local'
            ? rawProvider
            : nextAi.provider;

        const nextAgy = isRecord(ai['agyAcp'])
          ? {
              enabled: bool(ai['agyAcp']['enabled'], nextAi.agyAcp.enabled),
              geminiDir: text(ai['agyAcp']['geminiDir'], nextAi.agyAcp.geminiDir).trim() || '.liberty-acp',
              model: text(ai['agyAcp']['model'], nextAi.agyAcp.model).trim() || nextAi.agyAcp.model,
              thoughtLevel: parseThoughtLevel(ai['agyAcp']['thoughtLevel'], nextAi.agyAcp.thoughtLevel),
              autoSwitch: bool(ai['agyAcp']['autoSwitch'], nextAi.agyAcp.autoSwitch),
              reservePercent: percent(ai['agyAcp']['reservePercent'], nextAi.agyAcp.reservePercent),
              background: bool(ai['agyAcp']['background'], nextAi.agyAcp.background),
              // Empty is a real answer: it clears the choice, so unattended work uses the chat model again.
              backgroundModel: text(ai['agyAcp']['backgroundModel'], nextAi.agyAcp.backgroundModel).trim().slice(0, 120),
            }
          : nextAi.agyAcp;

        const updateKey = (raw: unknown, current: string) => {
          if (raw === undefined) return current;
          if (typeof raw !== 'string') return current;
          if (raw.startsWith('••••')) return current;
          return raw.trim();
        };

        const nextAnthropic = isRecord(ai['anthropic'])
          ? {
              model: text(ai['anthropic']['model'], nextAi.anthropic.model).trim() || nextAi.anthropic.model,
              apiKey: updateKey(ai['anthropic']['apiKey'], nextAi.anthropic.apiKey),
            }
          : nextAi.anthropic;

        const nextGemini = isRecord(ai['gemini'])
          ? {
              model: text(ai['gemini']['model'], nextAi.gemini.model).trim() || nextAi.gemini.model,
              apiKey: updateKey(ai['gemini']['apiKey'], nextAi.gemini.apiKey),
            }
          : nextAi.gemini;

        const nextOpenAi = isRecord(ai['openaiCompatible'])
          ? {
              url: text(ai['openaiCompatible']['url'], nextAi.openaiCompatible.url).trim() || nextAi.openaiCompatible.url,
              model: text(ai['openaiCompatible']['model'], nextAi.openaiCompatible.model).trim() || nextAi.openaiCompatible.model,
              apiKey: updateKey(ai['openaiCompatible']['apiKey'], nextAi.openaiCompatible.apiKey),
            }
          : nextAi.openaiCompatible;

        const nextOpenRouter = isRecord(ai['openrouter'])
          ? {
              titleModel: text(ai['openrouter']['titleModel'], nextAi.openrouter.titleModel).trim().slice(0, 120) || 'openrouter/free',
              apiKey: updateKey(ai['openrouter']['apiKey'], nextAi.openrouter.apiKey),
            }
          : nextAi.openrouter;

        const currentSysOne = nextAi.systemOne ?? {
          provider: 'heuristic' as SystemOneProvider,
          jevUrl: '',
          jevApiKey: '',
          jevModel: 'typesafe/jev-nano',
          timeoutMs: 2_500,
        };
        const nextSystemOne = isRecord(ai['systemOne'])
          ? {
              provider: isSystemOneProvider(ai['systemOne']['provider']) ? ai['systemOne']['provider'] : currentSysOne.provider,
              jevUrl: text(ai['systemOne']['jevUrl'], currentSysOne.jevUrl).trim().slice(0, 500),
              jevApiKey: updateKey(ai['systemOne']['jevApiKey'], currentSysOne.jevApiKey),
              jevModel: text(ai['systemOne']['jevModel'], currentSysOne.jevModel).trim().slice(0, 120) || currentSysOne.jevModel,
              timeoutMs:
                typeof ai['systemOne']['timeoutMs'] === 'number' && Number.isFinite(ai['systemOne']['timeoutMs'])
                  ? Math.max(250, Math.min(15_000, Math.round(ai['systemOne']['timeoutMs'])))
                  : currentSysOne.timeoutMs,
            }
          : currentSysOne;

        nextAi = {
          provider,
          agyAcp: nextAgy,
          anthropic: nextAnthropic,
          gemini: nextGemini,
          openaiCompatible: nextOpenAi,
          openrouter: nextOpenRouter,
          systemOne: nextSystemOne,
        };
      }

      let nextPersona = state.persona;
      if (isRecord(patch['persona'])) {
        const p = patch['persona'];
        const rawPreset = p['preset'];
        const preset: PersonaPreset =
          rawPreset === 'cofounder' || rawPreset === 'socratic' || rawPreset === 'calm' || rawPreset === 'terse' || rawPreset === 'custom'
            ? rawPreset
            : nextPersona.preset;
        const ri = isRecord(p['roomInstructions']) ? p['roomInstructions'] : {};
        nextPersona = {
          preset,
          tone: text(p['tone'], nextPersona.tone),
          rules: text(p['rules'], nextPersona.rules),
          userProfile: text(p['userProfile'], nextPersona.userProfile),
          autoMemory: bool(p['autoMemory'], nextPersona.autoMemory),
          roomInstructions: {
            today: text(ri['today'], nextPersona.roomInstructions.today),
            space: text(ri['space'], nextPersona.roomInstructions.space),
            learn: text(ri['learn'], nextPersona.roomInstructions.learn),
            inbox: text(ri['inbox'], nextPersona.roomInstructions.inbox),
            lockdown: text(ri['lockdown'], nextPersona.roomInstructions.lockdown),
          },
        };
      }

      const nextSearch = { ...state.search };
      if (isRecord(patch.search)) {
        for (const key of Object.keys(nextSearch) as (keyof StoredSearchSettings)[]) {
          const value = patch.search[key];
          if (value === null) nextSearch[key] = '';
          if (typeof value !== 'string' || value.trim().startsWith('••••')) continue;
          const clean = value.trim();
          if (key.endsWith('ApiKey') && !clean) continue;
          if (key.endsWith('Url') && clean) {
            const url = new URL(clean);
            if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new TypeError('Invalid search endpoint');
          }
          nextSearch[key] = clean;
        }
      }
      const notifications = isRecord(patch.notifications) && typeof patch.notifications.showSensitivePreviews === 'boolean'
        ? { showSensitivePreviews: patch.notifications.showSensitivePreviews } : state.notifications;
      state = { ...state, notifications, ai: nextAi, persona: nextPersona, search: nextSearch };
      rebuildBackends();
      persist();
      return publicView();
    },

    getInboxRules: () => state.inboxRules,
    setInboxRules(rules) {
      state = { ...state, inboxRules: [...rules] };
      persist();
      return state.inboxRules;
    },

    getLockdownConfig: () => state.lockdown,
    setLockdownConfig(patch) {
      state = {
        ...state,
        lockdown: {
          presets: patch.presets ? [...patch.presets] : state.lockdown.presets,
          schedules: patch.schedules ? [...patch.schedules] : state.lockdown.schedules,
          history: patch.history ? [...patch.history] : state.lockdown.history,
        },
      };
      persist();
      return state.lockdown;
    },

    appendLockHistory(entry) {
      const next: LockdownHistoryEntry = { ...entry, id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
      state = {
        ...state,
        lockdown: {
          ...state.lockdown,
          history: [next, ...state.lockdown.history].slice(0, 40),
        },
      };
      persist();
    },

    clearLockHistory() {
      state = {
        ...state,
        lockdown: {
          ...state.lockdown,
          history: [],
        },
      };
      persist();
    },

    reconcileLockHistory(status, nowIso) {
      const nowMs = Date.parse(nowIso);
      if (!Number.isFinite(nowMs)) return false;
      let changed = false;
      const nextHistory = state.lockdown.history.map((entry): LockdownHistoryEntry => {
        if (entry.outcome !== 'active') return entry;
        const untilMs = Date.parse(entry.until);
        if (!Number.isFinite(untilMs)) return entry;
        if (untilMs <= nowMs) {
          changed = true;
          return { ...entry, outcome: 'completed', endedAt: entry.until };
        }
        // If the active lock was open before its scheduled end time (>60s early), it was broken out early via gauntlet/break-glass.
        if (status.lock.state === 'open' && untilMs - nowMs > 60_000) {
          changed = true;
          const elapsedMins = Math.max(1, Math.round((nowMs - Date.parse(entry.startedAt)) / 60_000));
          return {
            ...entry,
            outcome: 'broken_out',
            endedAt: nowIso,
            minutes: Number.isFinite(elapsedMins) ? Math.min(entry.minutes, elapsedMins) : entry.minutes,
          };
        }
        return entry;
      });
      if (changed) {
        state = { ...state, lockdown: { ...state.lockdown, history: nextHistory } };
        persist();
      }
      return changed;
    },

    recordLockBreakout(nowIso, why) {
      const nowMs = Date.parse(nowIso);
      let updated = false;
      const nextHistory = state.lockdown.history.map((entry): LockdownHistoryEntry => {
        if (!updated && entry.outcome === 'active') {
          updated = true;
          const startedMs = Date.parse(entry.startedAt);
          const elapsedMins = Number.isFinite(startedMs) && Number.isFinite(nowMs) ? Math.max(1, Math.round((nowMs - startedMs) / 60_000)) : entry.minutes;
          return {
            ...entry,
            outcome: 'broken_out',
            endedAt: nowIso,
            minutes: Math.min(entry.minutes, elapsedMins),
            ...(why ? { why: `${entry.why} (${why})` } : {}),
          };
        }
        return entry;
      });
      if (updated) {
        state = { ...state, lockdown: { ...state.lockdown, history: nextHistory } };
        persist();
      }
    },

    getConnectorSecret(name) {
      const stored = state.connectorSecrets[name]?.trim();
      if (stored) return stored;
      return env[name]?.trim() ?? '';
    },

    hasLiveConnectorSecret(connectorId) {
      const readSecret = (key: string) => state.connectorSecrets[key]?.trim() || env[key]?.trim() || '';
      if (connectorId === 'gmail' && readSecret('GMAIL_REFRESH_TOKEN') && readSecret('GOOGLE_OAUTH_CLIENT_ID')) {
        return true;
      }
      if (connectorId === 'gcal' && readSecret('GCAL_REFRESH_TOKEN') && readSecret('GOOGLE_OAUTH_CLIENT_ID')) {
        return true;
      }
      const specs = CONNECTOR_FIELD_SPECS[connectorId] ?? [];
      const required = specs.filter((s) => s.requiredForLive);
      if (required.length === 0) return false;
      return required.every((s) => Boolean(readSecret(s.key)));
    },

    publicConnectorsConfig() {
      const readSecret = (key: string) => state.connectorSecrets[key]?.trim() || env[key]?.trim() || '';
      const oauthOf = (id: string): PublicConnectorOAuth => {
        if (id === 'github') {
          const clientId = readSecret('GITHUB_OAUTH_CLIENT_ID');
          return {
            flow: 'github_device',
            ready: clientId !== '',
            clientId,
            hasClientSecret: false,
            hasRefreshToken: false,
            expiresAt: null,
            account: readSecret('GITHUB_ACCOUNT') || null,
          };
        }
        if (id === 'gmail' || id === 'gcal') {
          const clientId = readSecret('GOOGLE_OAUTH_CLIENT_ID');
          const prefix = id === 'gmail' ? 'GMAIL_' : 'GCAL_';
          return {
            flow: 'google_pkce',
            ready: clientId !== '',
            clientId,
            hasClientSecret: readSecret('GOOGLE_OAUTH_CLIENT_SECRET') !== '',
            hasRefreshToken: readSecret(`${prefix}REFRESH_TOKEN`) !== '',
            expiresAt: readSecret(`${prefix}TOKEN_EXPIRES_AT`) || null,
            account: readSecret(`${prefix}ACCOUNT`) || null,
            callbackPath: '/api/v1/connectors/oauth/callback',
          };
        }
        if (id === 'discord') {
          const clientId = readSecret('DISCORD_CLIENT_ID');
          return {
            flow: 'discord_bot',
            ready: clientId !== '',
            clientId,
            hasClientSecret: false,
            hasRefreshToken: false,
            expiresAt: null,
            account: null,
          };
        }
        return {
          flow: 'manual',
          ready: true,
          clientId: '',
          hasClientSecret: false,
          hasRefreshToken: false,
          expiresAt: null,
          account: null,
        };
      };

      const buildList = (): readonly PublicConnectorConfig[] =>
        Object.entries(CONNECTOR_FIELD_SPECS).map(([id, specs]): PublicConnectorConfig => {
          const fields = specs.map((spec) => {
            const fromSettings = state.connectorSecrets[spec.key]?.trim() ?? '';
            const fromEnv = env[spec.key]?.trim() ?? '';
            const effective = fromSettings || fromEnv;
            const source: 'settings' | 'env' | 'none' = fromSettings ? 'settings' : fromEnv ? 'env' : 'none';
            const masked = spec.secret ? maskKey(effective) : { hasApiKey: effective !== '', apiKeyPreview: effective };
            return {
              key: spec.key,
              label: spec.label,
              placeholder: spec.placeholder,
              secret: spec.secret,
              requiredForLive: spec.requiredForLive,
              value: spec.secret ? '' : effective,
              hasValue: masked.hasApiKey,
              preview: masked.apiKeyPreview,
              source,
            };
          });
          const required = fields.filter((f) => f.requiredForLive);
          const oauth = oauthOf(id);
          const liveByRefresh = oauth.flow === 'google_pkce' && oauth.hasRefreshToken && oauth.ready;
          const mode: 'live' | 'starter' = liveByRefresh || (required.length > 0 && required.every((f) => f.hasValue)) ? 'live' : 'starter';
          return { id, mode, fields, oauth };
        });

      return buildList();
    },

    updateConnectorSecrets(patch) {
      if (!isRecord(patch)) throw new TypeError('connector secrets patch must be an object');
      const next: Record<string, string> = { ...state.connectorSecrets };
      const applyRecord = (rec: Record<string, unknown>) => {
        for (const [k, raw] of Object.entries(rec)) {
          if (!KNOWN_CONNECTOR_KEYS.has(k) || typeof raw !== 'string') continue;
          if (raw.startsWith('••••')) continue;
          const trimmed = raw.trim();
          if (trimmed === '') delete next[k];
          else next[k] = trimmed;
        }
      };

      if (isRecord(patch['values'])) {
        applyRecord(patch['values']);
      } else if (isRecord(patch['connectors'])) {
        for (const value of Object.values(patch['connectors'])) {
          if (isRecord(value)) applyRecord(value);
        }
      } else {
        applyRecord(patch);
      }

      state = { ...state, connectorSecrets: next };
      persist();
      return this.publicConnectorsConfig();
    },

    backends: () => cachedBackends ?? rebuildBackends(),
    backendNames: () => cachedNames,

    mirrorSummarizer() {
      const local = createLocalSummarizer();
      return createDynamicSummarizer(() => {
        const { ai } = state;
        const pickAnthropic = () =>
          ai.anthropic.apiKey.trim() && ai.anthropic.model.trim()
            ? createAnthropicSummarizer({ apiKey: ai.anthropic.apiKey.trim(), model: ai.anthropic.model.trim() })
            : null;
        const pickGemini = () =>
          ai.gemini.apiKey.trim() && ai.gemini.model.trim()
            ? createOpenAISummarizer({ url: GEMINI_OPENAI_URL, model: ai.gemini.model.trim(), apiKey: ai.gemini.apiKey.trim() })
            : null;
        const pickOpenAi = () => {
          const url = ai.openaiCompatible.url.trim();
          const model = ai.openaiCompatible.model.trim();
          const apiKey = ai.openaiCompatible.apiKey.trim();
          const isLocal = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\b/i.test(url);
          if (!url || !model || (!apiKey && !isLocal)) return null;
          return createOpenAISummarizer({ url, model, ...(apiKey ? { apiKey } : {}) });
        };

        switch (ai.provider) {
          case 'anthropic':
            return pickAnthropic() ?? local;
          case 'gemini':
            return pickGemini() ?? local;
          case 'openai_compatible':
            return pickOpenAi() ?? local;
          case 'local':
          case 'agy_acp':
            return local;
          case 'auto':
          default:
            return pickAnthropic() ?? pickGemini() ?? pickOpenAi() ?? local;
        }
      }, local);
    },

    personaPrompt(room?: string): string {
      const { persona } = state;
      const lines: string[] = [];
      if (persona.userProfile.trim()) lines.push(`About me: ${persona.userProfile.trim()}`);
      if (persona.tone.trim()) lines.push(`Preferred tone: ${persona.tone.trim()}`);
      if (persona.rules.trim()) lines.push(`Personal rules: ${persona.rules.trim()}`);
      const roomKey = room === 'today' || room === 'space' || room === 'learn' || room === 'inbox' || room === 'lockdown' ? room : null;
      if (roomKey && persona.roomInstructions[roomKey].trim()) {
        lines.push(`For the ${roomKey} room specifically: ${persona.roomInstructions[roomKey].trim()}`);
      }
      return lines.join('\n');
    },

    agyAccounts() {
      const active = agyInfo().geminiDir;
      const all = listAgyAccounts(active);
      return [...all.filter((a) => a.geminiDir === active), ...all.filter((a) => a.geminiDir !== active)];
    },

    useAgyAccount(geminiDir) {
      const account = listAgyAccounts(agyInfo().geminiDir).find((a) => a.geminiDir === geminiDir);
      if (!account?.signedIn) throw new TypeError(`no signed-in agy account at ${geminiDir}`);
      state = { ...state, ai: { ...state.ai, agyAcp: { ...state.ai.agyAcp, geminiDir } } };
      rebuildBackends();
      persist();
      return publicView();
    },

    removeAgyAccount(geminiDir) {
      if (!isLibertyProfile(geminiDir)) throw new TypeError('not a Liberty agy profile');
      if (geminiDir === agyInfo().geminiDir) throw new TypeError('switch to another account before removing this one');
      const backend = warmAgy.get(geminiDir);
      warmAgy.delete(geminiDir);
      void backend?.dispose?.().catch(() => undefined);
      rmSync(resolveAgyGeminiDir(geminiDir), { recursive: true, force: true });
      usageCache = null;
      return publicView();
    },

    async agyUsage(force = false) {
      if (!force && usageCache && Date.now() - usageCache.at < 120_000) return usageCache.usage;
      const agyBin = agyInfo().agyBin;
      const accounts = listAgyAccounts(agyInfo().geminiDir);
      const entries = await Promise.all(
        accounts.map(async (a) => [a.geminiDir, agyBin && a.signedIn ? await fetchAgyUsage(agyBin, a.geminiDir) : null] as const),
      );
      const usage = Object.fromEntries(entries);
      usageCache = { at: Date.now(), usage };
      return usage;
    },

    agyModels: () => discoveredAgyModels,

    agyBin: () => agyInfo().agyBin,

    async testBackend() {
      const started = Date.now();
      const active = (cachedBackends ?? rebuildBackends())[0];
      const name = cachedNames[0] ?? 'local companion';
      const agy = agyInfo();
      if (name.startsWith('agy acp')) {
        if (!agy.agyInstalled || !agy.agyBin) {
          return { ok: false, provider: name, latencyMs: Date.now() - started, message: 'agy was not found. Install it on PATH or set LIBERTY_AGY_BIN.' };
        }
        const probe = await probeAgyAcp({ agyBin: agy.agyBin, geminiDir: agy.geminiDir });
        if (probe.availableModels && probe.availableModels.length > 0) {
          discoveredAgyModels = mergeDiscoveredAgyModels(discoveredAgyModels, probe.availableModels);
        }
        return {
          ok: probe.ok,
          provider: name,
          latencyMs: probe.latencyMs,
          message: probe.message,
          ...(probe.availableModels ? { availableModels: probe.availableModels } : {}),
        };
      }
      const ok = await active.available().catch(() => false);
      return {
        ok,
        provider: name,
        latencyMs: Date.now() - started,
        message: ok ? `${name} is configured and ready to answer.` : `${name} is unavailable — check your API key or endpoint URL.`,
      };
    },
  };
}

function mergeStored(base: StoredLibertySettings, disk: Partial<StoredLibertySettings>): StoredLibertySettings {
  return {
    notifications: { showSensitivePreviews: disk.notifications?.showSensitivePreviews === true },
    search: { ...base.search, ...disk.search },
    ai: {
      provider: disk.ai?.provider ?? base.ai.provider,
      agyAcp: { ...base.ai.agyAcp, ...disk.ai?.agyAcp },
      anthropic: { ...base.ai.anthropic, ...disk.ai?.anthropic },
      gemini: { ...base.ai.gemini, ...disk.ai?.gemini },
      openaiCompatible: { ...base.ai.openaiCompatible, ...disk.ai?.openaiCompatible },
      openrouter: { ...base.ai.openrouter, ...disk.ai?.openrouter },
      systemOne: {
        provider: disk.ai?.systemOne?.provider ?? base.ai.systemOne?.provider ?? 'heuristic',
        jevUrl: disk.ai?.systemOne?.jevUrl ?? base.ai.systemOne?.jevUrl ?? '',
        jevApiKey: disk.ai?.systemOne?.jevApiKey ?? base.ai.systemOne?.jevApiKey ?? '',
        jevModel: disk.ai?.systemOne?.jevModel ?? base.ai.systemOne?.jevModel ?? 'typesafe/jev-nano',
        timeoutMs: disk.ai?.systemOne?.timeoutMs ?? base.ai.systemOne?.timeoutMs ?? 2_500,
      },
    },
    persona: {
      ...base.persona,
      ...disk.persona,
      autoMemory: typeof disk.persona?.autoMemory === 'boolean' ? disk.persona.autoMemory : base.persona.autoMemory,
      roomInstructions: {
        ...base.persona.roomInstructions,
        ...disk.persona?.roomInstructions,
      },
    },
    inboxRules: Array.isArray(disk.inboxRules) && disk.inboxRules.length > 0 ? disk.inboxRules : base.inboxRules,
    lockdown: {
      presets: Array.isArray(disk.lockdown?.presets) && disk.lockdown.presets.length > 0 ? disk.lockdown.presets : base.lockdown.presets,
      schedules: Array.isArray(disk.lockdown?.schedules) ? disk.lockdown.schedules : base.lockdown.schedules,
      history: Array.isArray(disk.lockdown?.history) ? disk.lockdown.history : base.lockdown.history,
    },
    connectorSecrets: isRecord(disk.connectorSecrets)
      ? Object.fromEntries(
          Object.entries(disk.connectorSecrets).filter(
            (entry): entry is [string, string] => KNOWN_CONNECTOR_KEYS.has(entry[0]) && typeof entry[1] === 'string' && entry[1].trim() !== '',
          ),
        )
      : base.connectorSecrets,
  };
}
