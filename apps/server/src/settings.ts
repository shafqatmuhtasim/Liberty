import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import type { NonEmpty } from '@liberty/domain';
import type { ModelBackend } from '@liberty/liber';
import {
  createAgyAcpBackend,
  createAnthropicBackend,
  createLocalCompanionBackend,
  createOpenAICompatibleBackend,
} from '@liberty/liber';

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
  readonly roomInstructions: RoomInstructions;
}

export interface StoredAiSettings {
  readonly provider: AiProviderMode;
  readonly agyAcp: { readonly enabled: boolean; readonly geminiDir: string };
  readonly anthropic: { readonly model: string; readonly apiKey: string };
  readonly gemini: { readonly model: string; readonly apiKey: string };
  readonly openaiCompatible: { readonly url: string; readonly model: string; readonly apiKey: string };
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
  readonly minutes: number;
  readonly why: string;
  readonly outcome: 'completed' | 'active' | 'extended';
}

export interface LockdownConfig {
  readonly presets: readonly LockdownPresetConfig[];
  readonly schedules: readonly LockdownSchedule[];
  readonly history: readonly LockdownHistoryEntry[];
}

export interface StoredLibertySettings {
  readonly ai: StoredAiSettings;
  readonly persona: PersonaSettings;
  readonly inboxRules: readonly InboxRuleEntry[];
  readonly lockdown: LockdownConfig;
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
  { id: 'rule-deadline-now', name: 'Deadlines & meetings within 12h', urgency: 'now', matchType: 'deadline_hours', value: '12', connector: 'gcal', enabled: true },
  { id: 'rule-awaiting-soon', name: 'Threads awaiting my reply', urgency: 'soon', matchType: 'awaiting_me', value: 'reply needed', connector: 'gmail', enabled: true },
  { id: 'rule-bugs-soon', name: 'Production bugs & checkout alerts', urgency: 'soon', matchType: 'keyword', value: 'bug, outage, refund, broken', connector: 'zitemaker', enabled: true },
  { id: 'rule-release-fyi', name: 'Release digests & community chatter', urgency: 'fyi', matchType: 'tag', value: 'digest, changelog, general', connector: 'discord', enabled: true },
];

const DEFAULT_LOCKDOWN: LockdownConfig = {
  presets: [
    {
      id: 'focus',
      name: 'Deep Code',
      tagline: 'Blocks social, video, Reddit, and games. Keeps docs, terminals, and IDE open.',
      defaultMinutes: 90,
      domains: ['x.com', 'twitter.com', 'youtube.com', 'reddit.com', 'twitch.tv', 'instagram.com', 'tiktok.com', 'news.ycombinator.com'],
      processes: ['Discord.exe', 'Steam.exe', 'javaw.exe', 'EpicGamesLauncher.exe'],
      allowUrls: ['docs.rs', 'developer.mozilla.org', 'github.com'],
      strict: false,
    },
    {
      id: 'writing',
      name: 'Writing',
      tagline: 'Quiet desk for specs, investor updates, and deep study. Blocks chat & feeds.',
      defaultMinutes: 60,
      domains: ['x.com', 'youtube.com', 'reddit.com', 'twitch.tv', 'discord.com', 'slack.com', 'instagram.com'],
      processes: ['Discord.exe', 'Steam.exe', 'Spotify.exe'],
      allowUrls: ['localhost'],
      strict: false,
    },
    {
      id: 'bedtime',
      name: 'Bedtime',
      tagline: 'Hard cutoff for sleep protection. Full entertainment & browser wall until morning.',
      defaultMinutes: 480,
      domains: ['x.com', 'youtube.com', 'reddit.com', 'twitch.tv', 'netflix.com', 'instagram.com', 'tiktok.com', 'discord.com', 'github.com'],
      processes: ['Discord.exe', 'Steam.exe', 'javaw.exe', 'Code.exe'],
      allowUrls: [],
      strict: true,
    },
  ],
  schedules: [
    { id: 'sched-morning', name: 'Morning Deep Build', presetId: 'focus', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], startTime: '09:00', endTime: '12:00', enabled: true },
    { id: 'sched-bedtime', name: 'Sleep Wall', presetId: 'bedtime', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], startTime: '23:30', endTime: '07:00', enabled: true },
  ],
  history: [
    { id: 'hist-1', preset: 'focus', startedAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), until: new Date(Date.now() - 24.5 * 3_600_000).toISOString(), minutes: 90, why: 'Template gallery sprint', outcome: 'completed' },
    { id: 'hist-2', preset: 'writing', startedAt: new Date(Date.now() - 50 * 3_600_000).toISOString(), until: new Date(Date.now() - 49 * 3_600_000).toISOString(), minutes: 60, why: 'Investor update draft', outcome: 'completed' },
    { id: 'hist-3', preset: 'bedtime', startedAt: new Date(Date.now() - 74 * 3_600_000).toISOString(), until: new Date(Date.now() - 66 * 3_600_000).toISOString(), minutes: 480, why: 'Nightly wind-down', outcome: 'completed' },
  ],
};

function detectAgyBin(env: Readonly<Record<string, string | undefined>>): string | null {
  if (env['LIBERTY_AGY_BIN'] && existsSync(env['LIBERTY_AGY_BIN'])) return env['LIBERTY_AGY_BIN'];
  if (process.platform === 'win32') {
    const local = env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local');
    const candidate = join(local, 'agy', 'bin', 'agy.exe');
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function maskKey(key: string): PublicSecretField {
  const trimmed = key.trim();
  if (!trimmed) return { hasApiKey: false, apiKeyPreview: '' };
  const tail = trimmed.length > 4 ? trimmed.slice(-4) : '••••';
  return { hasApiKey: true, apiKeyPreview: `••••${tail}` };
}

function defaultSettings(env: Readonly<Record<string, string | undefined>>): StoredLibertySettings {
  return {
    ai: {
      provider: env['LIBERTY_USE_AGY_ACP'] === '1' ? 'agy_acp' : env['LIBERTY_LLM_URL'] ? 'openai_compatible' : 'auto',
      agyAcp: {
        enabled: true,
        geminiDir: env['LIBERTY_AGY_GEMINI_DIR']?.trim() || '.liberty-acp',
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
    },
    persona: {
      preset: 'cofounder',
      tone: PERSONA_PRESETS.cofounder.tone,
      rules: PERSONA_PRESETS.cofounder.rules,
      userProfile: 'Founder building Zitemaker, Minecraft plugins, and Startup initiatives while mastering systems programming deeply.',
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
  };
}

export interface SettingsStore {
  get(): StoredLibertySettings;
  publicView(): PublicLibertySettings;
  updateSettings(patch: unknown): PublicLibertySettings;
  getInboxRules(): readonly InboxRuleEntry[];
  setInboxRules(rules: readonly InboxRuleEntry[]): readonly InboxRuleEntry[];
  getLockdownConfig(): LockdownConfig;
  setLockdownConfig(config: Partial<LockdownConfig>): LockdownConfig;
  appendLockHistory(entry: Omit<LockdownHistoryEntry, 'id'>): void;
  backends(): NonEmpty<ModelBackend>;
  backendNames(): readonly string[];
  personaPrompt(room?: string): string;
  testBackend(): Promise<{ readonly ok: boolean; readonly provider: string; readonly latencyMs: number; readonly message: string }>;
}

const GEMINI_OPENAI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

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
    const agyBin = detectAgyBin(env);
    const geminiDir = state.ai.agyAcp.geminiDir.trim() || '.liberty-acp';
    const safeDir = isAbsolute(geminiDir) ? '.liberty-acp' : geminiDir;
    const authReady = agyBin !== null && existsSync(join(homedir(), safeDir));
    return { agyInstalled: agyBin !== null, agyBin, agyAuthReady: authReady, geminiDir: safeDir };
  };

  const rebuildBackends = (): NonEmpty<ModelBackend> => {
    const chain: ModelBackend[] = [];
    const names: string[] = [];
    const agy = agyInfo();
    const { ai } = state;

    const pushAgy = () => {
      if (ai.agyAcp.enabled && agy.agyBin) {
        chain.push(createAgyAcpBackend({ agyBin: agy.agyBin, geminiDir: agy.geminiDir, skipAuthCheck: env['LIBERTY_AGY_SKIP_AUTH_CHECK'] === '1' }));
        names.push(`agy acp (${agy.agyAuthReady ? agy.geminiDir : 'login needed'})`);
      }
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

    chain.push(createLocalCompanionBackend());
    names.push('local companion');
    cachedBackends = chain as [ModelBackend, ...ModelBackend[]];
    cachedNames = names;
    return cachedBackends;
  };

  rebuildBackends();

  const publicView = (): PublicLibertySettings => {
    const agy = agyInfo();
    return {
      ai: {
        provider: state.ai.provider,
        agyAcp: { ...state.ai.agyAcp },
        anthropic: { model: state.ai.anthropic.model, ...maskKey(state.ai.anthropic.apiKey) },
        gemini: { model: state.ai.gemini.model, ...maskKey(state.ai.gemini.apiKey) },
        openaiCompatible: { url: state.ai.openaiCompatible.url, model: state.ai.openaiCompatible.model, ...maskKey(state.ai.openaiCompatible.apiKey) },
      },
      persona: state.persona,
      environment: {
        agyInstalled: agy.agyInstalled,
        agyBin: agy.agyBin,
        agyAuthReady: agy.agyAuthReady,
        activeBackends: cachedNames,
      },
    };
  };

  return {
    get: () => state,
    publicView,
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
              geminiDir: (() => {
                const candidate = text(ai['agyAcp']['geminiDir'], nextAi.agyAcp.geminiDir).trim() || '.liberty-acp';
                if (isAbsolute(candidate)) throw new TypeError('agyAcp.geminiDir must be a relative directory name');
                return candidate;
              })(),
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

        nextAi = { provider, agyAcp: nextAgy, anthropic: nextAnthropic, gemini: nextGemini, openaiCompatible: nextOpenAi };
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
          roomInstructions: {
            today: text(ri['today'], nextPersona.roomInstructions.today),
            space: text(ri['space'], nextPersona.roomInstructions.space),
            learn: text(ri['learn'], nextPersona.roomInstructions.learn),
            inbox: text(ri['inbox'], nextPersona.roomInstructions.inbox),
            lockdown: text(ri['lockdown'], nextPersona.roomInstructions.lockdown),
          },
        };
      }

      state = { ...state, ai: nextAi, persona: nextPersona };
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
      const next: LockdownHistoryEntry = { ...entry, id: `hist-${Date.now()}` };
      state = {
        ...state,
        lockdown: {
          ...state.lockdown,
          history: [next, ...state.lockdown.history].slice(0, 40),
        },
      };
      persist();
    },

    backends: () => cachedBackends ?? rebuildBackends(),
    backendNames: () => cachedNames,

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

    async testBackend() {
      const started = Date.now();
      const active = (cachedBackends ?? rebuildBackends())[0];
      const name = cachedNames[0] ?? 'local companion';
      const agy = agyInfo();
      if (name.startsWith('agy acp')) {
        if (!agy.agyInstalled) {
          return { ok: false, provider: name, latencyMs: Date.now() - started, message: 'agy.exe was not found in %LOCALAPPDATA%\\agy\\bin.' };
        }
        if (!agy.agyAuthReady) {
          return {
            ok: false,
            provider: name,
            latencyMs: Date.now() - started,
            message: `agy.exe is installed, but ~/${agy.geminiDir} has not been signed in yet. Run: agy acp --gemini-dir ${agy.geminiDir} --login`,
          };
        }
        return { ok: true, provider: name, latencyMs: Date.now() - started, message: `agy acp binary and isolated profile (~/${agy.geminiDir}) are ready.` };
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
    ai: {
      provider: disk.ai?.provider ?? base.ai.provider,
      agyAcp: { ...base.ai.agyAcp, ...disk.ai?.agyAcp },
      anthropic: { ...base.ai.anthropic, ...disk.ai?.anthropic },
      gemini: { ...base.ai.gemini, ...disk.ai?.gemini },
      openaiCompatible: { ...base.ai.openaiCompatible, ...disk.ai?.openaiCompatible },
    },
    persona: {
      ...base.persona,
      ...disk.persona,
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
  };
}
