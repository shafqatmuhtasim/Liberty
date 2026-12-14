import { SEARCH_PROVIDERS } from '@liberty/domain';
import { testSearch } from './research/config';
import { timingSafeEqual } from 'node:crypto';
import { ATTACHED_MARK, hasAttachedContext } from '@liberty/domain';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import type {
  CommandId,
  ConfirmRef,
  DayAggregate,
  Decision,
  DeviceId,
  ForgetTarget,
  GauntletAttemptId,
  GauntletInput,
  Instant,
  ItemId,
  LedgerId,
  LockdownStatus,
  MetricName,
  NonEmpty,
  PrivilegedIntent,
  ReplyPart,
  SpaceId,
  StateVersion,
  StreamRef,
  TighteningEdit,
  UserInput,
} from '@liberty/domain';
import { clampRemoteTighten, METRICS, parseTighteningEdits } from '@liberty/domain';
import type { ArtifactsService, DeviceAuth, Engine, JobId, JobsService, LibertyEngine, TurnTicket, UserPort } from '@liberty/engine';
import { mintDeviceAuth, serializeCardView, serializeJobView } from '@liberty/engine';
import type { Liber, TurnContext } from '@liberty/liber';
import { createRunManager } from './runtime/run-manager';
import { createAgyLoginManager, type AgyLoginManager } from './agy-accounts';
import { createConnectorOAuthManager, type ConnectorOAuthManager } from './integrations/oauth';
import { buildDailyBrief } from './brief';
import { extractDocumentBuffer, MAX_EXTRACT_BYTES } from './chat/extract';
import { imagesOf, inlineOf, refsOf, skillIdOf } from './chat/input';
import { resolveRefs, type ResolvedRefs } from './chat/refs';
import { invokedSkill, SkillRefused } from './chat/skill';
import { isPushSubscription, type PushStore } from './push';
import { DesktopHub, isLockdownStatus, type ConnectorStatus, type DownstreamFrame, type SystemStatus } from './desktop';
import { attachGauntletView, createLocalGauntlet, generatePersonalRoast, type LocalGauntletConfig } from './gauntlet';
import { guardPipeReplaceRoastKit, guardPipeStartReleaseGauntlet, guardPipeStepGauntlet } from './guard-pipe';
import { compileInboxRules } from './inbox-rules';
import { mountArtifactRoutes } from './artifacts';
import { mountBrowserRoutes, type BrowserManager } from './browser';
import { mountDecisionRoutes, type DecisionRoutesDeps } from './decisions/routes';
import { mountJobRoutes, type JobRoutesDeps } from './jobs/routes';
import { mountResponsibilityRoutes, type ResponsibilityRoutesDeps } from './responsibilities/routes';
import { applyTightening, OPEN_STATUS, settle } from './lockdown';
import { createMemoryConsolidator, type MemoryConsolidator } from './memory-consolidator';
import { OperatorCapacity } from './operator/capacity';
import type { ConnectorTestResult } from './mirror';
import { createLockdownScheduler, type LockdownScheduler } from './scheduler';
import { createSettingsStore, type InboxRuleEntry, type LockdownConfig, type SettingsStore } from './settings';
import { mountSkillRoutes, type SkillRoutesDeps } from './skills/routes';
import { mountWorkspaceRoutes, type WorkspaceRoutesDeps } from './workspace/routes';
import { createThreadNamer, mountThreadRoutes, type ThreadNamer } from './threads';

export interface ServerDeps {
  readonly engine: Engine;
  readonly liber: Liber;
  /** Runs registered external connectors via packages/mirror and returns synced/summarized counts. */
  readonly syncMirror?: () => Promise<{ readonly synced: number; readonly summarized: number }>;
  /** Tests connectivity for one connector (live API probe or starter sync check). */
  readonly testConnector?: (connector: string) => Promise<ConnectorTestResult>;
  /** Verifies and ingests a signed external webhook payload into packages/mirror. */
  readonly handleWebhook?: (
    connector: string,
    request: { readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array },
  ) => Promise<{ readonly ingested: number; readonly summarized: number }>;
  /** Reports registered connector statuses (live vs starter, cursor, lastSyncAt). */
  readonly connectorStatuses?: () => readonly ConnectorStatus[];
  /** Human-readable backend chain names for `/api/v1/system`. */
  readonly backendNames?: readonly string[] | (() => readonly string[]);
  /** Optional shared settings & persona store (defaults to an in-memory instance). */
  readonly settings?: SettingsStore;
  /** Optional shared bearer token for remote/Tailscale access. When set, protects `/api/v1/*` except health & webhooks. */
  readonly authToken?: string;
  /** Optional directory containing built `@liberty/web` assets (`apps/web/dist`) to serve in production. */
  readonly staticDir?: string;
  /** Directory of nightly encrypted backups (`liberty-YYYY-MM-DD.tar.age`) that devices may download a copy of. */
  readonly backupDir?: string;
  /** Web Push to phones and browsers that turned notifications on. */
  readonly push?: PushStore;
  /** Toggle controlling Web Push notifications for detached live turns (default true). */
  readonly runsPushEnabled?: () => boolean;
  /** Signs more Google accounts in to agy from Settings (defaults to one running this server's agy). */
  readonly agyLogin?: AgyLoginManager;
  /** Interactive OAuth / Device Flow manager for external connectors (defaults to an internal instance). */
  readonly connectorOAuth?: ConnectorOAuthManager;
  /** Optional shared desktop hub (defaults to an internal instance). */
  readonly desktopHub?: DesktopHub;
  /** Optional callback receiving the autonomous Lockdown scheduler so hosts can run periodic ticks. */
  readonly onScheduler?: (scheduler: LockdownScheduler) => void;
  /** Browser origins allowed to call the API. Defaults to the local Vite dev server. */
  readonly corsOrigins?: readonly string[];
  /** `simulate` applies relayed tightening to the status itself, for dev runs with no PC guard attached. */
  readonly lockdown?: 'simulate' | 'relay';
  /** Optional timing override for the PC-local Lockdown unlock gauntlet (primarily for tests). */
  readonly gauntletConfig?: LocalGauntletConfig;
  /** Optional preconfigured background memory consolidator & epoch handoff compactor (primarily for tests). */
  readonly memoryConsolidator?: MemoryConsolidator;
  /** Optional background thread auto-namer (primarily for tests). */
  readonly threadNamer?: ThreadNamer;
  readonly capacity?: OperatorCapacity;
  /** Durable background jobs: `/api/v1/jobs`. Absent, the routes are not mounted. */
  readonly jobs?: JobRoutesDeps;
  /** Library outputs: `/api/v1/artifacts`. Absent, the routes are not mounted. Drafting uses `capacity`. */
  readonly artifacts?: ArtifactsService;
  /** The isolated script runner for the Library: `/api/v1/library/workspace`. Absent, the routes are not mounted. */
  readonly workspace?: WorkspaceRoutesDeps;
  /** Owner decisions and standing grants for external actions: `/api/v1/decisions`. Absent, the routes are not mounted. */
  readonly decisions?: DecisionRoutesDeps;
  /** Isolated Playwright/Chromium browser manager & approval routes: `/api/v1/browser/approvals`. */
  readonly browser?: BrowserManager;
  /** Standing responsibilities, reminders and review: `/api/v1/responsibilities` and friends. Absent, not mounted. */
  readonly responsibilities?: ResponsibilityRoutesDeps;
  /** Optional runner for owner-approved compiled SHA-256 executable skills (`POST /api/v1/skills/:id/run`). */
  readonly runSkill?: SkillRoutesDeps['runSkill'];
  /** How often an idle `/events` stream re-checks the feed for writes made by other processes. */
  readonly pollMs?: number;
  readonly keepaliveMs?: number;
  readonly now?: () => Date;
}

export const DEFAULT_CORS_ORIGINS = [
  'http://localhost:4174',
  'http://127.0.0.1:4174',
  'http://localhost:4180',
  'http://127.0.0.1:4180',
] as const;

class BadRequest extends Error {}
const bad = (message: string): never => {
  throw new BadRequest(message);
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE = /^[\w.:-]{1,64}$/;
const VIA: ReadonlySet<string> = new Set(['typed', 'voice', 'spotlight'] satisfies UserInput['via'][]);
const CONFIRMABLE: ReadonlySet<string> = new Set(['trigger.put', 'trigger.remove', 'outbox.send', 'policy.put', 'connector.put'] satisfies PrivilegedIntent['do'][]);
const AGENT_STATES: ReadonlySet<string> = new Set(['working', 'waiting', 'idle', 'done']);

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

/** Text files worth compressing: the app's script alone is over a megabyte, and a phone may be on a slow link. */
const COMPRESSIBLE: ReadonlySet<string> = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg']);
const brotli = promisify(brotliCompress);
const gzipped = promisify(gzip);

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, what: string): Obj => (isObj(v) ? v : bad(`${what} must be an object`));
const uuid = <T extends string>(v: unknown, what: string): T => (typeof v === 'string' && UUID.test(v) ? (v as T) : bad(`${what} must be a uuid`));

function version(raw: string | undefined): StateVersion {
  const n = Number(raw ?? '0');
  return Number.isSafeInteger(n) && n >= 0 ? (n as StateVersion) : bad('since must be a non-negative integer');
}

export function streamOf(raw: unknown): StreamRef {
  const s = obj(raw, 'stream');
  switch (s['stream']) {
    case 'companion':
      return { stream: 'companion' };
    case 'space':
      return { stream: 'space', spaceId: uuid(s['spaceId'], 'stream.spaceId') };
    case 'thread':
      return { stream: 'thread', threadId: uuid(s['threadId'], 'stream.threadId'), spaceId: s['spaceId'] == null ? null : uuid(s['spaceId'], 'stream.spaceId') };
    default:
      return bad('stream.stream must be companion, space or thread');
  }
}

function streamFromQuery(q: (k: string) => string | undefined): StreamRef {
  return streamOf({ stream: q('stream'), spaceId: q('spaceId'), threadId: q('threadId') });
}

function inputOf(raw: unknown): UserInput {
  const i = obj(raw, 'input');
  const images = imagesOf(i['images']);
  const hasImages = Boolean(images && images.length > 0);
  const text =
    typeof i['text'] === 'string' && (i['text'].trim() !== '' || hasImages)
      ? i['text']
      : bad('input.text must be non-empty');
  const via = i['via'] === undefined ? 'typed' : typeof i['via'] === 'string' && VIA.has(i['via']) ? (i['via'] as UserInput['via']) : bad('input.via is invalid');
  const mode = i['mode'] === undefined ? undefined : i['mode'] === 'plan' ? ('plan' as const) : bad('input.mode must be plan');
  const refs = refsOf(i['refs']);
  const skillId = skillIdOf(i['skillId']);
  const inline = inlineOf(i['inline'], text, refs, skillId);
  return {
    text,
    via,
    clientMessageId: uuid<CommandId>(i['clientMessageId'], 'input.clientMessageId'),
    ...(mode ? { mode } : {}),
    ...(refs ? { refs } : {}),
    ...(skillId ? { skillId } : {}),
    ...(inline ? { inline } : {}),
    ...(hasImages ? { images } : {}),
  };
}

function confirmRefOf(raw: unknown): ConfirmRef | undefined {
  if (raw === undefined) return undefined;
  const r = obj(raw, 'confirmRef');
  const ledgerId = uuid<LedgerId>(r['ledgerId'], 'confirmRef.ledgerId');
  const partIndex = r['partIndex'];
  if (typeof partIndex !== 'number' || !Number.isSafeInteger(partIndex) || partIndex < 0) {
    return bad('confirmRef.partIndex must be a non-negative integer');
  }
  return { ledgerId, partIndex };
}

function confirmSummaryOf(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string' || raw.length > 500) return bad('summary must be text of at most 500 characters');
  return raw;
}

function decisionOf(raw: unknown): Decision {
  const d = obj(raw, 'decision');
  if (d['accept'] === false) return { accept: false };
  if (d['accept'] !== true) bad('decision.accept must be a boolean');
  return d['retyped'] === undefined ? { accept: true } : { accept: true, retyped: obj(d['retyped'], 'decision.retyped') };
}

function forgetOf(raw: unknown): ForgetTarget {
  const t = obj(raw, 'target');
  if (t['kind'] !== 'ledger' && t['kind'] !== 'card') return bad('kind must be ledger or card');
  return { kind: t['kind'], id: uuid(t['id'], 'id') } as ForgetTarget;
}

function safeTokenEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return bad('body must be JSON');
  }
}

/** Wakes every idle `/events` stream the moment this process writes. */
class ChangeHub {
  readonly #waiting = new Set<() => void>();
  poke(): void {
    for (const wake of this.#waiting) wake();
    this.#waiting.clear();
  }
  wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#waiting.delete(done);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.#waiting.add(done);
      signal.addEventListener('abort', done, { once: true });
    });
  }
}

export type Env = { Variables: { user: UserPort; auth: DeviceAuth; deviceId: string } };

export function createServerApp(deps: ServerDeps): Hono<Env> {
  const { engine, liber } = deps;
  const nowDate = () => deps.now?.() ?? new Date();
  const now = () => nowDate().toISOString() as Instant;
  const pollMs = deps.pollMs ?? 2_000;
  const keepaliveMs = deps.keepaliveMs ?? 15_000;
  const settings = deps.settings ?? createSettingsStore();
  const hub = new ChangeHub();
  const connectorOAuth =
    deps.connectorOAuth ??
    createConnectorOAuthManager({
      settings,
      onConnected: () => hub.poke(),
    });
  const desktop = deps.desktopHub ?? new DesktopHub();
  const auths = new Map<string, DeviceAuth>();
  const requiredToken = deps.authToken?.trim() ?? '';
  let lockdown: LockdownStatus = OPEN_STATUS;
  const localGauntlet = createLocalGauntlet(deps.gauntletConfig);
  const capacity = deps.capacity ?? new OperatorCapacity(settings);
  const handoffEngine =
    'sessionHandoffCandidate' in deps.engine && 'saveEpochHandoff' in deps.engine
      ? (deps.engine as LibertyEngine)
      : undefined;
  const memoryConsolidator =
    deps.memoryConsolidator ??
    createMemoryConsolidator({
      backends: () => [settings.backends()[0]],
      mayRun: async () => {
        if (settings.backends()[0].id !== 'pc_agy_acp') return settings.get().ai.provider !== 'auto';
        return capacity.check().then(() => true, () => false);
      },
      isEnabled: () => settings.get().persona.autoMemory,
      ...(handoffEngine ? { engine: handoffEngine } : {}),
      onSaved: () => hub.poke(),
      onLog: (line) => process.stdout.write(`[liberty] ${line}\n`),
    });
  const threadNamer =
    deps.threadNamer ??
    createThreadNamer({
      settings: () => settings.get().ai,
      backends: () => settings.backends(),
      mayUseAgyBackground: () => capacity.check().then(() => true, () => false),
      onRenamed: () => hub.poke(),
      onLog: (line) => process.stdout.write(`[liberty] ${line}\n`),
    });

  const app = new Hono<Env>();
  app.use(
    '*',
    cors({
      origin: [...(deps.corsOrigins ?? DEFAULT_CORS_ORIGINS)],
      allowHeaders: ['content-type', 'accept', 'x-liberty-device', 'authorization'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  app.onError((error, c) => {
    if (error instanceof SkillRefused) return c.json({ error: error.message }, error.status);
    if (error instanceof BadRequest || error instanceof TypeError) return c.json({ error: error.message }, 400);
    if (error.message.startsWith('no such ') || error.message.startsWith('unknown connector ')) return c.json({ error: error.message }, 404);
    if (/signature|hmac|unauthorized/i.test(error.message)) return c.json({ error: error.message }, 401);
    console.error('[liberty] request failed', error);
    return c.json({ error: error.message }, 500);
  });

  app.get('/api/v1/health', (c) => c.json({ ok: true, at: now(), quarantined: liber.quarantined() }));

  /** External webhooks authenticate via their own per-connector HMAC signature, not device bearer auth. */
  app.post('/api/v1/webhooks/:connector', async (c) => {
    if (!deps.handleWebhook) return c.json({ error: 'webhooks are not configured' }, 501);
    const connector = c.req.param('connector');
    const rawBody = new Uint8Array(await c.req.arrayBuffer());
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const res = await deps.handleWebhook(connector, { headers, body: rawBody });
    hub.poke();
    return c.json({ ok: true, ...res });
  });

  /** Google OAuth 2.0 browser redirect lands here without bearer auth headers. */
  app.get('/api/v1/connectors/oauth/callback', async (c) => {
    const state = c.req.query('state');
    const code = c.req.query('code');
    const error = c.req.query('error');
    const errorDescription = c.req.query('error_description');
    const outcome = await connectorOAuth.handleCallback({
      ...(state !== undefined ? { state } : {}),
      ...(code !== undefined ? { code } : {}),
      ...(error !== undefined ? { error } : {}),
      ...(errorDescription !== undefined ? { errorDescription } : {}),
    });
    if (outcome.ok) hub.poke();
    return c.html(connectorOAuth.renderCallbackHtml(outcome), outcome.ok ? 200 : 400);
  });

  /** Device auth + optional shared bearer token (for Tailscale / VPS exposure). */
  app.use('/api/v1/*', async (c, next) => {
    if (requiredToken !== '') {
      const authHeader = c.req.header('authorization') ?? '';
      const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      const queryToken = c.req.query('token') ?? '';
      const provided = bearer || queryToken;
      if (!provided || !safeTokenEqual(provided, requiredToken)) {
        return c.json({ error: 'unauthorized' }, 401);
      }
    }
    const device = c.req.header('x-liberty-device') ?? c.req.query('device') ?? 'web';
    if (!DEVICE.test(device)) return c.json({ error: 'x-liberty-device is invalid' }, 400);
    let auth = auths.get(device);
    if (!auth) auths.set(device, (auth = mintDeviceAuth(device as DeviceId)));
    c.set('auth', auth);
    c.set('deviceId', device);
    c.set('user', engine.user(auth));
    await next();
  });

  const settledLockdown = (): LockdownStatus => {
    const d = nowDate();
    const at = d.toISOString() as Instant;
    const current = settle(lockdown, at);
    lockdown = current;
    settings.reconcileLockHistory(current, at);
    return attachGauntletView(current, localGauntlet, d.getTime());
  };

  const tighten = async (user: UserPort, raw: unknown, source: 'manual' | 'schedule' | 'liber' = 'manual') => {
    const parsed = parseTighteningEdits(raw);
    if ('issues' in parsed) return bad(parsed.issues.join('; '));
    const at = now();
    const edits: NonEmpty<TighteningEdit> = clampRemoteTighten(parsed, at);
    for (const edit of edits) {
      if (edit.edit === 'lock.start') {
        const mins = Math.max(1, Math.round((Date.parse(edit.until) - Date.parse(at)) / 60_000));
        settings.appendLockHistory({
          preset: edit.preset,
          startedAt: at,
          until: edit.until,
          minutes: mins,
          why: edit.why ?? 'Manual session',
          outcome: 'active',
          source,
        });
      } else if (edit.edit === 'lock.extend') {
        const mins = Math.max(1, Math.round((Date.parse(edit.until) - Date.parse(at)) / 60_000));
        settings.appendLockHistory({
          preset: lockdown.lock.state === 'locked' ? lockdown.lock.preset : 'focus',
          startedAt: at,
          until: edit.until,
          minutes: mins,
          why: 'Extended active lock',
          outcome: 'extended',
          source,
        });
      }
    }
    const relayed = await user.relayTighten(edits);
    const delivered = desktop.push({ type: 'remote_tighten', edits });
    if (delivered > 0) {
      return { result: 'applied' as const, status: settle(lockdown, at) };
    }
    if (deps.lockdown === 'relay') return { result: relayed, status: settle(lockdown, at) };
    lockdown = applyTightening(lockdown, edits, at);
    await engine.device(mintDeviceAuth('dev-guard' as DeviceId)).replicateLockdown(lockdown);
    hub.poke();
    return { result: 'applied' as const, status: lockdown };
  };

  const scheduler = createLockdownScheduler({
    getConfig: () => settings.getLockdownConfig(),
    getLockdown: () => settledLockdown(),
    onTick: (at) => {
      const current = settle(lockdown, at);
      lockdown = current;
      settings.reconcileLockHistory(current, at);
    },
    arm: async (edits) => {
      const user = engine.user(mintDeviceAuth('server-scheduler' as DeviceId));
      await tighten(user, edits, 'schedule');
    },
  });
  deps.onScheduler?.(scheduler);

  app.get('/api/v1/system', (c) => {
    const resolvedBackends = typeof deps.backendNames === 'function' ? deps.backendNames() : (deps.backendNames ?? settings.backendNames());
    const sched = scheduler.status(nowDate());
    const currentLock = settledLockdown();
    const enforcing =
      desktop.guardConnected &&
      currentLock.enforcers.some((e) => e.healthy && e.name !== 'dev-simulator' && !/dry|noop|sim/i.test(e.name));
    const status: SystemStatus = {
      ok: true,
      at: now(),
      liber: {
        backends: resolvedBackends,
        quarantined: liber.quarantined(),
      },
      lockdown: {
        mode: deps.lockdown === 'relay' ? 'relay' : 'simulate',
        guardConnected: desktop.guardConnected,
        guardDevice: desktop.guardDevice,
        lastReplicaAt: desktop.lastReplicaAt,
        enforcing,
        scheduler: sched,
      },
      connectors: deps.connectorStatuses?.() ?? [],
      agents: desktop.agents(nowDate().getTime()),
    };
    return c.json(status);
  });

  // Encrypted nightly backups: a PC keeps its own copy so losing the server never loses the data.
  // The files are age-encrypted to a key that never lives on the server.
  const BACKUP_NAME = /^liberty-\d{4}-\d{2}-\d{2}\.tar\.age$/;
  const backupNames = async (): Promise<string[]> => {
    if (!deps.backupDir) return [];
    const names = await readdir(deps.backupDir).catch(() => [] as string[]);
    return names.filter((n) => BACKUP_NAME.test(n)).sort();
  };
  app.get('/api/v1/backups', async (c) => {
    const names = await backupNames();
    return c.json({ latest: names.at(-1) ?? null, count: names.length });
  });
  app.get('/api/v1/backups/:name', async (c) => {
    const name = c.req.param('name');
    if (!deps.backupDir || !BACKUP_NAME.test(name) || !(await backupNames()).includes(name)) return c.json({ error: 'no such backup' }, 404);
    const data = await readFile(join(deps.backupDir, name));
    return c.body(data, 200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
  });

  // Notifications: a device subscribes once from Settings; the server sends briefs and tests to every device.
  app.get('/api/v1/push', (c) => c.json(deps.push ? { available: true, publicKey: deps.push.publicKey(), devices: deps.push.count() } : { available: false, publicKey: null, devices: 0 }));
  app.post('/api/v1/push/subscribe', async (c) => {
    if (!deps.push) return c.json({ error: 'notifications are not set up on this server' }, 404);
    const b = obj(await body(c), 'body');
    if (!isPushSubscription(b['subscription'])) bad('subscription must be a PushSubscription with an https endpoint and keys');
    deps.push.subscribe(b['subscription'] as Parameters<PushStore['subscribe']>[0], c.req.header('x-liberty-device') ?? 'web');
    return c.json({ ok: true, devices: deps.push.count() });
  });
  app.post('/api/v1/push/unsubscribe', async (c) => {
    if (!deps.push) return c.json({ ok: true, devices: 0 });
    const b = obj(await body(c), 'body');
    if (typeof b['endpoint'] !== 'string') bad('endpoint must be a string');
    deps.push.unsubscribe(b['endpoint'] as string);
    return c.json({ ok: true, devices: deps.push.count() });
  });
  app.post('/api/v1/push/test', async (c) => {
    if (!deps.push) return c.json({ error: 'notifications are not set up on this server' }, 404);
    const res = await deps.push.send({ title: 'Liberty', body: 'Notifications are on. Your briefs will arrive here.', url: '/?room=today', tag: 'test' });
    return c.json(res);
  });

  app.get('/api/v1/settings', (c) => c.json(settings.publicView()));

  app.put('/api/v1/settings', async (c) => {
    const updated = settings.updateSettings(await body(c));
    return c.json(updated);
  });

  app.post('/api/v1/research/search/test', async (c) => {
    const request = obj(await body(c), 'body');
    const provider = SEARCH_PROVIDERS.find(id => id === request.provider);
    if (!provider) return c.json({ error: 'Unknown search provider' }, 400);
    return c.json(await testSearch(settings.get().search, provider, c.req.raw.signal));
  });

  app.post('/api/v1/settings/test-backend', async (c) => {
    return c.json(await settings.testBackend());
  });

  const agyLogin = deps.agyLogin ?? createAgyLoginManager({ agyBin: () => settings.agyBin() });
  const profileOf = (b: Obj): string => (typeof b['geminiDir'] === 'string' && b['geminiDir'].trim() ? b['geminiDir'].trim() : bad('geminiDir must be a string'));
  const accountsView = () => ({ active: settings.publicView().ai.agyAcp.geminiDir, accounts: settings.agyAccounts() });

  app.get('/api/v1/agy/accounts', (c) => c.json(accountsView()));
  app.get('/api/v1/agy/usage', async (c) => c.json({ usage: await settings.agyUsage(c.req.query('fresh') === '1') }));
  app.post('/api/v1/agy/accounts/use', async (c) => {
    settings.useAgyAccount(profileOf(obj(await body(c), 'body')));
    return c.json(accountsView());
  });
  app.post('/api/v1/agy/accounts/remove', async (c) => {
    settings.removeAgyAccount(profileOf(obj(await body(c), 'body')));
    return c.json(accountsView());
  });
  app.post('/api/v1/agy/login', async (c) => {
    try {
      return c.json(await agyLogin.start());
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 502);
    }
  });
  app.post('/api/v1/agy/login/:id', async (c) => {
    const b = obj(await body(c), 'body');
    if (typeof b['code'] !== 'string') bad('code must be a string');
    try {
      const account = await agyLogin.finish(c.req.param('id'), b['code'] as string);
      return c.json({ account, ...accountsView() });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  });
  app.delete('/api/v1/agy/login/:id', (c) => {
    agyLogin.cancel(c.req.param('id'));
    return c.json({ ok: true });
  });

  /** Wipes all user items, chat history, mirror cards, proposals, and lock history so the user can start clean. */
  app.post('/api/v1/workspace/reset', async (c) => {
    const b = obj(await body(c), 'body');
    if (b['confirm'] !== true) bad('confirm must be true');
    const maybeEngine = engine as Partial<LibertyEngine>;
    if (typeof maybeEngine.resetWorkspace !== 'function') {
      return c.json({ error: 'workspace reset is not supported by this engine' }, 501);
    }
    const res = await maybeEngine.resetWorkspace();
    localGauntlet.clear();
    memoryConsolidator.clear();
    lockdown = OPEN_STATUS;
    settings.clearLockHistory();
    hub.poke();
    return c.json({ ok: true, version: res.version });
  });

  app.get('/api/v1/connectors/config', (c) => c.json({ connectors: settings.publicConnectorsConfig() }));

  app.put('/api/v1/connectors/config', async (c) => {
    const updated = settings.updateConnectorSecrets(await body(c));
    return c.json({ connectors: updated });
  });

  app.post('/api/v1/connectors/:id/test', async (c) => {
    const id = c.req.param('id');
    if (!deps.testConnector) return c.json({ error: 'connectors are not configured' }, 501);
    const result = await deps.testConnector(id);
    hub.poke();
    return c.json(result);
  });

  app.post('/api/v1/connectors/:id/oauth/start', async (c) => {
    const id = c.req.param('id');
    const rawText = (await c.req.text()).trim();
    let rawJson: unknown = {};
    if (rawText !== '') {
      try {
        rawJson = JSON.parse(rawText);
      } catch {
        bad('body must be JSON');
      }
    }
    const b = obj(rawJson, 'body');
    const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
    const host = c.req.header('x-forwarded-host')?.split(',')[0]?.trim() ?? c.req.header('host')?.trim();
    const fallbackOrigin = proto && host ? `${proto}://${host}` : new URL(c.req.url).origin;
    const clientId = typeof b['clientId'] === 'string' ? b['clientId'] : undefined;
    const clientSecret = typeof b['clientSecret'] === 'string' ? b['clientSecret'] : undefined;
    const origin = typeof b['origin'] === 'string' && b['origin'].trim() !== '' ? b['origin'].trim() : fallbackOrigin;
    const res = await connectorOAuth.start(id, {
      ...(clientId !== undefined ? { clientId } : {}),
      ...(clientSecret !== undefined ? { clientSecret } : {}),
      origin,
    });
    return c.json(res);
  });

  app.post('/api/v1/connectors/:id/oauth/poll', async (c) => {
    const id = c.req.param('id');
    const b = obj(await body(c), 'body');
    if (typeof b['flowId'] !== 'string' || b['flowId'].trim() === '') bad('flowId must be a string');
    const res = await connectorOAuth.poll(id, b['flowId'] as string);
    if (res.status === 'connected') {
      hub.poke();
      return c.json({ ...res, connectors: settings.publicConnectorsConfig() });
    }
    return c.json(res);
  });

  app.post('/api/v1/connectors/:id/oauth/complete', async (c) => {
    const id = c.req.param('id');
    const b = obj(await body(c), 'body');
    if (typeof b['flowId'] !== 'string' || b['flowId'].trim() === '') bad('flowId must be a string');
    if (typeof b['codeOrUrl'] !== 'string' || b['codeOrUrl'].trim() === '') bad('codeOrUrl must be a string');
    const res = await connectorOAuth.completeManual(id, b['flowId'] as string, b['codeOrUrl'] as string);
    hub.poke();
    return c.json({ ...res, connectors: settings.publicConnectorsConfig() });
  });

  app.post('/api/v1/connectors/:id/disconnect', (c) => {
    const id = c.req.param('id');
    connectorOAuth.disconnect(id);
    hub.poke();
    return c.json({ connectors: settings.publicConnectorsConfig() });
  });

  app.get('/api/v1/inbox/rules', (c) => c.json({ rules: settings.getInboxRules() }));

  app.put('/api/v1/inbox/rules', async (c) => {
    const b = obj(await body(c), 'body');
    if (!Array.isArray(b['rules'])) bad('rules must be an array');
    const saved = settings.setInboxRules(b['rules'] as readonly InboxRuleEntry[]);
    let rescored = { checked: 0, updated: 0 };
    const maybeEngine = engine as Partial<LibertyEngine>;
    if (typeof maybeEngine.rescoreCards === 'function') {
      rescored = await maybeEngine.rescoreCards((connector) => compileInboxRules(saved, connector), now());
      if (rescored.updated > 0) hub.poke();
    }
    return c.json({ rules: saved, rescored });
  });

  app.get('/api/v1/lockdown/config', (c) => {
    settledLockdown();
    return c.json(settings.getLockdownConfig());
  });

  app.put('/api/v1/lockdown/config', async (c) => {
    const b = obj(await body(c), 'body');
    const saved = settings.setLockdownConfig(b as Partial<LockdownConfig>);
    await scheduler.tick(nowDate());
    return c.json(saved);
  });

  app.post('/api/v1/lockdown/scheduler/tick', async (c) => {
    const result = await scheduler.tick(nowDate());
    return c.json({ ...result, status: scheduler.status(nowDate()), lockdown: settledLockdown() });
  });

  app.get('/api/v1/brief', async (c) => {
    const brief = await buildDailyBrief({
      user: c.var.user,
      lockdown: settledLockdown(),
      lockdownConfig: settings.getLockdownConfig(),
      scheduler: scheduler.status(nowDate()),
      agents: desktop.agents(nowDate().getTime()),
      nowDate: nowDate(),
      ...(c.req.query('kind') ? { kind: c.req.query('kind') } : {}),
    });
    return c.json(brief);
  });

  const jobsService: JobsService | undefined =
    deps.jobs?.service ?? ('jobs' in engine ? (engine as Engine & { readonly jobs?: JobsService }).jobs : undefined);
  const runManager = createRunManager({
    liber,
    engine: jobsService ? { ...engine, jobs: jobsService } : engine,
    capacity,
    memoryConsolidator,
    hub,
    ...(deps.push ? { push: deps.push } : {}),
    ...(deps.runsPushEnabled ? { pushEnabled: deps.runsPushEnabled } : {}),
  });

  const turn = async (
    c: Context<Env>,
    ticket: TurnTicket,
    stream: StreamRef,
    turnContext?: TurnContext,
    userTextForMemory?: string,
    titleTarget?: { readonly stream: StreamRef; readonly userText: string },
  ) => {
    const userPort = c.var.user;
    const summary = await runManager.start({
      ticket,
      stream,
      spaceId: turnContext?.spaceId ?? null,
      userText: userTextForMemory ?? titleTarget?.userText,
      turnContext,
      onComplete: async (done) => {
        if (!done.message || done.message.interrupted || done.message.label === 'external') return;
        const assistantText = done.message.parts
          .filter((p): p is Extract<ReplyPart, { readonly part: 'text' }> => p.part === 'text')
          .map((p) => p.text)
          .join('\n');
        if (userTextForMemory) {
          memoryConsolidator.enqueue({
            user: userPort,
            userText: userTextForMemory,
            assistantText,
            label: done.message.label,
            interrupted: done.message.interrupted,
            liberTouchedMemory: done.liberTouchedMemory,
            changedMemoryIds: done.changedMemoryIds,
          });
        }
        memoryConsolidator.enqueueHandoff(ticket.session);
        if (titleTarget) {
          threadNamer.enqueue({
            user: userPort,
            stream: titleTarget.stream,
            userText: titleTarget.userText,
            assistantText,
          });
        }
      },
    });
    return streamSSE(
      c,
      async (sse) => {
        await runManager.stream(summary.runId, 0, sse, true);
      },
      async (error, sse) => {
        console.error('[liberty] turn failed', error);
        await sse.writeSSE({ event: 'turn', data: JSON.stringify({ ev: 'interrupted', why: 'backend_lost' }) });
      },
    );
  };

  function appendViewContext(lines: string[], raw: Record<string, unknown>) {
    const fields = [
      ['room', 'room'], ['spaceName', 'space', 'spaceId'], ['tab', 'tab'],
      ['trackGoal', 'learn track', 'trackId'], ['subskillName', 'subskill', 'subskillId'], ['itemTitle', 'open item'],
      ['activeArtifactTitle', 'open artifact', 'activeArtifactId'],
    ] as const;
    for (const [key, label, idKey] of fields) {
      const value = raw[key];
      if (typeof value !== 'string' || !value) continue;
      const id = idKey ? raw[idKey] : null;
      lines.push(label + ': ' + value + (typeof id === 'string' ? ' (' + id + ')' : ''));
    }
    if (typeof raw['activeArtifactId'] === 'string' && raw['activeArtifactId'] && typeof raw['activeArtifactKind'] === 'string') {
      const rev = typeof raw['activeArtifactRev'] === 'number' ? ` rev ${String(raw['activeArtifactRev'])}` : '';
      lines.push(`artifact meta: ${raw['activeArtifactKind']}${rev}`);
    }
  }

  function chatContext(raw: unknown, stream?: StreamRef): TurnContext {
    const rawCtx = isObj(raw) ? raw : null;
    const room = rawCtx && typeof rawCtx['room'] === 'string' ? rawCtx['room'] : undefined;
    const rawSpaceId = rawCtx && typeof rawCtx['spaceId'] === 'string' && UUID.test(rawCtx['spaceId']) ? (rawCtx['spaceId'] as SpaceId) : null;
    const spaceId: SpaceId | null = stream?.stream === 'space' ? stream.spaceId : rawSpaceId;
    const nowD = nowDate();
    const localClock = `${nowD.toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })} ${String(nowD.getHours()).padStart(2, '0')}:${String(nowD.getMinutes()).padStart(2, '0')}`;
    const ctxLines: string[] = [`local time: ${localClock}`];
    const currentLock = settledLockdown();
    if (currentLock.lock.state === 'locked') {
      ctxLines.push(`lockdown: LOCKED (${currentLock.lock.preset}) until ${currentLock.lock.until} — why: "${currentLock.lock.why}"`);
    }
    const liveAgents = desktop.agents(nowD.getTime()).filter((a) => a.state === 'working' || a.state === 'waiting');
    if (liveAgents.length > 0) {
      ctxLines.push(`coding agents: ${liveAgents.map((a) => `${a.agent}=${a.state}`).join(', ')}`);
    }
    if (rawCtx) appendViewContext(ctxLines, rawCtx);
    const personaContext = settings.personaPrompt(room);
    return {
      ...(ctxLines.length > 0 ? { viewContext: ctxLines.join(' | ') } : {}),
      ...(personaContext ? { personaContext } : {}),
      ...(spaceId ? { spaceId } : {}),
    };
  }

  mountThreadRoutes(app, {
    turn: (c, ticket, raw, stream) => turn(c, ticket, stream ?? { stream: 'companion' }, chatContext(raw, stream)),
    allowedJobs: () => deps.jobs && deps.jobs.admit?.() !== false ? deps.jobs.kinds() : [],
    onJob: () => {
      deps.jobs?.hub?.poke();
      deps.jobs?.runner?.poke();
    },
    poke: () => hub.poke(),
    temporary: {
      backends: () => settings.backends(),
      persona: () => settings.personaPrompt() || undefined,
      busy: (on) => capacity.foreground(on),
    },
  });
  if (deps.jobs) mountJobRoutes(app, deps.jobs, { pollMs, keepaliveMs, onChange: () => hub.poke() });
  if (deps.workspace) mountWorkspaceRoutes(app, deps.workspace);
  if (typeof engine.skills === 'function') {
    mountSkillRoutes(app, {
      skills: (auth) => engine.skills(auth),
      ...(deps.runSkill ? { runSkill: deps.runSkill } : {}),
      autoMemory: () => settings.get().persona.autoMemory,
      now: nowDate,
      onChange: () => hub.poke(),
    });
  }
  if (deps.artifacts) mountArtifactRoutes(app, { service: deps.artifacts, capacity, onChange: () => hub.poke() });
  if (deps.decisions) mountDecisionRoutes(app, deps.decisions);
  if (deps.browser) mountBrowserRoutes(app, deps.browser.approvals);
  if (deps.responsibilities) mountResponsibilityRoutes(app, deps.responsibilities);

  app.get('/api/v1/changes', async (c) => c.json(await c.var.user.changes(version(c.req.query('since')))));

  app.get('/api/v1/cards', async (c) => {
    const rawSpace = c.req.query('spaceId');
    const spaceId = rawSpace ? uuid<ItemId<'space'>>(rawSpace, 'spaceId') : undefined;
    const cards = await c.var.user.cards(spaceId);
    return c.json({ cards: cards.map(serializeCardView) });
  });

  app.post('/api/v1/mirror/sync', async (c) => {
    if (!deps.syncMirror) return c.json({ synced: 0, summarized: 0 });
    const res = await deps.syncMirror();
    hub.poke();
    return c.json(res);
  });

  app.get('/api/v1/events', (c) => {
    const since = version(c.req.query('since'));
    const user = c.var.user;
    return streamSSE(c, async (sse) => {
      const gone = new AbortController();
      sse.onAbort(() => gone.abort());
      let cursor = since;
      let quietSince = Date.now();
      await sse.write(': live\n\n');
      while (!gone.signal.aborted) {
        const delta = await user.changes(cursor);
        if (delta.to > cursor || delta.reset) {
          await sse.writeSSE({ event: 'delta', data: JSON.stringify(delta) });
          cursor = delta.to;
          quietSince = Date.now();
        } else if (Date.now() - quietSince >= keepaliveMs) {
          await sse.write(': keepalive\n\n');
          quietSince = Date.now();
        }
        await hub.wait(Math.min(pollMs, keepaliveMs), gone.signal);
      }
    });
  });

  /** Sealed downstream SSE stream for the Windows `liberty-shell` daemon. */
  app.get('/api/v1/desktop/downstream', (c) => {
    const device = c.var.deviceId;
    return streamSSE(c, async (sse) => {
      const gone = new AbortController();
      sse.onAbort(() => gone.abort());
      const queue: DownstreamFrame[] = [];
      let wake: (() => void) | null = null;
      const notify = () => {
        const fn = wake;
        wake = null;
        fn?.();
      };
      const unsubscribe = desktop.subscribe(device, (frame) => {
        queue.push(frame);
        notify();
      });
      await sse.write(': connected\n\n');
      try {
        while (!gone.signal.aborted) {
          while (queue.length > 0 && !gone.signal.aborted) {
            const frame = queue.shift()!;
            await sse.writeSSE({ event: 'downstream', data: JSON.stringify(frame) });
          }
          if (gone.signal.aborted) break;
          await new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
              wake = null;
              resolve();
            }, keepaliveMs);
            const done = () => {
              clearTimeout(timer);
              wake = null;
              resolve();
            };
            wake = done;
            gone.signal.addEventListener('abort', done, { once: true });
          });
          if (queue.length === 0 && !gone.signal.aborted) {
            await sse.write(': keepalive\n\n');
          }
        }
      } finally {
        unsubscribe();
      }
    });
  });

  /** Sealed upstream receiver for `liberty-shell` (agent hooks, lock replicas, privacy-safe aggregates). */
  app.post('/api/v1/desktop/upstream', async (c) => {
    const b = obj(await body(c), 'upstream message');
    const type = b['type'];
    const at = now();
    switch (type) {
      case 'agent': {
        const ev = obj(b['event'], 'event');
        const agent = typeof ev['agent'] === 'string' && ev['agent'].trim() !== '' ? ev['agent'] : bad('event.agent must be non-empty');
        const rawState = typeof ev['state'] === 'string' ? ev['state'] : '';
        const state = AGENT_STATES.has(rawState) ? (rawState as 'working' | 'waiting' | 'idle' | 'done') : bad('event.state is invalid');
        const summary = typeof ev['summary'] === 'string' ? ev['summary'] : '';
        const activity = typeof b['activity'] === 'string' ? b['activity'] : '';
        desktop.recordAgent({ agent, state, summary, activity, at });
        hub.poke();
        return c.json({ ok: true });
      }
      case 'lock_replica': {
        const rawStatus = b['status'];
        if (!isLockdownStatus(rawStatus)) return bad('status.lock is invalid');
        lockdown = rawStatus;
        settings.reconcileLockHistory(rawStatus, at);
        desktop.recordReplica(c.var.deviceId, at);
        await engine.device(c.var.auth).replicateLockdown(rawStatus);
        hub.poke();
        return c.json({ ok: true });
      }
      case 'aggregate': {
        const agg = obj(b['dayAggregate'], 'dayAggregate') as unknown as DayAggregate;
        await engine.device(c.var.auth).aggregate(agg);
        return c.json({ ok: true });
      }
      case 'drift':
      case 'first_unlock':
      case 'late_night':
        return c.json({ ok: true });
      default:
        return bad(`unknown upstream message type ${String(type)}`);
    }
  });

  app.post('/api/v1/submit', async (c) => {
    const set = obj(await body(c), 'change set');
    uuid(set['commandId'], 'commandId');
    if (!Array.isArray(set['ops']) || set['ops'].length === 0) bad('ops must be a non-empty array');
    const outcome = await c.var.user.submit(set as never);
    hub.poke();
    return c.json(outcome);
  });

  app.post('/api/v1/undo', async (c) => {
    const b = obj(await body(c), 'body');
    const only = b['onlyItemId'] == null ? undefined : uuid<ItemId>(b['onlyItemId'], 'onlyItemId');
    const outcome = await c.var.user.undo(uuid(b['targetCommandId'], 'targetCommandId'), uuid(b['undoCommandId'], 'undoCommandId'), only);
    hub.poke();
    return c.json(outcome);
  });

  app.post('/api/v1/proposals/:id/decide', async (c) => {
    const outcome = await c.var.user.decide(uuid(c.req.param('id'), 'proposal id'), decisionOf(await body(c)));
    hub.poke();
    return c.json(outcome);
  });

  app.post('/api/v1/forget', async (c) => {
    const report = await c.var.user.forget(forgetOf(await body(c)));
    hub.poke();
    return c.json(report);
  });

  app.post('/api/v1/items/:id/resolve-review', async (c) => {
    const choice = obj(await body(c), 'body')['choice'];
    if (choice !== 'keep' && choice !== 'delete') bad('choice must be keep or delete');
    await c.var.user.resolveReview(uuid(c.req.param('id'), 'item id'), choice as 'keep' | 'delete');
    hub.poke();
    return c.json({ ok: true });
  });

  /** A confirm card drafted as `lock.tighten` goes to the lockdown bridge, like the Lockdown room's own button. */
  app.post('/api/v1/confirm', async (c) => {
    const raw = obj(await body(c), 'intent');
    const confirmRef = confirmRefOf(raw['confirmRef']);
    const summary = confirmSummaryOf(raw['summary']);
    const intent = raw['intent'] !== undefined ? obj(raw['intent'], 'intent') : raw;
    if (intent['do'] === 'lock.tighten') {
      const parsed = parseTighteningEdits(intent['edits']);
      if ('issues' in parsed) bad(parsed.issues.join('; '));
      if (confirmRef) {
        const res = await c.var.user.resolveConfirm(confirmRef, 'confirmed', summary, 'lock.tighten');
        if (res.alreadyResolved) {
          if (res.status === 'skipped') {
            return c.json({ why: 'invalid', issues: ['This action was already skipped.'] });
          }
          return c.json({ applied: true, status: 'confirmed', alreadyResolved: true });
        }
        await tighten(c.var.user, intent['edits'], 'liber');
        hub.poke();
        return c.json({ applied: true, status: 'confirmed', alreadyResolved: false });
      }
      await tighten(c.var.user, intent['edits'], 'liber');
      return c.json({ applied: true });
    }
    if (typeof intent['do'] !== 'string' || !CONFIRMABLE.has(intent['do'])) bad('unknown intent');
    const outcome = await c.var.user.confirm(intent as PrivilegedIntent, confirmRef, summary);
    if (confirmRef) hub.poke();
    return c.json(outcome);
  });

  app.post('/api/v1/confirm/skip', async (c) => {
    const raw = obj(await body(c), 'body');
    const confirmRef =
      raw['confirmRef'] !== undefined
        ? confirmRefOf(raw['confirmRef'])
        : raw['ledgerId'] !== undefined
          ? confirmRefOf({ ledgerId: raw['ledgerId'], partIndex: raw['partIndex'] })
          : undefined;
    const summary = confirmSummaryOf(raw['summary']);
    const outcome = await c.var.user.skipConfirm(confirmRef, summary);
    if (confirmRef) hub.poke();
    return c.json(outcome);
  });

  app.get('/api/v1/history', async (c) => {
    const before = c.req.query('before');
    const messages = await c.var.user.history(streamFromQuery((k) => c.req.query(k)), before ? uuid<LedgerId>(before, 'before') : null);
    return c.json({ messages });
  });

  const refsFor = (c: Context<Env>, input: UserInput): Promise<ResolvedRefs> | null =>
    input.refs?.length
      ? resolveRefs(input.refs, {
          user: c.var.user,
          connectors: deps.connectorStatuses?.() ?? [],
          ...(deps.artifacts ? { artifacts: deps.artifacts(c.var.auth) } : {}),
        })
      : null;

  app.post('/api/v1/chat/extract', async (c) => {
    const declared = Number(c.req.header('content-length') ?? '0');
    if (Number.isFinite(declared) && declared > MAX_EXTRACT_BYTES) {
      return c.json({ error: 'This file is too large to read (max 15 MB).' }, 413);
    }
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (buf.byteLength === 0) return c.json({ error: 'This file is empty.' }, 400);
    if (buf.byteLength > MAX_EXTRACT_BYTES) {
      return c.json({ error: 'This file is too large to read (max 15 MB).' }, 413);
    }
    const name = (c.req.query('name') ?? 'document').slice(0, 200);
    const mime = c.req.header('content-type') ?? '';
    const rawMax = Number(c.req.query('maxChars') ?? '');
    const maxChars = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : undefined;
    const extracted = await extractDocumentBuffer(buf, name, mime, maxChars);
    if (!extracted.ok) return c.json({ error: extracted.error }, 400);
    return c.json(extracted);
  });

  app.post('/api/v1/chat/say', async (c) => {
    const b = obj(await body(c), 'body');
    const parsedInput = inputOf(b['input']);
    const stream = streamOf(b['stream']);
    // Both are settled before the message is stored: a refused skill leaves nothing behind, and a session that will
    // carry external reference data is tainted in the same write. Neither touches `input.text`.
    const skill = parsedInput.skillId ? await invokedSkill(parsedInput.skillId, typeof engine.skills === 'function' ? engine.skills(c.var.auth) : null) : null;
    const refs = await refsFor(c, parsedInput);
    const ticket = await c.var.user.say(stream, parsedInput, refs?.reference);
    hub.poke();
    const hasImages = Boolean(parsedInput.images && parsedInput.images.length > 0);
    const turnContext: TurnContext = {
      ...chatContext(b['context'], stream),
      ...(refs?.text ? { referenceContext: refs.text } : {}),
      ...(skill ? { skillContext: skill } : {}),
      ...(hasImages ? { images: parsedInput.images } : {}),
    };
    const canLearn = ticket.mode !== 'plan' && !hasAttachedContext(parsedInput.text) && !hasImages;
    const attachAt = parsedInput.text.indexOf(ATTACHED_MARK);
    const typedText = (attachAt === -1 ? parsedInput.text : parsedInput.text.slice(0, attachAt)).trim();
    const imageTitleFallback = parsedInput.images?.[0]?.caption || parsedInput.images?.[0]?.name || '';
    const rawUserText = typedText || imageTitleFallback;
    const titleTarget = stream.stream === 'thread' && rawUserText ? { stream, userText: rawUserText } : undefined;
    return turn(c, ticket, stream, turnContext, canLearn ? parsedInput.text : undefined, titleTarget);
  });

  app.post('/api/v1/chat/capture', async (c) => {
    const b = obj(await body(c), 'body');
    const text = typeof b['text'] === 'string' && b['text'].trim() !== '' ? b['text'] : bad('text must be non-empty');
    const url = b['url'] == null ? null : typeof b['url'] === 'string' ? b['url'] : bad('url must be a string');
    const stream = streamOf(b['stream']);
    const ticket = await c.var.user.capture(stream, { text, url });
    hub.poke();
    return turn(c, ticket, stream);
  });

  app.get('/api/v1/runs/active', (c) => {
    const kind = c.req.query('stream');
    const streamFilter = kind ? streamFromQuery((k) => c.req.query(k)) : undefined;
    return c.json({ runs: runManager.activeRuns(streamFilter) });
  });

  app.get('/api/v1/runs/:id', async (c) => {
    const id = uuid<JobId>(c.req.param('id'), 'run id');
    const live = runManager.getSummary(id);
    const job = jobsService ? await jobsService.user(c.var.auth).get(id) : null;
    if (!live && !job) return c.json({ error: 'no such run' }, 404);
    const children = jobsService?.runtime ? await jobsService.runtime().listChildren(id) : [];
    return c.json({
      run: job ? serializeJobView(job) : null,
      children: children.map(serializeJobView),
      live,
    });
  });

  app.get('/api/v1/runs/:id/stream', async (c) => {
    const id = uuid<JobId>(c.req.param('id'), 'run id');
    const rawAfter = c.req.query('after');
    const after = rawAfter === undefined ? 0 : Number(rawAfter);
    if (!Number.isSafeInteger(after) || after < 0) bad('after must be a non-negative integer');
    if (runManager.getSummary(id)) {
      return streamSSE(c, async (sse) => {
        await runManager.stream(id, after, sse, false);
      });
    }
    const job = jobsService ? await jobsService.user(c.var.auth).get(id) : null;
    if (job) return c.json({ error: 'run_finished_evicted', run: serializeJobView(job) }, 410);
    return c.json({ error: 'no such run' }, 404);
  });

  app.post('/api/v1/runs/:id/steer', async (c) => {
    const id = uuid<JobId>(c.req.param('id'), 'run id');
    const b = obj(await body(c), 'body');
    const clientMessageId = uuid(b['clientMessageId'], 'clientMessageId');
    const rawText = b['text'];
    if (typeof rawText !== 'string' || rawText.trim() === '') return bad('text must be non-empty');
    if (rawText.length > 20_000) return bad('text must be at most 20000 characters');
    const text: string = rawText;

    if (jobsService) {
      const out = await jobsService.user(c.var.auth).steer(id, { clientMessageId, text });
      if (out.kind === 'not_found') return c.json({ error: 'no such run' }, 404);
      if (out.kind === 'conflict') return c.json({ error: out.why }, 409);
      if (out.kind === 'finished') return c.json({ error: 'finished', run: serializeJobView(out.job) }, 409);
      if (!out.replay) runManager.steer(id, text);
      hub.poke();
      return c.json({ run: serializeJobView(out.job), replay: out.replay });
    }

    const ok = runManager.steer(id, text);
    if (!ok) return c.json({ error: 'no such active run' }, 404);
    hub.poke();
    return c.json({ run: null, replay: false });
  });

  app.post('/api/v1/runs/:id/stop', async (c) => {
    const id = uuid<JobId>(c.req.param('id'), 'run id');
    const aborted = runManager.stop(id);
    const job = jobsService ? await jobsService.user(c.var.auth).stop(id) : null;
    if (!aborted && !job) return c.json({ error: 'no such run' }, 404);
    hub.poke();
    return c.json({ run: job ? serializeJobView(job) : null, stopped: true });
  });

  app.post('/api/v1/chat/pull-card', async (c) => {
    const b = obj(await body(c), 'body');
    await c.var.user.pullCard(streamOf(b['stream']), uuid(b['card'], 'card'));
    hub.poke();
    return c.json({ ok: true });
  });

  app.post('/api/v1/chat/clean-reset', async (c) => {
    const sessionId = await c.var.user.cleanReset(streamOf(obj(await body(c), 'body')['stream']));
    return c.json({ sessionId });
  });

  app.get('/api/v1/metrics/:name', async (c) => {
    const name = c.req.param('name');
    if (!(METRICS as readonly string[]).includes(name)) bad(`metric must be one of ${METRICS.join(', ')}`);
    const days = Number(c.req.query('days') ?? '7');
    if (!Number.isInteger(days) || days < 1 || days > 366) bad('days must be an integer in [1, 366]');
    return c.json(await c.var.user.metric(name as MetricName, days));
  });

  app.get('/api/v1/lockdown/status', (c) => c.json(settledLockdown()));

  app.post('/api/v1/lockdown/tighten', async (c) => c.json(await tighten(c.var.user, obj(await body(c), 'body')['edits'], 'manual')));

  app.post('/api/v1/lockdown/gauntlet/start', async (c) => {
    if (deps.lockdown === 'relay') {
      return c.json({ error: 'cannot start unlock gauntlet remotely in relay mode; use your PC keyboard' }, 403);
    }
    const current = settledLockdown();
    if (current.lock.state !== 'locked') {
      return c.json({ error: 'lockdown is not active' }, 409);
    }
    const nowD = nowDate();
    if (desktop.guardConnected) {
      // Open the gauntlet immediately (<10ms) and generate Liber's live personal roast
      // in the background during the cooldown + confession stations so Station 3 is ready with 0ms wait.
      const guardStatus = await guardPipeStartReleaseGauntlet();
      if (guardStatus) {
        lockdown = guardStatus;
        hub.poke();
        const lockWhy = current.lock.why;
        const lockPreset = current.lock.preset;
        const minutesLasted = Math.max(0, Math.floor((nowD.getTime() - Date.parse(current.lock.startedAt)) / 60_000));
        const totalMinutes = Math.max(1, Math.round((Date.parse(current.lock.until) - Date.parse(current.lock.startedAt)) / 60_000));
        void generatePersonalRoast({
          user: c.var.user,
          backends: () => settings.backends(),
          why: lockWhy,
          preset: lockPreset,
          minutesLasted,
          totalMinutes,
        })
          .then((roastLines) => guardPipeReplaceRoastKit(roastLines))
          .catch(() => undefined);
        return c.json(guardStatus);
      }
    }
    localGauntlet.start(current, nowD.getTime());
    hub.poke();
    return c.json(settledLockdown());
  });

  app.post('/api/v1/lockdown/gauntlet/step', async (c) => {
    if (deps.lockdown === 'relay') {
      return c.json({ error: 'cannot advance unlock gauntlet remotely in relay mode; use your PC keyboard' }, 403);
    }
    const b = obj(await body(c), 'body');
    const attempt = uuid<GauntletAttemptId>(b['attempt'], 'attempt');
    const rawIn = obj(b['input'], 'input');
    const kind = rawIn['in'];
    let input: GauntletInput;
    if (kind === 'poll' || kind === 'next' || kind === 'never_mind') {
      input = { in: kind };
    } else if (kind === 'type' && typeof rawIn['append'] === 'string') {
      input = { in: 'type', append: rawIn['append'] };
    } else if (kind === 'hold' && typeof rawIn['down'] === 'boolean') {
      input = { in: 'hold', down: rawIn['down'] };
    } else {
      return bad('input.in must be poll, type, next, hold, or never_mind');
    }

    const nowD = nowDate();
    if (desktop.guardConnected) {
      const guardStatus = await guardPipeStepGauntlet(attempt, input);
      if (guardStatus) {
        lockdown = guardStatus;
        settings.reconcileLockHistory(guardStatus, nowD.toISOString());
        await engine.device(mintDeviceAuth('dev-guard' as DeviceId)).replicateLockdown(guardStatus);
        hub.poke();
        return c.json(guardStatus);
      }
    }

    const res = await localGauntlet.step(attempt, input, {
      user: c.var.user,
      backends: () => settings.backends(),
      nowMs: nowD.getTime(),
    });
    if (res.released) {
      const at = nowD.toISOString() as Instant;
      const current = settledLockdown();
      settings.recordLockBreakout(at, res.reason ?? 'Gauntlet unlock');
      lockdown = { ...OPEN_STATUS, enforcers: current.enforcers };
      await engine.device(mintDeviceAuth('dev-guard' as DeviceId)).replicateLockdown(lockdown);
      hub.poke();
      return c.json(lockdown);
    }
    hub.poke();
    return c.json(settledLockdown());
  });

  /**
   * Simulated early unlock after gauntlet completion (strictly refused in `relay` mode where
   * `liberty-guard` on the PC is the sole authority and remote loosening is impossible).
   */
  app.post('/api/v1/lockdown/release', async (c) => {
    if (deps.lockdown === 'relay') {
      return c.json({ error: 'cannot release lock remotely in relay mode; complete the gauntlet on the PC guard' }, 403);
    }
    const b = obj(await body(c), 'body');
    if (b['confirmGauntlet'] !== true) bad('confirmGauntlet must be true');
    const at = now();
    const current = settledLockdown();
    if (current.lock.state === 'locked') {
      localGauntlet.clear();
      settings.recordLockBreakout(at, typeof b['reason'] === 'string' && b['reason'].trim() ? b['reason'].trim() : 'Gauntlet unlock');
      lockdown = { ...OPEN_STATUS, enforcers: current.enforcers };
      await engine.device(mintDeviceAuth('dev-guard' as DeviceId)).replicateLockdown(lockdown);
      hub.poke();
    }
    return c.json({ ok: true, status: lockdown });
  });

  /** The PC guard pushes its own status here; the guard stays the owner, this is the replica. */
  app.put('/api/v1/lockdown/replica', async (c) => {
    const status = obj(await body(c), 'status') as unknown as LockdownStatus;
    if (!isLockdownStatus(status)) bad('status.lock is invalid');
    const at = now();
    lockdown = status;
    settings.reconcileLockHistory(status, at);
    desktop.recordReplica(c.var.deviceId, at);
    await engine.device(c.var.auth).replicateLockdown(status);
    hub.poke();
    return c.json({ ok: true });
  });

  /** Production single-binary serving: serve built `@liberty/web` PWA when `staticDir` is present. */
  if (deps.staticDir && existsSync(deps.staticDir)) {
    const root = resolve(deps.staticDir);
    const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
    // Compressed copies, made once per file version and kept: the built files never change while the server runs.
    const packed = new Map<string, Promise<Buffer>>();
    const pack = (target: string, mtimeMs: number, encoding: 'br' | 'gzip', bytes: Buffer): Promise<Buffer> => {
      const key = `${encoding}:${String(mtimeMs)}:${target}`;
      let done = packed.get(key);
      if (!done) {
        done = encoding === 'br' ? brotli(bytes, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9 } }) : gzipped(bytes, { level: 9 });
        packed.set(key, done);
        done.catch(() => packed.delete(key));
      }
      return done;
    };
    app.get('*', async (c) => {
      if (c.req.path.startsWith('/api/')) return c.json({ error: 'not found' }, 404);
      const cleanRel = decodeURIComponent(c.req.path).replace(/^\/+/, '');
      let target = cleanRel === '' ? resolve(root, 'index.html') : resolve(root, cleanRel);
      if (target !== root && !target.startsWith(rootPrefix)) return c.text('Forbidden', 403);
      let mtimeMs = 0;
      try {
        const info = await stat(target);
        mtimeMs = info.mtimeMs;
        if (info.isDirectory()) target = resolve(root, 'index.html');
      } catch {
        // SPA fallback for client-side routes; real missing assets still 404.
        if (cleanRel.startsWith('assets/') || extname(cleanRel) !== '') return c.text('Not found', 404);
        target = resolve(root, 'index.html');
      }
      const bytes = await readFile(target);
      const ext = extname(target).toLowerCase();
      const contentType = MIME[ext] ?? 'application/octet-stream';
      const cacheControl = target.endsWith('sw.js') || ext === '.html' ? 'no-store' : cleanRel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300';
      const headers: Record<string, string> = { 'content-type': contentType, 'cache-control': cacheControl };
      if (!COMPRESSIBLE.has(ext) || bytes.length < 1024) return new Response(bytes, { status: 200, headers });
      headers['vary'] = 'accept-encoding';
      const accepts = c.req.header('accept-encoding') ?? '';
      const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
      if (!encoding) return new Response(bytes, { status: 200, headers });
      const body = await pack(target, mtimeMs, encoding, bytes);
      return new Response(new Uint8Array(body), { status: 200, headers: { ...headers, 'content-encoding': encoding } });
    });
  }

  return app;
}
