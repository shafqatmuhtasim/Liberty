import { spawn, type ChildProcess } from 'node:child_process';

/** Something that watches a run from outside and may end it early, such as an output size check. */
export interface Guard {
  intervalMs: number;
  /** Returns a reason to stop the run, or null to let it continue. */
  check(): Promise<string | null>;
}

export interface RunSpec {
  command: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
  wallMs: number;
  maxStdoutBytes: number;
  maxStderrBytes: number;
  signal?: AbortSignal;
  guard?: Guard;
}

export type EndReason = 'exit' | 'timeout' | 'cancelled' | 'stdout_limit' | 'stderr_limit' | 'guard' | 'spawn_error';

export interface RunOutcome {
  reason: EndReason;
  exitCode: number | null;
  signal: string | null;
  stdout: Buffer;
  stderr: Buffer;
  durationMs: number;
  detail: string | null;
}

/** The only way this layer starts a process. Tests substitute it; production uses {@link runBounded}. */
export type Spawner = (spec: RunSpec) => Promise<RunOutcome>;

const REAP_GRACE_MS = 2_000;

class Capture {
  private chunks: Buffer[] = [];
  private size = 0;
  constructor(private readonly cap: number) {}

  /** Keeps at most `cap` bytes. Returns true when the stream went over. */
  push(chunk: Buffer): boolean {
    const room = this.cap - this.size;
    if (room > 0) {
      const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
      this.chunks.push(part);
      this.size += part.length;
    }
    return chunk.length > room;
  }

  bytes(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

/** Kills the child, and its whole process group where the platform has groups. */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    if (process.platform === 'win32') child.kill('SIGKILL');
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

class BoundedRun {
  private readonly started = Date.now();
  private readonly out: Capture;
  private readonly err: Capture;
  private readonly timers: NodeJS.Timeout[] = [];
  private child: ChildProcess | null = null;
  private reason: EndReason | null = null;
  private detail: string | null = null;
  private done = false;
  private guardBusy = false;

  constructor(
    private readonly spec: RunSpec,
    private readonly resolve: (outcome: RunOutcome) => void,
  ) {
    this.out = new Capture(spec.maxStdoutBytes);
    this.err = new Capture(spec.maxStderrBytes);
  }

  start(): void {
    if (this.spec.signal?.aborted) return this.finish(null, null, 'cancelled');
    try {
      this.child = spawn(this.spec.command, [...this.spec.args], {
        env: { ...this.spec.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
        shell: false,
      });
    } catch (error) {
      return this.finish(null, null, 'spawn_error', String(error));
    }
    this.attach(this.child);
  }

  private attach(child: ChildProcess): void {
    child.once('error', (error) => this.finish(null, null, 'spawn_error', error.message));
    child.once('close', (code, signal) => this.finish(code, signal));
    child.stdout?.on('data', (chunk: Buffer) => this.out.push(chunk) && this.stop('stdout_limit'));
    child.stderr?.on('data', (chunk: Buffer) => this.err.push(chunk) && this.stop('stderr_limit'));
    this.timers.push(setTimeout(() => this.stop('timeout'), this.spec.wallMs));
    this.spec.signal?.addEventListener('abort', () => this.stop('cancelled'), { once: true });
    this.watch();
  }

  private watch(): void {
    const { guard } = this.spec;
    if (!guard) return;
    this.timers.push(setInterval(() => void this.runGuard(guard), guard.intervalMs));
  }

  private async runGuard(guard: Guard): Promise<void> {
    if (this.guardBusy || this.done) return;
    this.guardBusy = true;
    try {
      const problem = await guard.check();
      if (problem) this.stop('guard', problem);
    } catch (error) {
      this.stop('guard', `guard failed: ${String(error)}`);
    } finally {
      this.guardBusy = false;
    }
  }

  private stop(reason: EndReason, detail: string | null = null): void {
    if (this.reason !== null || this.done) return;
    this.reason = reason;
    this.detail = detail;
    if (this.child) killTree(this.child);
    // A grandchild that holds the pipes open must not keep the caller waiting.
    this.timers.push(setTimeout(() => this.finish(null, 'SIGKILL'), REAP_GRACE_MS));
  }

  private finish(exitCode: number | null, signal: NodeJS.Signals | string | null, reason?: EndReason, detail?: string): void {
    if (this.done) return;
    this.done = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.child?.stdout?.destroy();
    this.child?.stderr?.destroy();
    this.resolve({
      reason: this.reason ?? reason ?? 'exit',
      exitCode,
      signal,
      stdout: this.out.bytes(),
      stderr: this.err.bytes(),
      durationMs: Date.now() - this.started,
      detail: this.detail ?? detail ?? null,
    });
  }
}

/**
 * Runs one process with a wall-clock limit, capped stdout and stderr, cancellation, and an optional outside guard.
 * No shell is involved and the environment is exactly `spec.env`. Always resolves; it never rejects.
 */
export function runBounded(spec: RunSpec): Promise<RunOutcome> {
  return new Promise((resolve) => new BoundedRun(spec, resolve).start());
}
