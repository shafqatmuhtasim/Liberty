import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import type { BlockSpec, DeviceId } from '@liberty/domain';
import { createEngine, createJobOutputStore, migrate, mintDeviceAuth } from '@liberty/engine';
import { createLiber } from '@liberty/liber';
import { contract as agentsContract } from '@liberty/module-agents';
import { contract as releasesContract } from '@liberty/module-releases';
import { createServerApp, DEFAULT_CORS_ORIGINS } from './app';
import { createBrowserManager } from './browser';
import { compileInboxRules } from './inbox-rules';
import { createJobNotifier, createJobRunner, JobHub } from './jobs';
import { OperatorCapacity } from './operator/capacity';
import { operatorSteps } from './operator/steps';
import { runCompiledSkill } from './runtime/compiled-skill';
import { createServerRuntimeHost } from './runtime/host';
import { createSystemOne } from './runtime/system-one';
import { researchFetcher } from './research/render';
import { createWorkspace, createWorkspacePool, loadWorkspaceConfig } from './workspace';
import { createChatProposer, createDecisionAccounts, createDecisionService } from './decisions';
import { createFollowUpHandoff } from './decisions/follow-up';
import { createConnectorReaders, createIntegrations } from './integrations';
import { createConnectorOAuthManager } from './integrations/oauth';
import { buildManagedMirror, configureConnectorSpaces } from './mirror';
import { ensureCluster, ensureDatabase } from './pg-local';
import { briefNotice, createPushStore, dueBriefs, localDay, type BriefSlot } from './push';
import { createResponsibilitiesRunner, createRoutineExecutor, readPipeline } from './responsibilities';
import type { LockdownScheduler } from './scheduler';
import { seedInitialData, seedRichWorkbenchData } from './seed';
import { createSettingsStore } from './settings';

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

const settingsPath =
  env['LIBERTY_SETTINGS_PATH'] ??
  join(env['LOCALAPPDATA'] ?? join(homedir(), '.local', 'share'), 'liberty-dev-data', 'settings.json');
const settings = createSettingsStore({ filePath: settingsPath, env });
const push = createPushStore({ filePath: env['LIBERTY_PUSH_PATH'] ?? join(dirname(settingsPath), 'push.json') });
log(`Liber backends: ${settings.backendNames().join(' → ')}`);

const connectorOAuth = createConnectorOAuthManager({ settings });
const url = await database();
// External actions: only accounts whose credential is verified right now can be named by a decision.
const integrations = createIntegrations(settings, {
  ensureFreshToken: (provider, signal) => connectorOAuth.ensureFreshGoogleToken(provider, signal),
});
const connectorReaders = createConnectorReaders({
  settings,
  integrations,
  ensureFreshToken: (provider, signal) => connectorOAuth.ensureFreshGoogleToken(provider, signal),
});
const decisionAccounts = createDecisionAccounts(integrations, settings);
const engine = createEngine(
  {
    url,
    resolveUrgencyRules: (connector) => compileInboxRules(settings.getInboxRules(), connector),
    // Every published job result becomes a Library output in the same transaction.
    jobOutputs: createJobOutputStore(),
    decisions: { accounts: () => decisionAccounts.accounts() },
  },
  REGISTERED_MODULES,
);
const decisions = createDecisionService({ engine, integrations, accounts: decisionAccounts, log });
const seedDemo = env['LIBERTY_SEED_DEMO'] === '1';
if (seedDemo) {
  const seedUser = engine.user(mintDeviceAuth('server-seed' as DeviceId));
  log(`seed: ${await seedInitialData(seedUser)}`);
  log(`workbench seed: ${await seedRichWorkbenchData(seedUser)}`);
  await configureConnectorSpaces(engine);
} else {
  log('clean start: demo seed disabled (set LIBERTY_SEED_DEMO=1 to load sample workspace)');
}
const mirror = buildManagedMirror(engine, env, settings, {
  ensureFreshToken: (provider, signal) => connectorOAuth.ensureFreshGoogleToken(provider, signal),
});
const liveConnectors = mirror.statuses().filter((s) => s.mode === 'live');
if (liveConnectors.length > 0) {
  const initialSync = await mirror.syncAll();
  log(`mirror: synced ${initialSync.synced} connectors (${initialSync.summarized} cards summarized)`);
  const initialRescore = await engine.rescoreCards((connector) => compileInboxRules(settings.getInboxRules(), connector));
  if (initialRescore.updated > 0) log(`inbox rules: re-scored ${initialRescore.updated}/${initialRescore.checked} cards`);
} else {
  log('mirror: no live connectors configured yet');
}

const here = dirname(fileURLToPath(import.meta.url));
const defaultWebDist = resolve(here, '..', '..', 'web', 'dist');
const staticDir = env['LIBERTY_SERVE_WEB'] === '0' ? undefined : env['LIBERTY_WEB_DIST'] ?? (existsSync(defaultWebDist) ? defaultWebDist : undefined);
if (staticDir) log(`serving built web app from ${staticDir}`);

const authToken = env['LIBERTY_AUTH_TOKEN']?.trim() || undefined;
if (authToken) log('bearer auth enabled (LIBERTY_AUTH_TOKEN)');

// The live chat and background queue share one capacity gate and one authorized account.
const capacity = new OperatorCapacity(settings);
const workspaceConfig = loadWorkspaceConfig(env);
const workspace = createWorkspace(workspaceConfig);
await workspace.refresh();
const workspacePool = createWorkspacePool({ config: workspaceConfig, workspaceService: workspace, env });
const browserManager = createBrowserManager({ env });
const proposeExternalAction = createChatProposer({ decisions, accounts: decisionAccounts, log });
const systemOne = createSystemOne({ config: () => settings.systemOneConfig(), backends: () => settings.backends() });
const getSkillById = (id: string) => engine.skills(mintDeviceAuth('server-skills' as DeviceId)).get(id);
const runServerCompiledSkill = (
  req: {
    readonly skillId: string;
    readonly input?: Readonly<Record<string, unknown>>;
    readonly spaceId?: import('@liberty/domain').SpaceId | null;
    readonly timeoutMs?: number;
  },
  signal: AbortSignal,
) =>
  runCompiledSkill(
    {
      getSkill: getSkillById,
      workspacePool,
      backends: () => settings.backends(),
      searchSettings: () => settings.get().search,
      proposeExternalAction,
      connectorReaders,
      browserManager,
      artifacts: engine.artifacts,
      userEngine: engine,
    },
    req,
    signal,
  );
const jobSteps = operatorSteps({
  integrations, capacity, workspace,
  artifacts: engine.artifacts(mintDeviceAuth('operator-worker' as DeviceId)),
  research: { fetcher: researchFetcher(workspace, undefined, browserManager) },
  search: () => settings.get().search,
});
const jobsOn = (name: string) => env[name] !== '0';
const jobHub = new JobHub();
const jobNotifier = createJobNotifier({ worker: engine.jobs.worker(), push, enabled: () => jobsOn('LIBERTY_JOBS_PUSH'), log });
const jobRunner = createJobRunner({
  worker: engine.jobs.worker(),
  steps: jobSteps,
  onChange: () => jobHub.poke(),
  onCompleted: () => {
    jobNotifier.drain().catch((err: unknown) => log(`job notifications failed: ${err instanceof Error ? err.message : String(err)}`));
  },
  log,
});

// Standing responsibilities: due rules, queued dashboard reads, generalized proactive routines, and notices.
const responsibilitiesOn = () => env['LIBERTY_RESPONSIBILITIES_RUN'] !== '0';
const responsibilitiesRunner = createResponsibilitiesRunner({
  worker: engine.responsibilities.worker(),
  previews: () => settings.get().notifications.showSensitivePreviews,
  read: (signal, count) => readPipeline(integrations, signal, count),
  runRoutine: createRoutineExecutor({
    runCompiledSkill: runServerCompiledSkill,
    artifacts: engine.artifacts,
    engine,
    connectorReaders,
    systemOne,
  }),
  push,
  enabled: responsibilitiesOn,
  log,
});

let lockdownScheduler: LockdownScheduler | null = null;
const extraOrigins = (env['LIBERTY_CORS_ORIGINS'] ?? '').split(',').map((o) => o.trim()).filter((o) => o !== '');
const app = createServerApp({
  engine,
  liber: createLiber({
    open: (ticket) => engine.liber(ticket),
    backends: settings.backends(),
    resolveBackends: () => settings.backends(),
    resolvePersona: () => settings.personaPrompt(),
    automaticMemory: () => settings.get().persona.autoMemory,
    moduleBlocks: MODULE_BLOCKS,
    proposeExternalAction,
    systemOne,
    createRuntimeHost: createServerRuntimeHost({
      workspacePool,
      backends: () => settings.backends(),
      searchSettings: () => settings.get().search,
      proposeExternalAction,
      connectorReaders,
      browserManager,
      jobsRuntime: engine.jobs.runtime?.(),
      getSkill: getSkillById,
    }),
  }),
  runSkill: runServerCompiledSkill,
  settings,
  connectorOAuth,
  capacity,
  syncMirror: async () => {
    const res = await mirror.syncAll();
    return { synced: res.synced, summarized: res.summarized };
  },
  testConnector: async (id) => (await integrations.testConnector(id)) ?? mirror.testConnector(id),
  handleWebhook: async (connector, req) => {
    const res = await mirror.handleWebhook(connector, req);
    return { ingested: res.ingested, summarized: res.summarized };
  },
  connectorStatuses: () => mirror.statuses(),
  backendNames: () => settings.backendNames(),
  onScheduler: (s) => {
    lockdownScheduler = s;
  },
  ...(authToken ? { authToken } : {}),
  ...(staticDir ? { staticDir } : {}),
  push,
  runsPushEnabled: () => jobsOn('LIBERTY_JOBS_PUSH'),
  artifacts: engine.artifacts,
  workspace: { workspace, limits: workspaceConfig.script },
  jobs: { service: engine.jobs, kinds: () => Object.keys(jobSteps), admit: () => jobsOn('LIBERTY_JOBS_ADMIT'), runner: jobRunner, hub: jobHub },
  decisions: { service: decisions },
  browser: browserManager,
  responsibilities: {
    service: engine.responsibilities,
    followUp: createFollowUpHandoff(decisions, decisionAccounts, integrations),
    poke: () => {
      if (responsibilitiesOn()) responsibilitiesRunner.step().catch((err: unknown) => log(`responsibilities: ${err instanceof Error ? err.message : String(err)}`));
    },
  },
  ...(env['LIBERTY_BACKUP_DIR'] ? { backupDir: env['LIBERTY_BACKUP_DIR'] } : {}),
  corsOrigins: [...DEFAULT_CORS_ORIGINS, ...extraOrigins],
  lockdown: env['LIBERTY_LOCKDOWN'] === 'relay' ? 'relay' : 'simulate',
});

// Autonomous weekly Lockdown scheduler (default every 20s; set LIBERTY_SCHEDULER_MS=0 to disable).
const schedulerMs = Number(env['LIBERTY_SCHEDULER_MS'] ?? '20000');
const runSchedulerTick = () => {
  if (!lockdownScheduler) return;
  void lockdownScheduler
    .tick()
    .then((res) => {
      if (res.armed) log(`lockdown scheduler: auto-armed “${res.scheduleName}” until ${res.until}`);
    })
    .catch((err) => log(`lockdown scheduler failed: ${err instanceof Error ? err.message : String(err)}`));
};
if (Number.isFinite(schedulerMs) && schedulerMs >= 5_000) {
  runSchedulerTick();
}
const schedulerTimer =
  Number.isFinite(schedulerMs) && schedulerMs >= 5_000 ? setInterval(runSchedulerTick, schedulerMs) : null;

// Optional background connector polling loop (default off in dev unless LIBERTY_MIRROR_POLL_MS > 0).
const mirrorPollMs = Number(env['LIBERTY_MIRROR_POLL_MS'] ?? '0');
const pollTimer =
  Number.isFinite(mirrorPollMs) && mirrorPollMs >= 15_000
    ? setInterval(() => {
        void mirror.syncAll().catch((err) => log(`mirror poll failed: ${err instanceof Error ? err.message : String(err)}`));
      }, mirrorPollMs)
    : null;

// Morning and evening briefs, sent to every device that turned notifications on. Times are server-local HH:MM.
const briefSlots: BriefSlot[] = [
  { kind: 'morning', at: env['LIBERTY_PUSH_MORNING'] ?? '08:00' },
  { kind: 'evening', at: env['LIBERTY_PUSH_EVENING'] ?? '21:00' },
];
let briefRunning = false;
const sendDueBriefs = async () => {
  if (briefRunning || push.count() === 0) return;
  briefRunning = true;
  try {
    const now = new Date();
    for (const slot of dueBriefs(now, briefSlots, push.sentOn)) {
      const res = await app.request(`/api/v1/brief?kind=${slot.kind}`, { headers: { 'x-liberty-device': 'server-push', ...(authToken ? { authorization: `Bearer ${authToken}` } : {}) } });
      if (!res.ok) throw new Error(`brief ${slot.kind}: HTTP ${res.status}`);
      const notice = briefNotice((await res.json()) as Parameters<typeof briefNotice>[0], settings.get().notifications.showSensitivePreviews);
      push.markSent(slot.kind, localDay(now));
      const sent = await push.send(notice);
      log(`push: ${slot.kind} brief sent to ${sent.sent} device(s)${sent.removed > 0 ? `, ${sent.removed} gone` : ''}`);
    }
  } catch (err) {
    log(`push failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    briefRunning = false;
  }
};
const briefTimer = setInterval(() => void sendDueBriefs(), 60_000);

// A completion that committed just before a restart is announced now; one already announced is not.
void jobNotifier.drain().catch((err) => log(`job notifications failed: ${err instanceof Error ? err.message : String(err)}`));
if (env['LIBERTY_DECISIONS_RUN'] !== '0') decisions.start(Number(env['LIBERTY_DECISIONS_MS'] ?? '5000'));
else log('decisions: delivery disabled (LIBERTY_DECISIONS_RUN=0); approved actions stay queued');
if (jobsOn('LIBERTY_JOBS_RUN')) jobRunner.start();
else log('jobs: runner disabled (LIBERTY_JOBS_RUN=0); accepted jobs stay parked');
if (responsibilitiesOn()) responsibilitiesRunner.start();
else log('responsibilities: runner disabled (LIBERTY_RESPONSIBILITIES_RUN=0); reminders and checks wait');

const port = Number(env['PORT'] ?? 4180);
const hostname = env['HOST'] ?? '127.0.0.1';
const server = serve({ fetch: app.fetch, port, hostname }, (info) => log(`listening on http://${hostname}:${info.port}/api/v1`));

const shutdown = () => {
  if (schedulerTimer) clearInterval(schedulerTimer);
  if (pollTimer) clearInterval(pollTimer);
  clearInterval(briefTimer);
  decisions.stop();
  responsibilitiesRunner.stop();
  server.close();
  void browserManager.dispose().catch(() => undefined);
  void workspacePool.dispose().catch(() => undefined);
  void jobRunner
    .stop()
    .catch(() => undefined)
    .then(() => engine.close())
    .finally(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
