import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Guard } from './process';
import type { OutputFile, ScriptLimits, WorkspaceResult } from './types';
import { fail, ok } from './types';
import type { ValidInput } from './validate';
import { FILE_NAME } from './validate';

const RUN_DIR = /^r-[0-9a-f]{16}$/;
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;

/** One run's staging directories. Everything the sandbox can reach lives here and is deleted afterwards. */
export interface RunDir {
  id: string;
  /** Read-only inside the sandbox as /work/in. */
  inDir: string;
  /** Writable inside the sandbox as /work/out. The only place a run can leave files. */
  outDir: string;
  /** Read-only inside the sandbox as /work/script. */
  scriptDir: string;
  cleanup(): Promise<void>;
}

export async function createRunDir(root: string): Promise<RunDir> {
  const runs = join(root, 'runs');
  await mkdir(runs, { recursive: true, mode: 0o700 });
  const id = `r-${randomBytes(8).toString('hex')}`;
  const base = join(runs, id);
  await mkdir(base, { mode: 0o700 });
  const dirs = { inDir: join(base, 'in'), outDir: join(base, 'out'), scriptDir: join(base, 'script') };
  for (const dir of Object.values(dirs)) await mkdir(dir, { mode: 0o700 });
  return { id, ...dirs, cleanup: () => rm(base, { recursive: true, force: true }) };
}

export async function stageInputs(dir: RunDir, inputs: readonly ValidInput[]): Promise<void> {
  for (const input of inputs) await writeFile(join(dir.inDir, input.name), input.bytes, { flag: 'wx', mode: 0o444 });
}

export const stageScript = (dir: RunDir, script: Buffer): Promise<void> =>
  writeFile(join(dir.scriptDir, 'main.js'), script, { flag: 'wx', mode: 0o444 });

export const stagePage = (dir: RunDir, html: Buffer): Promise<void> =>
  writeFile(join(dir.inDir, 'page.html'), html, { flag: 'wx', mode: 0o444 });

/** Removes run directories a crashed process left behind. Only directories this layer names are touched. */
export async function sweepStale(root: string, maxAgeMs: number, now: number = Date.now()): Promise<number> {
  const runs = join(root, 'runs');
  let names: string[];
  try {
    names = await readdir(runs);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names.filter((n) => RUN_DIR.test(n))) {
    const path = join(runs, name);
    const info = await lstat(path).catch(() => null);
    if (info?.isDirectory() && now - info.mtimeMs > maxAgeMs) {
      await rm(path, { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

/** Checks one output entry without following links. Returns its size when it is a plain bounded file. */
async function statOutput(path: string, name: string, limits: ScriptLimits): Promise<WorkspaceResult<number>> {
  if (!FILE_NAME.test(name)) return fail('output_rejected', `output name ${JSON.stringify(name)} is not a plain file name`);
  const info = await lstat(path);
  if (!info.isFile()) return fail('output_rejected', `output ${name} is not a regular file`);
  if (info.size > limits.maxFileBytes) return fail('output_limit', `output ${name} is over ${limits.maxFileBytes} bytes`);
  return ok(info.size);
}

async function readOutput(outDir: string, name: string, limits: ScriptLimits, usedBytes: number): Promise<WorkspaceResult<OutputFile>> {
  const path = join(outDir, name);
  const size = await statOutput(path, name, limits);
  if (!size.ok) return size;
  if (usedBytes + size.value > limits.maxOutputBytes) return fail('output_limit', `outputs are over ${limits.maxOutputBytes} bytes together`);
  const handle = await open(path, constants.O_RDONLY | NOFOLLOW);
  try {
    const bytes = await handle.readFile();
    if (bytes.length > limits.maxFileBytes) return fail('output_limit', `output ${name} grew past ${limits.maxFileBytes} bytes`);
    return ok({ name, bytes: new Uint8Array(bytes), sha256: createHash('sha256').update(bytes).digest('hex') });
  } finally {
    await handle.close();
  }
}

/** Reads the finished run's output directory. Symlinks, subdirectories, odd names, and oversize files are refused. */
export async function collectOutputs(outDir: string, limits: ScriptLimits): Promise<WorkspaceResult<OutputFile[]>> {
  try {
    const names = (await readdir(outDir)).sort();
    if (names.length > limits.maxOutputFiles) return fail('output_limit', `more than ${limits.maxOutputFiles} output files`);
    const files: OutputFile[] = [];
    let used = 0;
    for (const name of names) {
      const one = await readOutput(outDir, name, limits, used);
      if (!one.ok) return one;
      used += one.value.bytes.length;
      files.push(one.value);
    }
    return ok(files);
  } catch (error) {
    return fail('output_rejected', `could not read outputs: ${String(error)}`);
  }
}

/** Watches the output directory while the run is live, so a flood cannot fill the disk before the run ends. */
export function outputGuard(outDir: string, limits: ScriptLimits): Guard {
  return {
    intervalMs: 100,
    async check() {
      const names = await readdir(outDir);
      if (names.length > limits.maxOutputFiles) return 'too many output files';
      let total = 0;
      for (const name of names) {
        const info = await lstat(join(outDir, name));
        if (!info.isFile()) return 'output is not a regular file';
        total += info.size;
        if (total > limits.maxOutputBytes) return 'outputs are too large';
      }
      return null;
    },
  };
}
