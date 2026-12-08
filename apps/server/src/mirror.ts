import type { ConnectorId, DeviceId, SpaceId, StateVersion } from '@liberty/domain';
import type { Engine } from '@liberty/engine';
import { mintDeviceAuth } from '@liberty/engine';
import {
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

export interface ManagedMirror {
  readonly runner: MirrorRunner;
  syncAll(signal?: AbortSignal): Promise<SyncAllResult>;
  handleWebhook(connector: string, request: WebhookRequest, signal?: AbortSignal): Promise<SyncResult>;
  statuses(): readonly ConnectorStatus[];
}

export function buildMirrorRunner(engine: Engine, env: Readonly<Record<string, string | undefined>> = process.env): MirrorRunner {
  const llmUrl = env['LIBERTY_LLM_URL']?.trim();
  const llmModel = env['LIBERTY_LLM_MODEL']?.trim();
  const summarizer =
    llmUrl && llmModel
      ? createOpenAISummarizer({
          url: llmUrl,
          model: llmModel,
          ...(env['LIBERTY_LLM_API_KEY'] ? { apiKey: env['LIBERTY_LLM_API_KEY'] } : {}),
        })
      : createLocalSummarizer();

  return createMirrorRunner({
    openConnector: (def) => engine.connector(def),
    connectors: ALL_CONNECTORS,
    summarizer,
    secrets: (name, connector) => {
      const prefix = PREFIX[connector] ?? '';
      if (prefix !== '' && !name.startsWith(prefix)) return Promise.resolve('');
      return Promise.resolve(env[name] ?? '');
    },
  });
}

/** Wraps MirrorRunner with per-connector live/starter status & last-sync metadata for `/api/v1/system`. */
export function buildManagedMirror(engine: Engine, env: Readonly<Record<string, string | undefined>> = process.env): ManagedMirror {
  const runner = buildMirrorRunner(engine, env);
  const state = new Map<string, { cursor: string | null; lastSyncAt: string | null }>();
  for (const def of ALL_CONNECTORS) {
    state.set(def.id, { cursor: null, lastSyncAt: null });
  }

  const modeFor = (id: string): 'live' | 'starter' => {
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
    async handleWebhook(connector, request, signal) {
      const known = ALL_CONNECTORS.some((c) => c.id === connector);
      if (!known) throw new Error(`no such connector ${connector}`);
      const res = await runner.handleWebhook(connector as ConnectorId, request, signal);
      state.set(connector, { cursor: res.cursor || null, lastSyncAt: new Date().toISOString() });
      return res;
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
