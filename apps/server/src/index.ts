import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import type { BlockSpec, DeviceId } from '@liberty/domain';
import { createEngine, migrate, mintDeviceAuth } from '@liberty/engine';
import type { ModelBackend } from '@liberty/liber';
import {
  agyAcpOptionsFromEnv,
  createAgyAcpBackend,
  createLiber,
  createLocalCompanionBackend,
  createOpenAICompatibleBackend,
  openAICompatibleOptionsFromEnv,
} from '@liberty/liber';
import { contract as agentsContract } from '@liberty/module-agents';
import { contract as releasesContract } from '@liberty/module-releases';
import { createServerApp, DEFAULT_CORS_ORIGINS } from './app';
import { buildManagedMirror, configureConnectorSpaces } from './mirror';
import { ensureCluster, ensureDatabase } from './pg-local';
import { seedInitialData } from './seed';

const env = process.env;
const log = (line: string) => process.stdout.write(`[liberty] ${line}\n`);

async function database(): Promise<string> {
  if (env['DATABASE_URL']) {
    await migrate({ url: env['DATABASE_URL'] });
    return env['DATABASE_URL'];
  }
  const external = 'postgres://postgres@127.0.0.1:5432/liberty_dev';
  try {
    await migrate({ url: external });
    return external;
  } catch (error) {
    log(`${external} unavailable (${error instanceof Error ? error.message : String(error)}); using the local dev cluster`);
  }
  const cluster = {
    dataDir: env['LIBERTY_PG_DATA'] ?? join(env['LOCALAPPDATA'] ?? join(homedir(), '.local', 'share'), 'liberty-dev-data', 'pg18'),
    port: Number(env['LIBERTY_PG_PORT'] ?? 5439),
  };
  log(`starting PostgreSQL 18 at ${cluster.dataDir} on port ${cluster.port}`);
  await ensureCluster(cluster);
  const url = await ensureDatabase(cluster, 'liberty_dev');
  await migrate({ url });
  return url;
}

const REGISTERED_MODULES = [agentsContract, releasesContract] as const;
const MODULE_BLOCKS: Readonly<Record<string, BlockSpec>> = Object.fromEntries(
  REGISTERED_MODULES.flatMap((mod) => Object.entries(mod.blocks ?? {}).map(([name, spec]) => [`${mod.id}/${name}`, spec])),
);

const url = await database();
const engine = createEngine({ url }, REGISTERED_MODULES);
log(`seed: ${await seedInitialData(engine.user(mintDeviceAuth('server-seed' as DeviceId)))}`);
await configureConnectorSpaces(engine);
const mirror = buildManagedMirror(engine, env);
const initialSync = await mirror.syncAll();
log(`mirror: synced ${initialSync.synced} connectors (${initialSync.summarized} cards summarized)`);

const acp = agyAcpOptionsFromEnv(env);
const llm = openAICompatibleOptionsFromEnv(env);
const chain: ModelBackend[] = [];
if (acp) chain.push(createAgyAcpBackend(acp));
if (llm) chain.push(createOpenAICompatibleBackend(llm));
chain.push(createLocalCompanionBackend());
const backends = chain as [ModelBackend, ...ModelBackend[]];
const names = [
  ...(acp ? [`agy acp (${acp.geminiDir ?? '.liberty-acp'})`] : []),
  ...(llm ? [`${llm.model} at ${llm.url}`] : []),
  'local companion',
];
log(`Liber backends: ${names.join(' → ')}`);

const here = dirname(fileURLToPath(import.meta.url));
const defaultWebDist = resolve(here, '..', '..', 'web', 'dist');
const staticDir = env['LIBERTY_SERVE_WEB'] === '0' ? undefined : env['LIBERTY_WEB_DIST'] ?? (existsSync(defaultWebDist) ? defaultWebDist : undefined);
if (staticDir) log(`serving built web app from ${staticDir}`);

const authToken = env['LIBERTY_AUTH_TOKEN']?.trim() || undefined;
if (authToken) log('bearer auth enabled (LIBERTY_AUTH_TOKEN)');

const extraOrigins = (env['LIBERTY_CORS_ORIGINS'] ?? '').split(',').map((o) => o.trim()).filter((o) => o !== '');
const app = createServerApp({
  engine,
  liber: createLiber({ open: (ticket) => engine.liber(ticket), backends, moduleBlocks: MODULE_BLOCKS }),
  syncMirror: async () => {
    const res = await mirror.syncAll();
    return { synced: res.synced, summarized: res.summarized };
  },
  handleWebhook: async (connector, req) => {
    const res = await mirror.handleWebhook(connector, req);
    return { ingested: res.ingested, summarized: res.summarized };
  },
  connectorStatuses: () => mirror.statuses(),
  backendNames: names,
  ...(authToken ? { authToken } : {}),
  ...(staticDir ? { staticDir } : {}),
  corsOrigins: [...DEFAULT_CORS_ORIGINS, ...extraOrigins],
  lockdown: env['LIBERTY_LOCKDOWN'] === 'relay' ? 'relay' : 'simulate',
});

// Optional background connector polling loop (default off in dev unless LIBERTY_MIRROR_POLL_MS > 0).
const mirrorPollMs = Number(env['LIBERTY_MIRROR_POLL_MS'] ?? '0');
const pollTimer =
  Number.isFinite(mirrorPollMs) && mirrorPollMs >= 15_000
    ? setInterval(() => {
        void mirror.syncAll().catch((err) => log(`mirror poll failed: ${err instanceof Error ? err.message : String(err)}`));
      }, mirrorPollMs)
    : null;

const port = Number(env['PORT'] ?? 4180);
const hostname = env['HOST'] ?? '127.0.0.1';
const server = serve({ fetch: app.fetch, port, hostname }, (info) => log(`listening on http://${hostname}:${info.port}/api/v1`));

const shutdown = () => {
  if (pollTimer) clearInterval(pollTimer);
  server.close();
  void engine.close().finally(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
