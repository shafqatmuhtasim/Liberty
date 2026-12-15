/**
 * Contained, warm-pooled `agy acp` backend for Liber (`id: 'pc_agy_acp'`).
 *
 * Compatible with `agy 1.5.28+` ACP protocol:
 * - Keeps ONE warm persistent `agy.exe acp` worker process + ONE loopback MCP bridge per backend instance,
 *   reusing the ACP session across turns in the same Liberty stream epoch (cutting out the ~4s cold-boot
 *   + OAuth + model-list overhead on every follow-up message)
 * - Absolute `--gemini-dir` (resolved under %USERPROFILE% when relative) + `--app-data-dir antigravity-cli`
 * - Sanitizes inherited SSH / nested-agent env vars so Windows Credential Manager auth works anywhere
 * - Passes `_meta.antigravity.systemPrompt = { append: request.system }` (string, per agy 1.5.28 schema)
 * - Supports dynamic `model` and `thoughtLevel` selection via `session/set_config_option`
 * - Streams live `agent_thought_chunk` reasoning events + `agent_message_chunk` text deltas
 * - Enforces 3-layer containment: disabled `fs`/`terminal` caps, `PreToolUse` hook allowing ONLY Liberty's
 *   8 MCP tools + lazy `mcp/liberty/` schema reads, and turn-gated loopback MCP allowlist
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { createInterface, type Interface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { ModelBackend, ModelEvent, ModelRequest } from './liber';
import { latestUserText, pickedSections } from './liber';
import { TOOL_DEFS } from './prompt';
import type { ToolHost } from './tools';
import { isToolName } from './tools';

export type AgyThoughtLevel = string;

export interface AgyEffortOption {
  readonly id: string;
  readonly label: string;
}

export interface AgyModelOption {
  readonly id: string;
  readonly name: string;
  readonly effortOptions?: readonly AgyEffortOption[];
  readonly defaultEffort?: string;
}

export interface AgyAcpOptions {
  /** Path to `agy.exe` / `agy` binary. */
  readonly agyBin: string;
  /** Profile directory name under %USERPROFILE% (default `.liberty-acp`) or an absolute path. */
  readonly geminiDir?: string;
  /** App data folder under `geminiDir` (default `antigravity-cli`, matching `agy acp --login`). */
  readonly appDataDir?: string;
  /** Preferred model ID advertised by `agy` (e.g. `gemini-4-neon`, `claude-opus-5-5`, `claude-sonnet-5-5`). */
  readonly model?: string;
  /** Preferred reasoning depth (`low` | `medium` | `high` | `xhigh`). */
  readonly thoughtLevel?: AgyThoughtLevel;
  /** Dynamic config reader so model / thoughtLevel switches apply live on the warm session without respawning `agy.exe`. */
  readonly getConfig?: () => { readonly model?: string; readonly thoughtLevel?: AgyThoughtLevel };
  /** Invoked whenever `agy` reports its live model list on `session/new` or config update. */
  readonly onModelsDiscovered?: (models: readonly AgyModelOption[]) => void;
  /** Keep one warm persistent process for foreground turns (defaults to `true` unless `spawnOverride` is set). */
  readonly persistent?: boolean;
  /** Optional custom command + args override for hermetic testing. */
  readonly spawnOverride?: { readonly command: string; readonly args: readonly string[] };
  /** Skip checking `.liberty-acp` auth config on disk (used in tests). */
  readonly skipAuthCheck?: boolean;
  /** Max time for initialize + session/new before failing over cleanly. */
  readonly handshakeTimeoutMs?: number;
}

export interface AgyAcpProbeResult {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly version?: string;
  readonly model?: string;
  readonly availableModels?: readonly AgyModelOption[];
  readonly authRequired?: boolean;
  readonly message: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MCP_BRIDGE_PATH = join(HERE, 'mcp-stdio-bridge.mjs');
const PRE_TOOL_GUARD_PATH = join(HERE, 'pre-tool-guard.mjs');
const DEFAULT_APP_DATA_DIR = 'antigravity-cli';

function normalizeToolName(raw: string): string {
  return raw.startsWith('mcp__liberty__') ? raw.slice('mcp__liberty__'.length) : raw;
}

/** Resolves a profile name (`.liberty-acp`) or absolute path to an absolute directory path for `agy 1.5.28+`. */
export function resolveAgyGeminiDir(raw?: string): string {
  const trimmed = raw?.trim() || '.liberty-acp';
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(homedir(), trimmed);
}

/** Strips nested-agent / SSH env overrides so `agy` reads the user's real local keyring and isolated profile. */
function buildAgyChildEnv(schemaDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env['SSH_CONNECTION'];
  delete env['SSH_CLIENT'];
  delete env['SSH_TTY'];
  delete env['AGY_ACP_FORCE_FILE_STORAGE'];
  delete env['GEMINI_HOME'];
  env['LIBERTY_MCP_SCHEMA_DIR'] = schemaDir;
  return env;
}

function normalizeFsPath(p: string): string {
  const cleaned = p.replace(/^\/([a-zA-Z]:\/)/, '$1');
  const resolved = resolve(cleaned);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInsideDir(targetPath: string, rootDir: string): boolean {
  if (!targetPath.trim()) return false;
  const root = normalizeFsPath(rootDir);
  const target = normalizeFsPath(targetPath);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return target.startsWith(prefix);
}

function isAllowedAgyTool(name: string, args: Record<string, unknown> | undefined, schemaDir: string): boolean {
  if (isToolName(normalizeToolName(name))) return true;
  if (name === 'call_mcp_tool') {
    const server = String(args?.['ServerName'] ?? args?.['serverName'] ?? args?.['server_name'] ?? '');
    const tool = String(args?.['ToolName'] ?? args?.['toolName'] ?? args?.['tool_name'] ?? '');
    return server === 'liberty' && isToolName(normalizeToolName(tool));
  }
  if (name === 'read_file') {
    const targetPath = String(args?.['Path'] ?? args?.['path'] ?? '');
    return isInsideDir(targetPath, schemaDir);
  }
  return false;
}

/**
 * Finds the `agy` binary: `LIBERTY_AGY_BIN` first, then the Windows installer folder, then every
 * directory on PATH (so a Linux server with `agy` installed anywhere on PATH works), then ~/.local/bin,
 * which a systemd service's PATH often leaves out.
 */
export function findAgyBin(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const explicit = env['LIBERTY_AGY_BIN']?.trim();
  if (explicit) return existsSync(explicit) ? explicit : null;
  const windows = process.platform === 'win32';
  const name = windows ? 'agy.exe' : 'agy';
  const dirs: string[] = [];
  if (windows) dirs.push(join(env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), 'agy', 'bin'));
  const pathVar = env['PATH'] ?? env['Path'] ?? '';
  dirs.push(...pathVar.split(delimiter).filter(Boolean));
  if (!windows) dirs.push(join(homedir(), '.local', 'bin'));
  for (const dir of dirs) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Reads opt-in `agy acp` configuration from environment variables.
 * Enabled when `LIBERTY_USE_AGY_ACP=1` and `agy` binary is present on disk.
 */
export function agyAcpOptionsFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): AgyAcpOptions | null {
  if (env['LIBERTY_USE_AGY_ACP'] !== '1') return null;
  const agyBin = findAgyBin(env);
  if (!agyBin) return null;
  const geminiDir = env['LIBERTY_AGY_GEMINI_DIR']?.trim() || '.liberty-acp';
  return {
    agyBin,
    geminiDir,
    skipAuthCheck: env['LIBERTY_AGY_SKIP_AUTH_CHECK'] === '1',
  };
}

function selectedModel(session: unknown): string | undefined {
  const data = session as { configOptions?: { id: string; currentValue?: string }[]; models?: { currentModelId?: string } } | null;
  return data?.configOptions?.find((option) => option.id === 'model')?.currentValue ?? data?.models?.currentModelId;
}

function parseAvailableModels(rawSession: unknown): readonly AgyModelOption[] {
  if (typeof rawSession !== 'object' || rawSession === null) return [];
  const s = rawSession as {
    configOptions?: readonly {
      id?: string;
      options?: readonly { value?: string; name?: string }[];
    }[];
  };
  const modelOpt = s.configOptions?.find((c) => c.id === 'model');
  if (!modelOpt?.options) return [];
  return modelOpt.options
    .filter((o): o is { value: string; name?: string } => typeof o.value === 'string' && o.value.trim() !== '')
    .map((o) => ({ id: o.value, name: o.name?.trim() || o.value }));
}

/**
 * Performs a real live ACP handshake (`initialize` + `session/new`) against `agy.exe` to verify
 * that the binary runs, the user's OAuth session is valid, and returns real available models.
 */
export async function probeAgyAcp(options: AgyAcpOptions): Promise<AgyAcpProbeResult> {
  const started = Date.now();
  const absGeminiDir = resolveAgyGeminiDir(options.geminiDir);
  const appDataDir = options.appDataDir?.trim() || DEFAULT_APP_DATA_DIR;
  const schemaDir = join(absGeminiDir, appDataDir, 'mcp', 'liberty');
  const timeoutMs = options.handshakeTimeoutMs ?? 12_000;

  if (!options.spawnOverride && !existsSync(options.agyBin)) {
    return { ok: false, latencyMs: Date.now() - started, message: 'agy was not found. Install it on PATH or set LIBERTY_AGY_BIN.' };
  }

  const sandboxDir = mkdtempSync(join(tmpdir(), 'liberty-acp-probe-'));
  const command = options.spawnOverride?.command ?? options.agyBin;
  const args = options.spawnOverride?.args ?? [
    'acp',
    '--stdio',
    '--sandbox',
    '--disable-telemetry',
    '--include-default-customizations=false',
    '--gemini-dir',
    absGeminiDir,
    '--app-data-dir',
    appDataDir,
  ];

  const child = spawn(command, args, {
    cwd: sandboxDir,
    env: buildAgyChildEnv(schemaDir),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let nextId = 1;
  const sendRpc = (payload: Record<string, unknown>) => {
    if (!child.stdin || child.stdin.destroyed) return;
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
  };
  const requestRpc = (method: string, params: Record<string, unknown>): Promise<unknown> =>
    new Promise((res, rej) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        rej(new Error(`agy acp ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          res(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          rej(e);
        },
      });
      sendRpc({ id, method, params });
    });

  const rl = createInterface({ input: child.stdout!, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof msg['id'] === 'number' && !('method' in msg)) {
      const waiter = pending.get(msg['id']);
      if (!waiter) return;
      pending.delete(msg['id']);
      if (msg['error']) {
        const errObj = msg['error'] as { message?: unknown; code?: unknown };
        waiter.reject(new Error(`agy acp error ${String(errObj.code ?? '')}: ${String(errObj.message ?? 'unknown')}`));
      } else {
        waiter.resolve(msg['result']);
      }
    }
  });
  child.once('error', (err) => {
    for (const waiter of pending.values()) waiter.reject(err);
    pending.clear();
  });
  child.once('exit', (code) => {
    for (const waiter of pending.values()) waiter.reject(new Error(`agy acp exited (${String(code)})`));
    pending.clear();
  });

  try {
    const init = (await requestRpc('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'liberty', version: '1.0.0' },
    })) as { agentInfo?: { version?: string } };

    const session = (await requestRpc('session/new', {
      cwd: sandboxDir,
      mcpServers: [],
    })) as { sessionId?: string; models?: { currentModelId?: string } };

    if (!session?.sessionId) {
      return { ok: false, latencyMs: Date.now() - started, message: 'agy acp did not return a sessionId.' };
    }
    const version = init?.agentInfo?.version;
    const model = selectedModel(session) ?? session.models?.currentModelId;
    const baseModels = parseAvailableModels(session);
    const initialModelId = selectedModel(session);
    const initialThought = parseThoughtConfig(session);
    const availableModels: AgyModelOption[] = [];
    for (const entry of baseModels) {
      let thought: ParsedThoughtConfig | null =
        entry.id === initialModelId && initialThought.present ? initialThought : null;
      if (!thought) {
        const switched = await requestRpc('session/set_config_option', {
          sessionId: session.sessionId,
          configId: 'model',
          value: entry.id,
        }).catch(() => null);
        const parsed = parseThoughtConfig(switched);
        if (parsed.present) thought = parsed;
      }
      availableModels.push({
        ...entry,
        ...(thought
          ? {
              effortOptions: thought.supported,
              ...(thought.currentValue ? { defaultEffort: thought.currentValue } : {}),
            }
          : {}),
      });
    }
    return {
      ok: true,
      latencyMs: Date.now() - started,
      ...(version ? { version } : {}),
      ...(model ? { model } : {}),
      ...(availableModels.length > 0 ? { availableModels } : {}),
      message: `Connected to agy${version ? ` v${version}` : ''}${model ? ` (${model})` : ''}.`,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const authRequired = /-32000|auth/i.test(msg);
    return {
      ok: false,
      latencyMs: Date.now() - started,
      authRequired,
      message: authRequired
        ? `Not signed in. Run: agy acp --gemini-dir "${absGeminiDir}" --login`
        : msg,
    };
  } finally {
    rl.close();
    if (!child.killed) child.kill();
    try {
      rmSync(sandboxDir, { recursive: true, force: true });
    } catch {
      // Best-effort temp cleanup.
    }
  }
}

interface ActiveTurnHooks {
  readonly tools: ToolHost;
  readonly onEvent: (ev: ModelEvent) => void;
  readonly onForeignTool: (name: string) => void;
}

interface TurnMcpHub {
  readonly url: string;
  readonly token: string;
  setActive(turn: ActiveTurnHooks | null): void;
  close(): Promise<void>;
}

async function startMcpHub(): Promise<TurnMcpHub> {
  const token = randomBytes(24).toString('hex');
  let active: ActiveTurnHooks | null = null;

  const readJson = (req: IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolveReq, rejectReq) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 256_000) rejectReq(new Error('MCP payload too large'));
      });
      req.on('end', () => {
        try {
          resolveReq(JSON.parse(body || '{}') as Record<string, unknown>);
        } catch (err) {
          rejectReq(err);
        }
      });
      req.on('error', rejectReq);
    });

  const reply = (res: ServerResponse, status: number, payload: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  const server: Server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/call') {
      reply(res, 404, { error: 'not found' });
      return;
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      reply(res, 401, { error: 'unauthorized' });
      return;
    }
    const turn = active;
    if (!turn) {
      reply(res, 403, { error: 'no active turn' });
      return;
    }
    try {
      const payload = await readJson(req);
      const rawName = String(payload['name'] ?? '');
      const normalized = normalizeToolName(rawName);
      if (!isToolName(normalized)) {
        turn.onForeignTool(rawName || 'unknown');
        reply(res, 403, { error: `foreign tool "${rawName}" blocked` });
        return;
      }
      const toolCallId = String(payload['toolCallId'] ?? `acp-${Date.now()}`);
      const text = await turn.tools.call(normalized, payload['args'], toolCallId);
      reply(res, 200, { text });
    } catch (error) {
      reply(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  await new Promise<void>((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => res());
  });
  const addr = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}/call`,
    token,
    setActive(turn) {
      active = turn;
    },
    close: () => new Promise<void>((res) => server.close(() => res())),
  };
}

function writeContainmentSandbox(): string {
  const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-sandbox-'));
  const agentsDir = join(dir, '.agents');
  mkdirSync(agentsDir, { recursive: true });
  const guardCmd = `"${process.execPath}" "${PRE_TOOL_GUARD_PATH}"`;
  const hooks = {
    'liberty-containment': {
      PreToolUse: [
        {
          matcher: '*',
          hooks: [{ type: 'command', command: guardCmd }],
        },
      ],
    },
  };
  writeFileSync(join(agentsDir, 'hooks.json'), JSON.stringify(hooks, null, 2), 'utf8');
  return dir;
}

function buildFullPromptText(request: ModelRequest): string {
  const parts: string[] = [`[Gear: ${request.gear}]`, request.prefix.brief];
  if (request.viewContext) parts.push('', 'Current view & live system context:', request.viewContext);
  if (request.personaContext) parts.push('', 'User persona & room preferences:', request.personaContext);
  for (const [heading, body] of pickedSections(request)) parts.push('', `${heading}:`, body);
  parts.push('', 'Conversation so far:', ...request.prefix.history);
  return parts.join('\n');
}

function buildDeltaPromptText(request: ModelRequest): string {
  const parts: string[] = [`[Gear: ${request.gear}]`, request.prefix.brief];
  if (request.viewContext) parts.push('', 'Current view & live system context:', request.viewContext);
  if (request.personaContext) parts.push('', 'User persona & room preferences:', request.personaContext);
  for (const [heading, body] of pickedSections(request)) parts.push('', `${heading}:`, body);
  const latest = latestUserText(request.prefix);
  parts.push('', 'Latest user message:', latest || (request.prefix.history.at(-1) ?? ''));
  return parts.join('\n');
}

type AcpPromptBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly mimeType: string; readonly data: string };

function buildPromptBlocks(text: string, request: ModelRequest): readonly AcpPromptBlock[] {
  const images = request.images;
  if (!images || images.length === 0) return [{ type: 'text', text }];
  const imageNotes = images
    .map((img, i) => `- Image ${String(i + 1)}: ${img.name}${img.caption ? ` (caption: ${img.caption})` : ''}`)
    .join('\n');
  return [
    { type: 'text', text: `${text}\n\nAttached images (reference data only; inspect visually):\n${imageNotes}` },
    ...images.map((img): AcpPromptBlock => ({ type: 'image', mimeType: img.mime, data: img.data })),
  ];
}

/** What one agy session has confirmed so far. The warm chat session keeps its own; isolated sessions never touch it. */
interface SessionConfigState {
  appliedModel: string;
  appliedThoughtLevel: string;
  supportedThoughtLevels: readonly string[] | null;
}

interface WarmWorker extends SessionConfigState {
  readonly proc: ChildProcess;
  readonly rl: Interface;
  readonly mcp: TurnMcpHub;
  readonly sandboxDir: string;
  readonly sendRpc: (payload: Record<string, unknown>) => void;
  readonly requestRpc: (method: string, params: Record<string, unknown>, timeoutMs?: number) => Promise<unknown>;
  setTurn(turn: ActiveTurnHooks | null): void;
  cachedSessionKey: string | null;
  cachedSessionId: string | null;
  alive: boolean;
  dispose(): Promise<void>;
}

interface ParsedThoughtConfig {
  readonly present: boolean;
  readonly supported: readonly AgyEffortOption[];
  readonly currentValue?: string;
}

function parseThoughtConfig(raw: unknown): ParsedThoughtConfig {
  if (typeof raw !== 'object' || raw === null) return { present: false, supported: [] };
  const s = raw as {
    configOptions?: readonly {
      id?: string;
      currentValue?: string;
      options?: readonly { value?: string; name?: string }[];
    }[];
  };
  if (!Array.isArray(s.configOptions)) return { present: false, supported: [] };
  const configOptions: readonly {
    id?: string;
    currentValue?: string;
    options?: readonly { value?: string; name?: string }[];
  }[] = s.configOptions;
  const opt = configOptions.find((c) => c.id === 'thought_level');
  if (!opt?.options) return { present: true, supported: [] };
  const supported = opt.options
    .filter((o): o is { value: string; name?: string } => typeof o.value === 'string' && o.value.trim() !== '')
    .map((o) => ({ id: o.value, label: o.name?.trim() || o.value }));
  const currentValue = typeof opt.currentValue === 'string' && opt.currentValue.trim() ? opt.currentValue.trim() : undefined;
  return { present: true, supported, ...(currentValue ? { currentValue } : {}) };
}

function clampThoughtLevel(desired: string, supported: readonly string[] | null): string {
  if (!desired) return '';
  if (supported === null) return desired;
  if (supported.length === 0) return '';
  if (supported.includes(desired)) return desired;
  const order = ['low', 'medium', 'high', 'xhigh'];
  const idx = order.indexOf(desired);
  if (idx !== -1) {
    for (let i = idx - 1; i >= 0; i--) {
      if (supported.includes(order[i]!)) return order[i]!;
    }
    for (let i = idx + 1; i < order.length; i++) {
      if (supported.includes(order[i]!)) return order[i]!;
    }
  }
  return supported[supported.length - 1] ?? '';
}

export function createAgyAcpBackend(options: AgyAcpOptions): ModelBackend {
  const absGeminiDir = resolveAgyGeminiDir(options.geminiDir);
  const appDataDir = options.appDataDir?.trim() || DEFAULT_APP_DATA_DIR;
  const schemaDir = join(absGeminiDir, appDataDir, 'mcp', 'liberty');
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? 15_000;
  const persistent = options.persistent ?? !options.spawnOverride;

  let warmWorker: WarmWorker | null = null;
  let warmActive = 0;
  let turnLock: Promise<void> = Promise.resolve();
  const ephemeralWorkers = new Set<WarmWorker>();

  const spawnWorker = async (): Promise<WarmWorker> => {
    const sandboxDir = writeContainmentSandbox();
    const mcp = await startMcpHub();
    const command = options.spawnOverride?.command ?? options.agyBin;
    const args = options.spawnOverride?.args ?? [
      'acp',
      '--stdio',
      '--sandbox',
      '--disable-telemetry',
      '--include-default-customizations=false',
      '--gemini-dir',
      absGeminiDir,
      '--app-data-dir',
      appDataDir,
    ];

    const proc = spawn(command, args, {
      cwd: sandboxDir,
      env: buildAgyChildEnv(schemaDir),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    let nextId = 1;
    let activeTurn: ActiveTurnHooks | null = null;
    let disposed = false;

    const sendRpc = (payload: Record<string, unknown>) => {
      if (!proc.stdin || proc.stdin.destroyed) return;
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
    };

    const requestRpc = (method: string, params: Record<string, unknown>, timeoutMs?: number): Promise<unknown> =>
      new Promise((res, rej) => {
        const id = nextId++;
        let timer: NodeJS.Timeout | undefined;
        if (timeoutMs) {
          timer = setTimeout(() => {
            pending.delete(id);
            rej(new Error(`agy acp ${method} timed out after ${timeoutMs}ms`));
          }, timeoutMs);
        }
        pending.set(id, {
          resolve: (val) => {
            if (timer) clearTimeout(timer);
            res(val);
          },
          reject: (err) => {
            if (timer) clearTimeout(timer);
            rej(err);
          },
        });
        sendRpc({ id, method, params });
      });

    const rl = createInterface({ input: proc.stdout!, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        return;
      }

      if (typeof msg['id'] === 'number' && !('method' in msg)) {
        const waiter = pending.get(msg['id']);
        if (!waiter) return;
        pending.delete(msg['id']);
        if (msg['error']) {
          const errObj = msg['error'] as { message?: unknown; code?: unknown };
          waiter.reject(new Error(`agy acp error ${String(errObj.code ?? '')}: ${String(errObj.message ?? 'unknown')}`));
        } else {
          waiter.resolve(msg['result']);
        }
        return;
      }

      const turn = activeTurn;
      if (msg['method'] === 'session/request_permission' && msg['id'] !== undefined) {
        const params = (msg['params'] ?? {}) as {
          toolCall?: { title?: string; name?: string; args?: Record<string, unknown>; rawInput?: Record<string, unknown> };
          options?: { optionId?: string; kind?: string }[];
        };
        const toolName = String(params.toolCall?.name ?? params.toolCall?.title ?? '');
        const toolArgs = params.toolCall?.args ?? params.toolCall?.rawInput;
        const opts = params.options ?? [];
        if (turn && isAllowedAgyTool(toolName, toolArgs, schemaDir)) {
          const allow = opts.find((o) => o.kind === 'allow_once' || o.kind === 'allow_always') ?? opts[0];
          sendRpc({ id: msg['id'], result: { outcome: { outcome: 'selected', optionId: allow?.optionId ?? 'allow_once' } } });
        } else {
          const deny = opts.find((o) => o.kind === 'reject_once' || o.kind === 'reject_always');
          sendRpc({
            id: msg['id'],
            result: deny ? { outcome: { outcome: 'selected', optionId: deny.optionId } } : { outcome: { outcome: 'cancelled' } },
          });
          turn?.onForeignTool(toolName || 'unknown');
        }
        return;
      }

      if (msg['method'] === 'session/update' && turn) {
        const params = (msg['params'] ?? {}) as {
          update?: {
            sessionUpdate?: string;
            status?: string;
            content?: { type?: string; text?: string };
            title?: string;
            name?: string;
            args?: Record<string, unknown>;
            rawInput?: Record<string, unknown>;
          };
        };
        const update = params.update;
        if (!update) return;
        if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string') {
          turn.onEvent({ ev: 'text', delta: update.content.text });
        } else if (update.sessionUpdate === 'agent_thought_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string') {
          turn.onEvent({ ev: 'thought', delta: update.content.text });
        } else if (update.sessionUpdate === 'tool_call_update' && update.status === 'completed') {
          const name = String(update.name ?? update.title ?? '');
          const toolArgs = update.args ?? update.rawInput;
          if (name && !isAllowedAgyTool(name, toolArgs, schemaDir)) {
            turn.onForeignTool(name);
          }
        }
      }
    });

    const worker: WarmWorker = {
      proc,
      rl,
      mcp,
      sandboxDir,
      sendRpc,
      requestRpc,
      setTurn(turn) {
        activeTurn = turn;
        mcp.setActive(turn);
      },
      cachedSessionKey: null,
      cachedSessionId: null,
      appliedModel: '',
      appliedThoughtLevel: '',
      supportedThoughtLevels: null,
      alive: true,
      async dispose() {
        if (disposed) return;
        disposed = true;
        worker.alive = false;
        activeTurn = null;
        mcp.setActive(null);
        rl.close();
        if (!proc.killed) proc.kill();
        await mcp.close().catch(() => undefined);
        try {
          rmSync(sandboxDir, { recursive: true, force: true });
        } catch {
          // Best-effort temp cleanup.
        }
        if (warmWorker === worker) warmWorker = null;
      },
    };

    const failAll = (err: Error) => {
      worker.alive = false;
      if (warmWorker === worker) warmWorker = null;
      for (const waiter of pending.values()) waiter.reject(err);
      pending.clear();
    };
    proc.once('error', failAll);
    proc.once('exit', (code) => failAll(new Error(`agy acp exited (${String(code)})`)));

    try {
      await requestRpc(
        'initialize',
        {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
          clientInfo: { name: 'liberty', version: '1.0.0' },
        },
        handshakeTimeoutMs,
      );
      return worker;
    } catch (err) {
      await worker.dispose();
      throw err;
    }
  };

  if (persistent) {
    process.once('exit', () => {
      if (warmWorker && !warmWorker.proc.killed) warmWorker.proc.kill();
      for (const w of ephemeralWorkers) {
        if (!w.proc.killed) w.proc.kill();
      }
    });
  }

  /** The newest model list agy reported, enriched with discovered per-model effort options. */
  let knownModels: readonly AgyModelOption[] = [];
  const effortByModel = new Map<string, { effortOptions: readonly AgyEffortOption[]; defaultEffort?: string }>();
  const remember = (models: readonly AgyModelOption[], rawSession?: unknown) => {
    const activeId = rawSession ? selectedModel(rawSession) : undefined;
    if (activeId) {
      const thought = parseThoughtConfig(rawSession);
      if (thought.present) {
        effortByModel.set(activeId, {
          effortOptions: thought.supported,
          ...(thought.currentValue ? { defaultEffort: thought.currentValue } : {}),
        });
      }
    }
    const base = models.length > 0 ? models : knownModels;
    if (base.length === 0) return;
    knownModels = base.map((m) => {
      const meta = effortByModel.get(m.id);
      if (!meta) return m;
      return {
        ...m,
        effortOptions: meta.effortOptions,
        ...(meta.defaultEffort ? { defaultEffort: meta.defaultEffort } : {}),
      };
    });
    options.onModelsDiscovered?.(knownModels);
  };

  async function applySessionConfig(
    worker: WarmWorker,
    sessionId: string,
    state: SessionConfigState,
    model: string,
    thoughtLevel: string,
    force: boolean,
  ): Promise<void> {
    if (model && (force || state.appliedModel !== model)) {
      const res = await worker.requestRpc('session/set_config_option', { sessionId, configId: 'model', value: model }, 12_000);
      if (selectedModel(res) !== model) throw new Error(`Antigravity did not confirm model ${model}. Check the active profile and model.`);
      state.appliedModel = model;
      const thought = parseThoughtConfig(res);
      if (thought.present) state.supportedThoughtLevels = thought.supported.map((o) => o.id);
      remember(parseAvailableModels(res), res);
      // Model switches can reset thought_level server-side (e.g. xhigh -> high), so re-apply thoughtLevel after model change.
      force = true;
    }
    if (thoughtLevel) {
      const effective = clampThoughtLevel(thoughtLevel, state.supportedThoughtLevels);
      if (effective && (force || state.appliedThoughtLevel !== effective)) {
        await worker.requestRpc('session/set_config_option', { sessionId, configId: 'thought_level', value: effective }, 12_000).catch(() => undefined);
        state.appliedThoughtLevel = effective;
      }
    }
  }

  /** Tells the caller which model agy confirmed, by the name agy lists for it. A failing listener never breaks the turn. */
  function announce(request: ModelRequest, model: string): void {
    if (!request.onSelected || !model) return;
    const label = knownModels.find((entry) => entry.id === model)?.name;
    try {
      request.onSelected({ provider: 'Antigravity', model, ...(label && label !== model ? { label } : {}) });
    } catch {
      // Reporting is best effort.
    }
  }

  async function ensureSession(
    worker: WarmWorker,
    request: ModelRequest,
  ): Promise<{ readonly sessionId: string; readonly reused: boolean; readonly model: string }> {
    const live = options.getConfig?.();
    // A request's own model wins for that request only. The live chat setting and the warm chat session are not touched.
    const model = (request.model ?? live?.model ?? options.model)?.trim() || '';
    const thoughtLevel = request.background ? 'low' : live?.thoughtLevel ?? options.thoughtLevel ?? '';
    // ACP installs system instructions at session creation. A change in memory policy must take effect immediately.
    const key = request.session + '\n' + request.system;
    if (!request.isolated && !request.background && persistent && worker.cachedSessionKey === key && worker.cachedSessionId) {
      await applySessionConfig(worker, worker.cachedSessionId, worker, model, thoughtLevel, false);
      return { sessionId: worker.cachedSessionId, reused: true, model: worker.appliedModel };
    }

    const created = (await worker.requestRpc(
      'session/new',
      {
        cwd: worker.sandboxDir,
        mcpServers: request.isolated ? [] : [
          {
            name: 'liberty',
            command: process.execPath,
            args: [MCP_BRIDGE_PATH],
            env: [
              { name: 'LIBERTY_MCP_URL', value: worker.mcp.url },
              { name: 'LIBERTY_MCP_TOKEN', value: worker.mcp.token },
              { name: 'LIBERTY_MCP_TOOLS', value: JSON.stringify(TOOL_DEFS) },
            ],
          },
        ],
        _meta: {
          antigravity: {
            systemPrompt: { append: request.system },
          },
        },
      },
      handshakeTimeoutMs,
    )) as { sessionId?: string };

    const sessionId = created?.sessionId;
    if (!sessionId) throw new Error('agy acp session/new returned no sessionId');

    const models = parseAvailableModels(created);
    if (model && models.length && !models.some((entry) => entry.id === model)) {
      throw new Error(`Antigravity did not offer model ${model} on this profile.`);
    }
    // An isolated session is its own thing: what it confirms must not look like the chat session's state.
    const state: SessionConfigState = request.isolated ? { appliedModel: '', appliedThoughtLevel: '', supportedThoughtLevels: null } : worker;
    const initialThought = parseThoughtConfig(created);
    if (initialThought.present) state.supportedThoughtLevels = initialThought.supported.map((o) => o.id);
    remember(models, created);

    state.appliedModel = selectedModel(created) ?? '';
    state.appliedThoughtLevel = '';
    await applySessionConfig(worker, sessionId, state, model, thoughtLevel, false);

    if (!request.isolated && !request.background) {
      worker.cachedSessionKey = key;
      worker.cachedSessionId = sessionId;
    }
    return { sessionId, reused: false, model: state.appliedModel };
  }

  return {
    id: 'pc_agy_acp',
    trainingFree: true,

    async dispose(): Promise<void> {
      const current = warmWorker;
      warmWorker = null;
      const ephemerals = [...ephemeralWorkers];
      ephemeralWorkers.clear();
      await Promise.all([
        current ? current.dispose().catch(() => undefined) : Promise.resolve(),
        ...ephemerals.map((w) => w.dispose().catch(() => undefined)),
      ]);
    },

    async available(): Promise<boolean> {
      if (options.spawnOverride) return true;
      if (!existsSync(options.agyBin)) return false;
      if (options.skipAuthCheck) return true;
      return existsSync(absGeminiDir);
    },

    async *run(request: ModelRequest, tools: ToolHost, signal: AbortSignal): AsyncIterable<ModelEvent> {
      if (signal.aborted) return;

      // Foreground turns serialize on the persistent warm worker. Isolated turns reuse it when idle,
      // while nested isolated calls (e.g. lib.extract during an active turn) and background workers
      // (e.g. parallel delegate subagents) run concurrently on ephemeral workers to avoid deadlocks.
      const useWarm = persistent && (!request.background && !request.isolated ? true : Boolean(request.isolated && warmActive === 0));

      let releaseLock: (() => void) | null = null;
      if (useWarm) {
        warmActive += 1;
        const waitPrev = turnLock;
        turnLock = new Promise<void>((res) => {
          releaseLock = res;
        });
        await waitPrev;
        if (signal.aborted) {
          warmActive -= 1;
          releaseLock!();
          return;
        }
      }

      const queue: ModelEvent[] = [];
      let wake: (() => void) | null = null;
      let closed = false;
      let fatal: Error | null = null;
      let foreignDetected = false;
      let worker: WarmWorker | null = null;
      let activeSessionId: string | null = null;

      const push = (ev: ModelEvent) => {
        if (closed) return;
        queue.push(ev);
        const w = wake;
        wake = null;
        w?.();
      };
      const finish = (err?: Error) => {
        if (err && !fatal) fatal = err;
        closed = true;
        const w = wake;
        wake = null;
        w?.();
      };

      const onAbort = () => {
        if (worker && activeSessionId && useWarm) {
          worker.sendRpc({ method: 'session/cancel', params: { sessionId: activeSessionId } });
        } else if (worker) {
          void worker.dispose();
        }
        finish();
      };
      signal.addEventListener('abort', onAbort, { once: true });

      try {
        if (useWarm) {
          worker = warmWorker?.alive ? warmWorker : await spawnWorker();
          if (signal.aborted) return;
          warmWorker = worker;
        } else {
          worker = await spawnWorker();
          ephemeralWorkers.add(worker);
          if (signal.aborted) return;
        }

        const w = worker;
        w.setTurn({
          tools,
          onEvent: push,
          onForeignTool: (name) => {
            foreignDetected = true;
            push({ ev: 'foreign_tool', name });
            void w.dispose();
            finish();
          },
        });

        void (async () => {
          try {
            let { sessionId, reused, model } = await ensureSession(w, request);
            if (signal.aborted) return;
            activeSessionId = sessionId;
            announce(request, model);
            try {
              await w.requestRpc('session/prompt', {
                sessionId,
                prompt: buildPromptBlocks(reused ? buildDeltaPromptText(request) : buildFullPromptText(request), request),
              });
            } catch (err) {
              // If a reused session expired or failed before emitting text, rebuild session once cleanly.
              if (reused && !foreignDetected && !signal.aborted && w.alive) {
                w.cachedSessionId = null;
                w.cachedSessionKey = null;
                const fresh = await ensureSession(w, request);
                sessionId = fresh.sessionId;
                activeSessionId = sessionId;
                announce(request, fresh.model);
                await w.requestRpc('session/prompt', {
                  sessionId,
                  prompt: buildPromptBlocks(buildFullPromptText(request), request),
                });
              } else {
                throw err;
              }
            }
            if (!foreignDetected) push({ ev: 'end' });
            finish();
          } catch (error) {
            if (!foreignDetected && !signal.aborted) {
              // Reset unhealthy worker so the next turn recovers cleanly.
              if (w && !w.alive) await w.dispose();
              finish(error instanceof Error ? error : new Error(String(error)));
            } else {
              finish();
            }
          }
        })();

        for (;;) {
          while (queue.length > 0) {
            const ev = queue.shift()!;
            yield ev;
            if (ev.ev === 'end' || ev.ev === 'foreign_tool') return;
          }
          if (closed) {
            if (fatal) throw fatal;
            return;
          }
          await new Promise<void>((res) => {
            wake = res;
          });
        }
      } finally {
        signal.removeEventListener('abort', onAbort);
        if (worker) {
          worker.setTurn(null);
          if (!useWarm) ephemeralWorkers.delete(worker);
          if (!useWarm || foreignDetected || signal.aborted || !worker.alive) {
            await worker.dispose();
          }
        }
        if (useWarm) {
          warmActive -= 1;
          releaseLock!();
        }
      }
    },
  };
}
