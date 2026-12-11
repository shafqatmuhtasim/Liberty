import { afterEach, describe, expect, it } from 'vitest';
import { collectOutputs, createRunDir, outputGuard, stageInputs, sweepStale } from '../workspace/layout';
import { runBounded, type RunSpec } from '../workspace/process';
import { DEFAULT_SCRIPT_LIMITS } from '../workspace/config';
import { existsSync, mkdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tempRoot } from './workspace-fixtures';

const node = (source: string, extra: Partial<RunSpec> = {}): RunSpec => ({
  command: process.execPath,
  args: ['-e', source],
  env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', ONLY_THIS: 'yes' },
  wallMs: 10_000,
  maxStdoutBytes: 64 * 1024,
  maxStderrBytes: 64 * 1024,
  ...extra,
});

describe('runBounded', () => {
  it('captures output and the exit code', async () => {
    const run = await runBounded(node("console.log('hi'); console.error('warn'); process.exit(3)"));
    expect(run.reason).toBe('exit');
    expect(run.exitCode).toBe(3);
    expect(run.stdout.toString()).toBe('hi\n');
    expect(run.stderr.toString()).toBe('warn\n');
  });

  it('gives the child exactly the environment it was handed', async () => {
    const run = await runBounded(node("console.log(process.env.ONLY_THIS, process.env.LIBERTY_SECRET ?? 'unset', process.env.DATABASE_URL ?? 'unset')"));
    expect(run.stdout.toString().trim()).toBe('yes unset unset');
  });

  it('passes arguments literally: there is no shell to interpret them', async () => {
    const hostile = 'a; echo INJECTED && $(whoami) `id` | cat';
    const run = await runBounded({ ...node('console.log(process.argv[1])'), args: ['-e', 'console.log(process.argv[1])', hostile] });
    expect(run.stdout.toString().trim()).toBe(hostile);
  });

  it('stops a run at the wall-clock limit', async () => {
    const run = await runBounded(node('setInterval(() => {}, 1000)', { wallMs: 400 }));
    expect(run.reason).toBe('timeout');
    expect(run.durationMs).toBeLessThan(4000);
  });

  it('stops a stdout flood at the cap and keeps only the cap', async () => {
    const run = await runBounded(node("const c = 'x'.repeat(65536); for (;;) process.stdout.write(c);", { maxStdoutBytes: 100_000 }));
    expect(run.reason).toBe('stdout_limit');
    expect(run.stdout.length).toBe(100_000);
  });

  it('stops a stderr flood at the cap', async () => {
    const run = await runBounded(node("const c = 'x'.repeat(65536); for (;;) process.stderr.write(c);", { maxStderrBytes: 10_000 }));
    expect(run.reason).toBe('stderr_limit');
    expect(run.stderr.length).toBe(10_000);
  });

  it('does not report a limit when output lands exactly on the cap', async () => {
    const run = await runBounded(node("process.stdout.write('x'.repeat(1000))", { maxStdoutBytes: 1000 }));
    expect(run.reason).toBe('exit');
    expect(run.stdout.length).toBe(1000);
  });

  it('cancels a running process', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    const run = await runBounded(node('setInterval(() => {}, 1000)', { signal: controller.signal }));
    expect(run.reason).toBe('cancelled');
    expect(run.durationMs).toBeLessThan(4000);
  });

  it('never starts a process whose signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const run = await runBounded(node("require('fs').writeFileSync('should-not-exist.txt', '1')", { signal: controller.signal }));
    expect(run.reason).toBe('cancelled');
    expect(existsSync('should-not-exist.txt')).toBe(false);
  });

  it('lets a guard end the run early with its reason', async () => {
    let checks = 0;
    const run = await runBounded(
      node('setInterval(() => {}, 1000)', { guard: { intervalMs: 20, check: async () => (++checks >= 3 ? 'too much output' : null) } }),
    );
    expect(run.reason).toBe('guard');
    expect(run.detail).toBe('too much output');
  });

  it('treats a throwing guard as a reason to stop', async () => {
    const run = await runBounded(
      node('setInterval(() => {}, 1000)', {
        guard: {
          intervalMs: 20,
          check: async () => {
            throw new Error('disk gone');
          },
        },
      }),
    );
    expect(run.reason).toBe('guard');
  });

  it('reports a program that cannot start without throwing', async () => {
    const run = await runBounded({ ...node(''), command: join(tempRoot(), 'no-such-binary') });
    expect(run.reason).toBe('spawn_error');
    expect(run.exitCode).toBeNull();
  });

  it('keeps the host event loop responsive while a child burns CPU', async () => {
    let worst = 0;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      worst = Math.max(worst, now - last - 20);
      last = now;
    }, 20);
    const run = await runBounded(node('const end = Date.now() + 1500; while (Date.now() < end) {}', { wallMs: 5000 }));
    clearInterval(timer);
    expect(run.reason).toBe('exit');
    expect(worst).toBeLessThan(250);
  });
});

describe('run directories and outputs', () => {
  const roots: string[] = [];
  const root = () => {
    const dir = tempRoot();
    roots.push(dir);
    return dir;
  };
  afterEach(async () => {
    for (const dir of roots.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  it('stages inputs read-only, then removes the whole run directory', async () => {
    const dir = await createRunDir(root());
    await stageInputs(dir, [{ name: 'a.csv', bytes: Buffer.from('a,b\n') }]);
    expect(existsSync(join(dir.inDir, 'a.csv'))).toBe(true);
    await dir.cleanup();
    expect(existsSync(dir.inDir)).toBe(false);
  });

  it('collects flat regular files with checksums, sorted', async () => {
    const dir = await createRunDir(root());
    writeFileSync(join(dir.outDir, 'b.txt'), 'two');
    writeFileSync(join(dir.outDir, 'a.csv'), 'one');
    const result = await collectOutputs(dir.outDir, DEFAULT_SCRIPT_LIMITS);
    expect(result.ok && result.value.map((f) => f.name)).toEqual(['a.csv', 'b.txt']);
    expect(result.ok && result.value[0]?.sha256).toBe('7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed');
  });

  it('refuses a subdirectory, a bad name, an oversize file, too many files, and too many bytes', async () => {
    const limits = { ...DEFAULT_SCRIPT_LIMITS, maxFileBytes: 10, maxOutputBytes: 15, maxOutputFiles: 3 };
    const probe = async (setup: (out: string) => void) => {
      const dir = await createRunDir(root());
      setup(dir.outDir);
      const result = await collectOutputs(dir.outDir, limits);
      return result.ok ? 'ok' : result.error.code;
    };
    expect(await probe((out) => mkdirSync(join(out, 'sub')))).toBe('output_rejected');
    expect(await probe((out) => writeFileSync(join(out, '.hidden'), 'x'))).toBe('output_rejected');
    expect(await probe((out) => writeFileSync(join(out, 'big.bin'), 'x'.repeat(11)))).toBe('output_limit');
    expect(await probe((out) => ['a', 'b', 'c', 'd'].forEach((n) => writeFileSync(join(out, n), 'x')))).toBe('output_limit');
    expect(await probe((out) => ['a', 'b'].forEach((n) => writeFileSync(join(out, n), 'x'.repeat(8))))).toBe('output_limit');
  });

  it('refuses a symlink in the output directory', async () => {
    const dir = await createRunDir(root());
    const target = join(root(), 'secret.txt');
    writeFileSync(target, 'host secret');
    try {
      symlinkSync(target, join(dir.outDir, 'link.txt'));
    } catch {
      return; // Creating symlinks needs a privilege some hosts withhold; the Linux isolation test covers it.
    }
    const result = await collectOutputs(dir.outDir, DEFAULT_SCRIPT_LIMITS);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.code).toBe('output_rejected');
  });

  it('guards a live output directory against floods', async () => {
    const limits = { ...DEFAULT_SCRIPT_LIMITS, maxOutputBytes: 100, maxOutputFiles: 2 };
    const dir = await createRunDir(root());
    const guard = outputGuard(dir.outDir, limits);
    expect(await guard.check()).toBeNull();
    writeFileSync(join(dir.outDir, 'a'), 'x'.repeat(101));
    expect(await guard.check()).toBe('outputs are too large');
    writeFileSync(join(dir.outDir, 'b'), 'x');
    writeFileSync(join(dir.outDir, 'c'), 'x');
    expect(await guard.check()).toBe('too many output files');
  });

  it('sweeps only stale run directories this layer created', async () => {
    const base = root();
    const old = await createRunDir(base);
    const fresh = await createRunDir(base);
    const stranger = join(base, 'runs', 'keep-me');
    mkdirSync(stranger);
    const past = new Date(Date.now() - 3 * 60 * 60 * 1000);
    utimesSync(join(base, 'runs', old.id), past, past);
    utimesSync(stranger, past, past);
    expect(await sweepStale(base, 60 * 60 * 1000)).toBe(1);
    expect(readdirSync(join(base, 'runs')).sort()).toEqual([fresh.id, 'keep-me'].sort());
  });
});
