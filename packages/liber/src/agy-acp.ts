/**
 * Contained `agy acp` backend for Liber (`id: 'pc_agy_acp'`).
 *
 * Enforces every Spike 1 finding from docs/architecture/spikes.md:
 * - Relative `--gemini-dir` and `--app-data-dir` (state stays contained under %USERPROFILE%\<geminiDir>\<appDataDir>)
 * - Client `fs` and `terminal` capabilities explicitly disabled in `initialize`
 * - Per-session `.agents/hooks.json` with named-hook `PreToolUse` denying all non-Liberty tools
 * - Stdio MCP bridge (`mcp-stdio-bridge.mjs`) forwarding ONLY `LIBER_TOOLS` to a single-turn loopback HTTP endpoint
 * - Any foreign tool attempt aborts the child process and emits `foreign_tool` so `createLiber` quarantines it
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { ModelBackend, ModelEvent, ModelRequest } from './liber';
import { TOOL_DEFS } from './prompt';
import type { ToolHost } from './tools';
import { isToolName } from './tools';

export interface AgyAcpOptions {
  /** Path to `agy.exe` / `agy` binary. */
  readonly agyBin: string;
  /** Relative directory name under %USERPROFILE% (Spike 1: must NOT be absolute). Default `.liberty-acp`. */
  readonly geminiDir?: string;
  /** Optional custom command + args override for hermetic testing. */
  readonly spawnOverride?: { readonly command: string; readonly args: readonly string[] };
  /** Skip checking `.liberty-acp` auth config on disk (used in tests). */
  readonly skipAuthCheck?: boolean;
  /** Max time for initialize + session/new before failing over cleanly. */
  readonly handshakeTimeoutMs?: number;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MCP_BRIDGE_PATH = join(HERE, 'mcp-stdio-bridge.mjs');
const PRE_TOOL_GUARD_PATH = join(HERE, 'pre-tool-guard.mjs');

function normalizeToolName(raw: string): string {
  return raw.startsWith('mcp__liberty__') ? raw.slice('mcp__liberty__'.length) : raw;
}

function defaultAgyBin(env: Readonly<Record<string, string | undefined>>): string | null {
  if (env['LIBERTY_AGY_BIN']) return env['LIBERTY_AGY_BIN'];
  if (process.platform === 'win32') {
    const local = env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local');
    const candidate = join(local, 'agy', 'bin', 'agy.exe');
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
  const agyBin = defaultAgyBin(env);
  if (!agyBin) return null;
  const geminiDir = env['LIBERTY_AGY_GEMINI_DIR']?.trim() || '.liberty-acp';
  if (isAbsolute(geminiDir)) {
    throw new TypeError(`LIBERTY_AGY_GEMINI_DIR must be a relative directory name (got "${geminiDir}")`);
  }
  return {
    agyBin,
    geminiDir,
    skipAuthCheck: env['LIBERTY_AGY_SKIP_AUTH_CHECK'] === '1',
  };
}

interface TurnMcpServer {
  readonly url: string;
  readonly token: string;
  close(): Promise<void>;
}

async function startTurnMcpServer(tools: ToolHost, onForeignTool: (name: string) => void): Promise<TurnMcpServer> {
  const token = randomBytes(24).toString('hex');
  const readJson = (req: IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 256_000) reject(new Error('MCP payload too large'));
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(body || '{}') as Record<string, unknown>);
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });

  const reply = (res: ServerResponse, status: number, payload: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/call') {
      reply(res, 404, { error: 'not found' });
      return;
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      reply(res, 401, { error: 'unauthorized' });
      return;
    }
    try {
      const payload = await readJson(req);
      const rawName = String(payload['name'] ?? '');
      const normalized = normalizeToolName(rawName);
      if (!isToolName(normalized)) {
        onForeignTool(rawName || 'unknown');
        reply(res, 403, { error: `foreign tool "${rawName}" blocked` });
        return;
      }
      const toolCallId = String(payload['toolCallId'] ?? `acp-${Date.now()}`);
      const text = await tools.call(normalized, payload['args'], toolCallId);
      reply(res, 200, { text });
    } catch (error) {
      reply(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}/call`,
    token,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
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

function buildPromptText(request: ModelRequest): string {
  const parts: string[] = [`[Gear: ${request.gear}]`, request.prefix.brief];
  if (request.viewContext) parts.push('', 'Current view context:', request.viewContext);
  if (request.personaContext) parts.push('', 'User persona & room preferences:', request.personaContext);
  parts.push('', 'Conversation so far:', ...request.prefix.history);
  return parts.join('\n');
}

export function createAgyAcpBackend(options: AgyAcpOptions): ModelBackend {
  const geminiDir = options.geminiDir ?? '.liberty-acp';
  if (isAbsolute(geminiDir)) {
    throw new TypeError(`geminiDir must be a relative directory name (got "${geminiDir}")`);
  }
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? 15_000;

  return {
    id: 'pc_agy_acp',
    trainingFree: true,

    async available(): Promise<boolean> {
      if (options.spawnOverride) return true;
      if (!existsSync(options.agyBin)) return false;
      if (options.skipAuthCheck) return true;
      // Spike 1: an unauthenticated `.liberty-acp` dir returns -32000 until `agy acp --login` has been run once.
      const stateDir = join(homedir(), geminiDir);
      return existsSync(stateDir);
    },

    async *run(request: ModelRequest, tools: ToolHost, signal: AbortSignal): AsyncIterable<ModelEvent> {
      const queue: ModelEvent[] = [];
      let wake: (() => void) | null = null;
      let closed = false;
      let fatal: Error | null = null;
      let foreignDetected = false;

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

      const sandboxDir = writeContainmentSandbox();
      const appDataDir = `session-${String(request.session).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'turn'}`;

      let child: ReturnType<typeof spawn> | null = null;
      const mcp = await startTurnMcpServer(tools, (name) => {
        foreignDetected = true;
        push({ ev: 'foreign_tool', name });
        child?.kill();
        finish();
      });

      const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
      let nextId = 1;

      try {
        const command = options.spawnOverride?.command ?? options.agyBin;
        const args = options.spawnOverride?.args ?? [
          'acp',
          '--stdio',
          '--sandbox',
          '--disable-telemetry',
          '--include-default-customizations=false',
          '--gemini-dir',
          geminiDir,
          '--app-data-dir',
          appDataDir,
        ];

        child = spawn(command, args, {
          cwd: sandboxDir,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });

        const proc = child;
        const onAbort = () => {
          proc.kill();
          finish();
        };
        signal.addEventListener('abort', onAbort, { once: true });

        const sendRpc = (payload: Record<string, unknown>) => {
          if (!proc.stdin || proc.stdin.destroyed) return;
          proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
        };

        const requestRpc = (method: string, params: Record<string, unknown>, timeoutMs?: number): Promise<unknown> =>
          new Promise((resolve, reject) => {
            const id = nextId++;
            let timer: NodeJS.Timeout | undefined;
            if (timeoutMs) {
              timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`agy acp ${method} timed out after ${timeoutMs}ms`));
              }, timeoutMs);
            }
            pending.set(id, {
              resolve: (val) => {
                if (timer) clearTimeout(timer);
                resolve(val);
              },
              reject: (err) => {
                if (timer) clearTimeout(timer);
                reject(err);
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

          // Response to one of our JSON-RPC calls.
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

          // Server-initiated request: session/request_permission -> deny anything outside LIBER_TOOLS!
          if (msg['method'] === 'session/request_permission' && msg['id'] !== undefined) {
            const params = (msg['params'] ?? {}) as {
              toolCall?: { title?: string; name?: string; rawInput?: Record<string, unknown> };
              options?: { optionId?: string; kind?: string }[];
            };
            const toolName = String(params.toolCall?.name ?? params.toolCall?.title ?? '');
            const normalized = normalizeToolName(toolName);
            const opts = params.options ?? [];
            if (isToolName(normalized)) {
              const allow = opts.find((o) => o.kind === 'allow_once' || o.kind === 'allow_always') ?? opts[0];
              sendRpc({ id: msg['id'], result: { outcome: { outcome: 'selected', optionId: allow?.optionId ?? 'allow_once' } } });
            } else {
              const deny = opts.find((o) => o.kind === 'reject_once' || o.kind === 'reject_always');
              sendRpc({
                id: msg['id'],
                result: deny ? { outcome: { outcome: 'selected', optionId: deny.optionId } } : { outcome: { outcome: 'cancelled' } },
              });
              foreignDetected = true;
              push({ ev: 'foreign_tool', name: toolName || 'unknown' });
              proc.kill();
              finish();
            }
            return;
          }

          // Streaming session updates.
          if (msg['method'] === 'session/update') {
            const params = (msg['params'] ?? {}) as {
              update?: {
                sessionUpdate?: string;
                content?: { type?: string; text?: string };
                title?: string;
                name?: string;
              };
            };
            const update = params.update;
            if (!update) return;
            if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string') {
              push({ ev: 'text', delta: update.content.text });
            } else if (update.sessionUpdate === 'tool_call') {
              const name = String(update.name ?? update.title ?? '');
              if (name && !isToolName(normalizeToolName(name))) {
                foreignDetected = true;
                push({ ev: 'foreign_tool', name });
                proc.kill();
                finish();
              }
            }
          }
        });

        proc.once('error', (err) => finish(err));
        proc.once('exit', (code) => {
          for (const waiter of pending.values()) {
            waiter.reject(new Error(`agy acp exited (${String(code)})`));
          }
          pending.clear();
          if (!closed) {
            if (foreignDetected || signal.aborted) finish();
            else finish(code === 0 ? undefined : new Error(`agy acp exited with code ${String(code)}`));
          }
        });

        // Kick off ACP handshake + prompt in the background while we yield queued events live.
        void (async () => {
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

            const created = (await requestRpc(
              'session/new',
              {
                cwd: sandboxDir,
                mcpServers: [
                  {
                    name: 'liberty',
                    command: process.execPath,
                    args: [MCP_BRIDGE_PATH],
                    env: [
                      { name: 'LIBERTY_MCP_URL', value: mcp.url },
                      { name: 'LIBERTY_MCP_TOKEN', value: mcp.token },
                      { name: 'LIBERTY_MCP_TOOLS', value: JSON.stringify(TOOL_DEFS) },
                    ],
                  },
                ],
                _meta: {
                  antigravity: {
                    systemPrompt: { append: true, text: request.system },
                  },
                },
              },
              handshakeTimeoutMs,
            )) as { sessionId?: string };

            const sessionId = created?.sessionId;
            if (!sessionId) throw new Error('agy acp session/new returned no sessionId');

            await requestRpc('session/prompt', {
              sessionId,
              prompt: [{ type: 'text', text: buildPromptText(request) }],
            });

            if (!foreignDetected) {
              push({ ev: 'end' });
            }
            finish();
          } catch (error) {
            if (!foreignDetected && !signal.aborted) {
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
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      } finally {
        if (child && !child.killed) {
          child.kill();
        }
        await mcp.close();
        try {
          rmSync(sandboxDir, { recursive: true, force: true });
        } catch {
          // Best-effort temp cleanup.
        }
      }
    },
  };
}
