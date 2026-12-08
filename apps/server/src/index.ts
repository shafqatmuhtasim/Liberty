import { homedir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import type { DeviceId } from '@liberty/domain';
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
import { createServerApp, DEFAULT_CORS_ORIGINS } from './app';
import { buildMirrorRunner, configureConnectorSpaces } from './mirror';
import { ensureCluster, ensureDatabase } from './pg-local';
import { seedInitialData } from './seed';

const env = process.env;
const DEFAULT_URL = 'postgres://postgres@127.0.0.1:5432/liberty_dev';
const log = (message: string) => console.log(`[liberty] ${message}`);

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms).unref())]);
}

/**
 * DATABASE_URL if set. Otherwise the conventional local database, and if that cannot be reached
 * without a password, a trust-auth PG18 cluster this server owns under %LOCALAPPDATA%.
 */
async function database(): Promise<string> {
  const explicit = env['DATABASE_URL'];
  if (explicit) {
    await migrate({ url: explicit });
    return explicit;
  }
  if (env['LIBERTY_EPHEMERAL_PG'] !== '1') {
    try {
      await within(5_000, migrate({ url: DEFAULT_URL }));
      return DEFAULT_URL;
    } catch (error) {
      log(`${DEFAULT_URL} unavailable (${error instanceof Error ? error.message : String(error)}); using the local dev cluster`);
    }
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

const url = await database();
const engine = createEngine({ url }, []);
log(`seed: ${await seedInitialData(engine.user(mintDeviceAuth('server-seed' as DeviceId)))}`);
await configureConnectorSpaces(engine);
const mirror = buildMirrorRunner(engine, env);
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

const extraOrigins = (env['LIBERTY_CORS_ORIGINS'] ?? '').split(',').map((o) => o.trim()).filter((o) => o !== '');
const app = createServerApp({
  engine,
  liber: createLiber({ open: (ticket) => engine.liber(ticket), backends }),
  syncMirror: async () => {
    const res = await mirror.syncAll();
    return { synced: res.synced, summarized: res.summarized };
  },
  corsOrigins: [...DEFAULT_CORS_ORIGINS, ...extraOrigins],
  lockdown: env['LIBERTY_LOCKDOWN'] === 'relay' ? 'relay' : 'simulate',
});

const port = Number(env['PORT'] ?? 4180);
const hostname = env['HOST'] ?? '127.0.0.1';
const server = serve({ fetch: app.fetch, port, hostname }, (info) => log(`listening on http://${hostname}:${info.port}/api/v1`));

const shutdown = () => {
  server.close();
  void engine.close().finally(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
