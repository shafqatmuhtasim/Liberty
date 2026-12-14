import type { ConnectorId, DeviceId, SpaceId, StateVersion } from '@liberty/domain';
import type { Engine } from '@liberty/engine';
import { mintDeviceAuth } from '@liberty/engine';
import {
  createDynamicSummarizer,
  createLocalSummarizer,
  createMirrorRunner,
  createOpenAISummarizer,
  type MirrorRunner,
  type SyncAllResult,
  type SyncResult,
  type WebhookRequest,
} from '@liberty/mirror';
import { discordConnector } from '@liberty/module-discord/server';
import { gcalConnector } from '@liberty/module-gcal/server';
import { githubConnector } from '@liberty/module-github/server';
import { gmailConnector } from '@liberty/module-gmail/server';
import { zitemakerConnector } from '@liberty/module-zitemaker/server';
import type { ConnectorStatus } from './desktop';
import type { SettingsStore } from './settings';

export const ALL_CONNECTORS = [githubConnector, zitemakerConnector, discordConnector, gmailConnector, gcalConnector] as const;

const PREFIX: Readonly<Record<string, string>> = {
  github: 'GITHUB_',
  zitemaker: 'ZITEMAKER_',
  discord: 'DISCORD_',
  gmail: 'GMAIL_',
  gcal: 'GCAL_',
};

const LIVE_SECRET_KEYS: Readonly<Record<string, readonly string[]>> = {
  github: ['GITHUB_TOKEN'],
  zitemaker: ['ZITEMAKER_API_KEY', 'ZITEMAKER_WEBHOOK_SECRET'],
  discord: ['DISCORD_BOT_TOKEN'],
  gmail: ['GMAIL_ACCESS_TOKEN'],
  gcal: ['GCAL_ACCESS_TOKEN'],
};

/** Maps each connector's route keys onto the user's live Spaces so Inbox cards arrive pre-routed. */
export async function configureConnectorSpaces(engine: Engine): Promise<void> {
  const user = engine.user(mintDeviceAuth('server-mirror' as DeviceId));
  const delta = await user.changes(0 as StateVersion);
  const byName = new Map<string, SpaceId>();
  for (const entity of delta.upserts) {
    if (entity.e === 'item' && entity.v.kind === 'space' && entity.v.lifecycle === 'live') {
      byName.set(entity.v.fields.name.toLowerCase(), entity.v.id);
    }
  }
  const zitemaker = byName.get('zitemaker');
  const minecraft = byName.get('minecraft');
  const startup = byName.get('startup');

  const put = (connector: string, config: unknown) =>
    user.confirm({ do: 'connector.put', connector: connector as ConnectorId, config });

  if (zitemaker || startup) {
    await put('github', {
      spaces: {
        ...(startup ? { 'studio/vaultshop': startup } : {}),
        ...(zitemaker ? { 'studio/zitemaker-templates': zitemaker } : {}),
      },
    });
  }
  if (zitemaker) {
    await put('zitemaker', { spaces: { '*': zitemaker } });
  }
  if (minecraft || startup) {
    await put('discord', {
      spaces: {
        ...(minecraft ? { 'minecraft-dev': minecraft } : {}),
        ...(startup ? { startup } : {}),
      },
    });
  }
  if (startup || zitemaker) {
    await put('gmail', {
      spaces: {
        ...(startup ? { 'northbeam.vc': startup } : {}),
        ...(zitemaker ? { 'brightlane.co': zitemaker } : {}),
      },
    });
  }
  if (startup) {
    await put('gcal', { spaces: { primary: startup } });
  }
}

export interface ConnectorTestResult {
  readonly ok: boolean;
  readonly id: string;
  readonly mode: 'live' | 'starter';
  readonly latencyMs: number;
  readonly message: string;
}

export interface ManagedMirror {
  readonly runner: MirrorRunner;
  syncAll(signal?: AbortSignal): Promise<SyncAllResult>;
  syncOne(connector: string, signal?: AbortSignal): Promise<SyncResult>;
  handleWebhook(connector: string, request: WebhookRequest, signal?: AbortSignal): Promise<SyncResult>;
  testConnector(connector: string, signal?: AbortSignal): Promise<ConnectorTestResult>;
  statuses(): readonly ConnectorStatus[];
}

export interface MirrorBuildOptions {
  readonly ensureFreshToken?: (provider: 'gmail' | 'gcal', signal?: AbortSignal) => Promise<void>;
}

export function buildMirrorRunner(
  engine: Engine,
  env: Readonly<Record<string, string | undefined>> = process.env,
  settings?: SettingsStore,
  options: MirrorBuildOptions = {},
): MirrorRunner {
  const llmUrl = env['LIBERTY_LLM_URL']?.trim();
  const llmModel = env['LIBERTY_LLM_MODEL']?.trim();
  const fallbackSummarizer =
    llmUrl && llmModel
      ? createDynamicSummarizer(
          () =>
            createOpenAISummarizer({
              url: llmUrl,
              model: llmModel,
              ...(env['LIBERTY_LLM_API_KEY'] ? { apiKey: env['LIBERTY_LLM_API_KEY'] } : {}),
            }),
          createLocalSummarizer(),
        )
      : createLocalSummarizer();
  const summarizer = settings ? settings.mirrorSummarizer() : fallbackSummarizer;

  return createMirrorRunner({
    openConnector: (def) => engine.connector(def),
    connectors: ALL_CONNECTORS,
    summarizer,
    secrets: async (name, connector) => {
      const prefix = PREFIX[connector] ?? '';
      if (prefix !== '' && !name.startsWith(prefix)) return '';
      if (name === 'GMAIL_ACCESS_TOKEN') await options.ensureFreshToken?.('gmail');
      if (name === 'GCAL_ACCESS_TOKEN') await options.ensureFreshToken?.('gcal');
      return settings ? settings.getConnectorSecret(name) : (env[name] ?? '');
    },
  });
}

async function probeLiveConnector(
  id: string,
  readSecret: (name: string) => string,
  signal: AbortSignal,
): Promise<{ readonly ok: boolean; readonly message: string }> {
  const timeout = AbortSignal.timeout(6_000);
  const combined = AbortSignal.any([signal, timeout]);
  try {
    switch (id) {
      case 'github': {
        const token = readSecret('GITHUB_TOKEN');
        const res = await fetch('https://api.github.com/user', {
          signal: combined,
          headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'liberty-mirror' },
        });
        if (!res.ok) return { ok: false, message: `GitHub returned HTTP ${res.status}. Check token scopes.` };
        const data = (await res.json()) as { login?: string };
        return { ok: true, message: data.login ? `Connected to GitHub as @${data.login}.` : 'GitHub token verified.' };
      }
      case 'zitemaker': {
        const base = readSecret('ZITEMAKER_API_URL').replace(/\/+$/, '');
        const key = readSecret('ZITEMAKER_API_KEY');
        const res = await fetch(`${base}/v1/events?limit=1`, {
          signal: combined,
          headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
        });
        if (!res.ok) return { ok: false, message: `Zitemaker API returned HTTP ${res.status}.` };
        return { ok: true, message: `Connected to Zitemaker (${new URL(base).host}).` };
      }
      case 'discord': {
        const token = readSecret('DISCORD_BOT_TOKEN');
        const res = await fetch('https://discord.com/api/v10/users/@me', {
          signal: combined,
          headers: { authorization: `Bot ${token}`, 'user-agent': 'DiscordBot (liberty-mirror, 1.0.0)' },
        });
        if (!res.ok) return { ok: false, message: `Discord returned HTTP ${res.status}. Verify bot token.` };
        const data = (await res.json()) as { username?: string };
        return { ok: true, message: data.username ? `Connected as Discord bot ${data.username}.` : 'Discord bot token verified.' };
      }
      case 'gmail': {
        const token = readSecret('GMAIL_ACCESS_TOKEN');
        const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
          signal: combined,
          headers: { authorization: `Bearer ${token}` },
        });
        if (!res.ok) return { ok: false, message: `Gmail returned HTTP ${res.status}. Token may be expired.` };
        const data = (await res.json()) as { emailAddress?: string };
        return { ok: true, message: data.emailAddress ? `Connected to Gmail (${data.emailAddress}).` : 'Gmail token verified.' };
      }
      case 'gcal': {
        const token = readSecret('GCAL_ACCESS_TOKEN');
        const res = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1', {
          signal: combined,
          headers: { authorization: `Bearer ${token}` },
        });
        if (!res.ok) return { ok: false, message: `Google Calendar returned HTTP ${res.status}. Token may be expired.` };
        return { ok: true, message: 'Connected to Google Calendar.' };
      }
      default:
        return { ok: false, message: `Unknown connector ${id}.` };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    return { ok: false, message: `Could not reach ${id}: ${msg}` };
  }
}

/** Wraps MirrorRunner with per-connector live/starter status, dynamic secrets, & live test support. */
export function buildManagedMirror(
  engine: Engine,
  env: Readonly<Record<string, string | undefined>> = process.env,
  settings?: SettingsStore,
  options: MirrorBuildOptions = {},
): ManagedMirror {
  const runner = buildMirrorRunner(engine, env, settings, options);
  const state = new Map<string, { cursor: string | null; lastSyncAt: string | null }>();
  for (const def of ALL_CONNECTORS) {
    state.set(def.id, { cursor: null, lastSyncAt: null });
  }

  const readSecret = (name: string) => (settings ? settings.getConnectorSecret(name) : (env[name]?.trim() ?? ''));

  const modeFor = (id: string): 'live' | 'starter' => {
    if (settings) return settings.hasLiveConnectorSecret(id) ? 'live' : 'starter';
    const keys = LIVE_SECRET_KEYS[id] ?? [];
    return keys.some((k) => Boolean(env[k]?.trim())) ? 'live' : 'starter';
  };

  return {
    runner,
    async syncAll(signal) {
      const res = await runner.syncAll(signal);
      const now = new Date().toISOString();
      for (const entry of res.results) {
        if (entry.ok) {
          state.set(entry.connector, { cursor: entry.cursor || null, lastSyncAt: now });
        }
      }
      return res;
    },
    async syncOne(connector, signal) {
      const known = ALL_CONNECTORS.some((c) => c.id === connector);
      if (!known) throw new Error(`no such connector ${connector}`);
      const res = await runner.syncOne(connector as ConnectorId, signal);
      state.set(connector, { cursor: res.cursor || null, lastSyncAt: new Date().toISOString() });
      return res;
    },
    async handleWebhook(connector, request, signal) {
      const known = ALL_CONNECTORS.some((c) => c.id === connector);
      if (!known) throw new Error(`no such connector ${connector}`);
      const res = await runner.handleWebhook(connector as ConnectorId, request, signal);
      state.set(connector, { cursor: res.cursor || null, lastSyncAt: new Date().toISOString() });
      return res;
    },
    async testConnector(connector, signal = new AbortController().signal) {
      const known = ALL_CONNECTORS.some((c) => c.id === connector);
      if (!known) throw new Error(`no such connector ${connector}`);
      const started = Date.now();
      const mode = modeFor(connector);
      if (mode === 'starter') {
        return {
          ok: false,
          id: connector,
          mode: 'starter',
          latencyMs: Date.now() - started,
          message: 'Not connected — add credentials above to pull live signals.',
        };
      }
      if (connector === 'gmail' || connector === 'gcal') {
        await options.ensureFreshToken?.(connector, signal);
      }
      const probe = await probeLiveConnector(connector, readSecret, signal);
      return {
        ok: probe.ok,
        id: connector,
        mode: 'live',
        latencyMs: Date.now() - started,
        message: probe.message,
      };
    },
    statuses() {
      return ALL_CONNECTORS.map((def): ConnectorStatus => {
        const s = state.get(def.id);
        return {
          id: def.id,
          mode: modeFor(def.id),
          cursor: s?.cursor ?? null,
          lastSyncAt: s?.lastSyncAt ?? null,
        };
      });
    },
  };
}
