import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { accessSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { buildExecWorkerLaunch, EXEC_INSIDE } from './argv';
import { BWRAP_CANDIDATES, PRLIMIT_CANDIDATES } from './host';
import type { WorkspaceService } from './service';
import type { ScriptLimits, WorkspaceConfig } from './types';

const MAX_WORKERS = 2;
const IDLE_TTL_MS = 5 * 60 * 1_000;
const DEFAULT_EVAL_TIMEOUT_MS = 25_000;
const PYTHON_LINUX_CANDIDATES = ['/usr/bin/python3', '/usr/local/bin/python3'] as const;

export interface WorkspaceExecFileChange {
  readonly relPath: string;
  readonly sha256: string;
}

export interface WorkspacePoolExecRequest {
  readonly runtime: 'node' | 'python';
  readonly code: string;
  readonly spaceScope: string;
  readonly bindBroker: (preferredUnixSocketPath?: string) => Promise<string>;
  readonly timeoutMs?: number;
  readonly signal: AbortSignal;
}

export interface WorkspacePoolExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: string;
  readonly changedFiles: readonly WorkspaceExecFileChange[];
}

export interface WorkspacePool {
  run(req: WorkspacePoolExecRequest): Promise<WorkspacePoolExecResult>;
  workerCount(): number;
  dispose(): Promise<void>;
}

export interface WorkspacePoolDeps {
  readonly config: WorkspaceConfig;
  readonly workspaceService?: WorkspaceService;
  readonly rootDir?: string;
  readonly allowDevFallback?: boolean;
  readonly nodeEnv?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly pythonPath?: string;
  readonly idleTtlMs?: number;
  readonly maxWorkers?: number;
}

interface PendingEval {
  readonly resolve: (res: WorkerEvalResponse) => void;
  readonly reject: (err: Error) => void;
}

interface WorkerEvalResponse {
  readonly id: string;
  readonly ok: boolean;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: string;
}

interface ManagedWorker {
  readonly key: string;
  readonly id: string;
  readonly runtime: 'node' | 'python';
  readonly spaceDir: string;
  readonly brokerDir: string;
  readonly sandboxed: boolean;
  readonly child: ChildProcess;
  readonly pending: Map<string, PendingEval>;
  busy: boolean;
  exited: boolean;
  lastUsedAt: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

function resolveSdkDir(): string {
  const adjacent = fileURLToPath(new URL('./sdk', import.meta.url));
  if (existsSync(join(adjacent, 'worker.mjs'))) return adjacent;
  const fromSrc = fileURLToPath(new URL('../../src/workspace/sdk', import.meta.url));
  if (existsSync(join(fromSrc, 'worker.mjs'))) return fromSrc;
  throw new Error(`Workspace SDK directory missing (checked ${adjacent} and ${fromSrc})`);
}

function firstExistingSync(candidates: readonly string[]): string | null {
  for (const p of candidates) {
    try {
      accessSync(p);
      return p;
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

function sanitizeScope(scope: string): string {
  const clean = scope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return clean || 'global';
}

async function resolvePythonBin(explicit: string | undefined, sandboxed: boolean): Promise<string> {
  if (explicit) return explicit;
  if (sandboxed) {
    const found = firstExistingSync(PYTHON_LINUX_CANDIDATES);
    if (found) return found;
    throw new Error('Python 3 runtime not found at /usr/bin/python3 or /usr/local/bin/python3');
  }
  const candidates = process.platform === 'win32' ? ['python3', 'python'] : ['python3', ...PYTHON_LINUX_CANDIDATES, 'python'];
  for (const cmd of candidates) {
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn(cmd, ['--version'], { stdio: 'ignore', timeout: 3_000 });
      child.once('error', () => resolve(false));
      child.once('exit', (code) => resolve(code === 0));
    });
    if (ok) return cmd;
  }
  throw new Error('Python 3 runtime is not installed or not on PATH');
}

async function snapshotDir(root: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!existsSync(root)) return map;
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (map.size >= 500) return;
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const bytes = await readFile(full);
        const sha = createHash('sha256').update(bytes).digest('hex');
        const rel = relative(root, full).replace(/\\/g, '/');
        map.set(rel, sha);
      }
    }
  };
  await walk(root);
  return map;
}

function diffSnapshots(before: Map<string, string>, after: Map<string, string>): WorkspaceExecFileChange[] {
  const changed: WorkspaceExecFileChange[] = [];
  for (const [relPath, sha256] of after.entries()) {
    if (before.get(relPath) !== sha256) {
      changed.push({ relPath, sha256 });
    }
  }
  return changed;
}

async function killWorkerAsync(w: ManagedWorker): Promise<void> {
  if (w.child.exitCode === null && w.child.signalCode === null) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        resolve();
      };
      const t = setTimeout(done, 1_500);
      t.unref?.();
      w.child.once('close', done);
      killWorker(w);
    });
  } else {
    killWorker(w);
  }
}

function killWorker(w: ManagedWorker): void {
  if (w.idleTimer) {
    clearTimeout(w.idleTimer);
    w.idleTimer = null;
  }
  w.exited = true;
  for (const entry of w.pending.values()) {
    entry.reject(new Error('Workspace worker terminated'));
  }
  w.pending.clear();
  if (!w.child.killed) {
    try {
      w.child.kill('SIGKILL');
    } catch {
      // Ignore already exited child.
    }
  }
  try {
    rmSync(w.brokerDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup failures.
  }
}

export function createWorkspacePool(deps: WorkspacePoolDeps): WorkspacePool {
  const env = deps.env ?? process.env;
  const nodeEnv = deps.nodeEnv ?? env['NODE_ENV'] ?? 'development';
  const allowDevFallback = deps.allowDevFallback ?? env['LIBERTY_WORKSPACE_DEV_FALLBACK'] === '1';
  const maxWorkers = Math.max(1, deps.maxWorkers ?? MAX_WORKERS);
  const idleTtlMs = Math.max(1_000, deps.idleTtlMs ?? IDLE_TTL_MS);
  const limits: ScriptLimits = deps.config.script;
  const sdkDir = resolveSdkDir();

  const poolRoot =
    deps.rootDir ??
    deps.config.root ??
    join(env['LOCALAPPDATA'] ?? join(homedir(), '.local', 'share'), 'liberty-dev-data', 'exec-spaces');

  const workers = new Map<string, ManagedWorker>();
  let evalCounter = 0;
  let disposed = false;

  const canUseBwrap = (): { readonly tools: { readonly bwrap: string; readonly prlimit: string } } | null => {
    if (process.platform !== 'linux') return null;
    if (deps.workspaceService && deps.workspaceService.capability().script.state !== 'ready') return null;
    const bwrap = firstExistingSync(BWRAP_CANDIDATES);
    const prlimit = firstExistingSync(PRLIMIT_CANDIDATES);
    if (!bwrap || !prlimit) return null;
    return { tools: { bwrap, prlimit } };
  };

  const resetIdleTimer = (w: ManagedWorker) => {
    if (w.idleTimer) clearTimeout(w.idleTimer);
    w.idleTimer = setTimeout(() => {
      if (!w.busy && workers.get(w.key) === w) {
        workers.delete(w.key);
        killWorker(w);
      }
    }, idleTtlMs);
    w.idleTimer.unref?.();
  };

  const evictIfNeeded = () => {
    while (workers.size >= maxWorkers) {
      let oldest: ManagedWorker | null = null;
      for (const candidate of workers.values()) {
        if (candidate.busy) continue;
        if (!oldest || candidate.lastUsedAt < oldest.lastUsedAt) oldest = candidate;
      }
      if (!oldest) break;
      workers.delete(oldest.key);
      killWorker(oldest);
    }
  };

  const spawnWorker = async (spaceScope: string, runtime: 'node' | 'python'): Promise<ManagedWorker> => {
    const safeScope = sanitizeScope(spaceScope);
    const spaceDir = join(poolRoot, 'spaces', safeScope);
    const workerId = randomUUID().slice(0, 10);
    const brokerDir = join(poolRoot, 'brokers', workerId);
    mkdirSync(spaceDir, { recursive: true, mode: 0o700 });
    mkdirSync(brokerDir, { recursive: true, mode: 0o700 });

    const bwrapHost = canUseBwrap();
    const sandboxed = bwrapHost !== null;
    if (!sandboxed) {
      if (nodeEnv === 'production') {
        throw new Error('Workspace sandbox unavailable in production (Linux bwrap + attested workspace required)');
      }
      if (!allowDevFallback) {
        throw new Error(
          'Workspace sandbox is unavailable on this host; set LIBERTY_WORKSPACE_DEV_FALLBACK=1 in non-production dev to enable bounded local workers',
        );
      }
    }

    let command: string;
    let args: string[];
    let childEnv: NodeJS.ProcessEnv;
    let cwd: string | undefined;

    if (sandboxed) {
      const hostRuntimeBin = runtime === 'node' ? deps.config.nodePath : await resolvePythonBin(deps.pythonPath, true);
      const launch = buildExecWorkerLaunch({
        tools: bwrapHost.tools,
        runtime,
        hostRuntimeBin,
        sdkDir,
        spaceDir,
        brokerDir,
        limits,
      });
      command = launch.command;
      args = launch.args;
      childEnv = { PATH: '/usr/bin:/bin' };
      cwd = undefined;
    } else {
      command = runtime === 'node' ? deps.config.nodePath : await resolvePythonBin(deps.pythonPath, false);
      args =
        runtime === 'node'
          ? [
              '--permission',
              `--allow-fs-read=${sdkDir}`,
              `--allow-fs-read=${spaceDir}`,
              `--allow-fs-write=${spaceDir}`,
              join(sdkDir, 'worker.mjs'),
            ]
          : ['-u', join(sdkDir, 'worker.py')];
      // Dev fallback strips sensitive server secrets while preserving OS PATH/SystemRoot so runtimes start cleanly on Windows.
      childEnv = {
        PATH: env['PATH'] ?? '',
        ...(env['SystemRoot'] ? { SystemRoot: env['SystemRoot'] } : {}),
        ...(env['TMP'] ? { TMP: env['TMP'] } : {}),
        ...(env['TEMP'] ? { TEMP: env['TEMP'] } : {}),
        HOME: spaceDir,
        LIBERTY_SPACE_DIR: spaceDir,
      };
      cwd = spaceDir;
    }

    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv,
      ...(cwd ? { cwd } : {}),
    });

    const key = `${safeScope}:${runtime}`;
    const worker: ManagedWorker = {
      key,
      id: workerId,
      runtime,
      spaceDir,
      brokerDir,
      sandboxed,
      child,
      pending: new Map(),
      busy: false,
      exited: false,
      lastUsedAt: Date.now(),
      idleTimer: null,
    };

    const rl = readline.createInterface({ input: child.stdout!, crlfDelay: Infinity });
    rl.on('line', (raw) => {
      const line = raw.trim();
      if (!line) return;
      let parsed: WorkerEvalResponse;
      try {
        parsed = JSON.parse(line) as WorkerEvalResponse;
      } catch {
        return;
      }
      const entry = worker.pending.get(parsed.id);
      if (entry) {
        worker.pending.delete(parsed.id);
        entry.resolve(parsed);
      }
    });

    const stderrChunks: string[] = [];
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrChunks.length < 32) stderrChunks.push(chunk.toString('utf8'));
    });

    const onTermination = (why: string) => {
      worker.exited = true;
      if (workers.get(key) === worker) workers.delete(key);
      const detail = stderrChunks.join('').trim();
      for (const entry of worker.pending.values()) {
        entry.reject(new Error(detail ? `${why}: ${detail}` : why));
      }
      worker.pending.clear();
    };
    child.once('error', (err) => onTermination(`Worker failed to start (${err.message})`));
    child.once('exit', (code, sig) => onTermination(`Worker exited (code ${String(code)}, signal ${String(sig)})`));

    return worker;
  };

  const run = async (req: WorkspacePoolExecRequest): Promise<WorkspacePoolExecResult> => {
    if (disposed) throw new Error('WorkspacePool has been disposed');
    req.signal.throwIfAborted();

    const safeScope = sanitizeScope(req.spaceScope);
    const key = `${safeScope}:${req.runtime}`;
    let worker = workers.get(key);
    if (worker && (worker.exited || worker.busy)) {
      if (worker.exited) workers.delete(key);
      worker = worker.busy ? await spawnWorker(safeScope, req.runtime) : undefined;
    }
    if (!worker) {
      evictIfNeeded();
      worker = await spawnWorker(safeScope, req.runtime);
      workers.set(key, worker);
    }

    worker.busy = true;
    worker.lastUsedAt = Date.now();
    if (worker.idleTimer) {
      clearTimeout(worker.idleTimer);
      worker.idleTimer = null;
    }

    const before = await snapshotDir(worker.spaceDir);
    evalCounter += 1;
    const evalId = `eval-${String(evalCounter)}`;

    const preferredHostSock = worker.sandboxed
      ? join(worker.brokerDir, `${evalId}.sock`)
      : undefined;
    const hostBrokerSock = await req.bindBroker(preferredHostSock);
    const workerBrokerSock = worker.sandboxed
      ? `${EXEC_INSIDE.brokerDir}/${evalId}.sock`
      : hostBrokerSock;

    const timeoutMs = req.timeoutMs ?? DEFAULT_EVAL_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onAbort = () => {
      const entry = worker!.pending.get(evalId);
      if (entry) {
        worker!.pending.delete(evalId);
        entry.reject(new DOMException('Execution aborted', 'AbortError'));
      }
      workers.delete(key);
      killWorker(worker!);
    };

    try {
      const response = await new Promise<WorkerEvalResponse>((resolve, reject) => {
        worker!.pending.set(evalId, { resolve, reject });
        timer = setTimeout(() => {
          const entry = worker!.pending.get(evalId);
          if (entry) {
            worker!.pending.delete(evalId);
            reject(new Error(`Execution timed out after ${String(timeoutMs)} ms`));
          }
          if (workers.get(key) === worker) workers.delete(key);
          killWorker(worker!);
        }, timeoutMs);
        timer.unref?.();

        req.signal.addEventListener('abort', onAbort, { once: true });

        const payload = `${JSON.stringify({ id: evalId, code: req.code, brokerSock: workerBrokerSock })}\n`;
        worker!.child.stdin!.write(payload, (err) => {
          if (err && worker!.pending.has(evalId)) {
            worker!.pending.delete(evalId);
            reject(err);
          }
        });
      });

      const after = await snapshotDir(worker.spaceDir);
      const changedFiles = diffSnapshots(before, after);
      return {
        exitCode: response.exitCode,
        stdout: response.stdout,
        stderr: response.stderr,
        ...(response.error ? { error: response.error } : {}),
        changedFiles,
      };
    } finally {
      if (timer) clearTimeout(timer);
      req.signal.removeEventListener('abort', onAbort);
      worker.busy = false;
      worker.lastUsedAt = Date.now();
      if (!worker.exited && workers.get(key) === worker && !disposed) {
        resetIdleTimer(worker);
      } else if (workers.get(key) !== worker) {
        killWorker(worker);
      }
    }
  };

  const dispose = async (): Promise<void> => {
    disposed = true;
    const all = [...workers.values()];
    workers.clear();
    await Promise.all(all.map((w) => killWorkerAsync(w)));
  };

  return {
    run,
    workerCount: () => workers.size,
    dispose,
  };
}
