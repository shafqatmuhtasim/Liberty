import type { ConnectorId, DeviceId, SpaceId, StateVersion } from '@liberty/domain';
import type { Engine } from '@liberty/engine';
import { mintDeviceAuth } from '@liberty/engine';
import { createLocalSummarizer, createMirrorRunner, createOpenAISummarizer, type MirrorRunner } from '@liberty/mirror';
import { discordConnector } from '@liberty/module-discord/server';
import { gcalConnector } from '@liberty/module-gcal/server';
import { githubConnector } from '@liberty/module-github/server';
import { gmailConnector } from '@liberty/module-gmail/server';
import { zitemakerConnector } from '@liberty/module-zitemaker/server';

export const ALL_CONNECTORS = [githubConnector, zitemakerConnector, discordConnector, gmailConnector, gcalConnector] as const;

const PREFIX: Readonly<Record<string, string>> = {
  github: 'GITHUB_',
  zitemaker: 'ZITEMAKER_',
  discord: 'DISCORD_',
  gmail: 'GMAIL_',
  gcal: 'GCAL_',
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
