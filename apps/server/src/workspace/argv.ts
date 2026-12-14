/**
 * Builds the one argv this layer ever launches. Pure and platform-neutral so it is testable anywhere.
 *
 *   bwrap <namespaces, mounts, env, caps> -- prlimit <rlimits> -- <node|browser> <fixed args>
 *
 * Nothing user-supplied is an argument: scripts and pages reach the sandbox as files this layer wrote, at fixed
 * sandbox paths. There is no shell, and no program other than the configured runtime is ever executed.
 */

export interface HostTools {
  bwrap: string;
  prlimit: string;
}

export interface ProcessLimits {
  cpuSeconds: number;
  memoryBytes: number;
  maxProcesses: number;
  maxOpenFiles: number;
  maxFileBytes: number;
  tmpBytes: number;
}

export interface HostDirs {
  inDir: string;
  outDir: string;
  scriptDir: string;
}

export type Program =
  | { kind: 'script'; hostNode: string; nodePermission: boolean }
  | { kind: 'render'; hostBrowser: string; settleMs: number };

export interface LaunchPlan {
  tools: HostTools;
  dirs: HostDirs;
  limits: ProcessLimits;
  program: Program;
}

export interface Launch {
  command: string;
  args: string[];
}

export interface NodePaths {
  input: string;
  output: string;
  script: string;
  scriptFile: string;
}

/** Paths as the sandboxed program sees them. */
export const INSIDE = {
  input: '/work/in',
  output: '/work/out',
  script: '/work/script',
  scriptFile: '/work/script/main.js',
  page: '/work/in/page.html',
  node: '/opt/runtime/node',
  browserDir: '/opt/browser',
  tmp: '/tmp',
} as const;

/** What the root of a sandbox may contain. The self-test fails if anything else shows up. */
export const ALLOWED_ROOT_ENTRIES: Readonly<Record<Program['kind'], readonly string[]>> = {
  script: ['dev', 'lib', 'lib64', 'opt', 'proc', 'tmp', 'usr', 'work'],
  render: ['dev', 'etc', 'lib', 'lib64', 'opt', 'proc', 'tmp', 'usr', 'work'],
};

/** Environment for the launcher itself: nothing from the server's environment passes through. */
export const LAUNCHER_ENV: Readonly<Record<string, string>> = { PATH: '/usr/bin:/bin' };

const MiB = 1024 * 1024;

/** Heap ceiling for Node, kept under the data-segment limit so V8 fails cleanly before the kernel does. */
export function heapMegabytes(memoryBytes: number): number {
  return Math.max(32, Math.floor((memoryBytes / MiB) * 0.6));
}

function isolationFlags(): string[] {
  return [
    '--unshare-user',
    '--unshare-ipc',
    '--unshare-pid',
    '--unshare-net',
    '--unshare-uts',
    '--unshare-cgroup-try',
    '--disable-userns',
    '--cap-drop',
    'ALL',
    '--die-with-parent',
    '--new-session',
    '--hostname',
    'workspace',
  ];
}

function systemMounts(tmpBytes: number): string[] {
  return [
    '--ro-bind', '/usr', '/usr',
    '--ro-bind-try', '/lib', '/lib',
    '--ro-bind-try', '/lib64', '/lib64',
    '--proc', '/proc',
    '--dev', '/dev',
    '--perms', '1777',
    '--size', String(tmpBytes),
    '--tmpfs', INSIDE.tmp,
  ];
}

function dataMounts(dirs: HostDirs, program: Program): string[] {
  const mounts = ['--ro-bind', dirs.inDir, INSIDE.input, '--bind', dirs.outDir, INSIDE.output];
  return program.kind === 'script' ? [...mounts, '--ro-bind', dirs.scriptDir, INSIDE.script] : mounts;
}

function runtimeMounts(program: Program): string[] {
  if (program.kind === 'script') return ['--ro-bind', program.hostNode, INSIDE.node];
  return ['--ro-bind', browserDir(program.hostBrowser), INSIDE.browserDir, '--ro-bind-try', '/etc/fonts', '/etc/fonts'];
}

function environmentFlags(): string[] {
  return ['--clearenv', '--setenv', 'PATH', '/usr/bin', '--setenv', 'HOME', INSIDE.tmp, '--setenv', 'LANG', 'C.UTF-8', '--chdir', INSIDE.output];
}

function browserDir(hostBrowser: string): string {
  const cut = Math.max(hostBrowser.lastIndexOf('/'), hostBrowser.lastIndexOf('\\'));
  return cut > 0 ? hostBrowser.slice(0, cut) : hostBrowser;
}

function browserName(hostBrowser: string): string {
  return hostBrowser.slice(Math.max(hostBrowser.lastIndexOf('/'), hostBrowser.lastIndexOf('\\')) + 1);
}

/** prlimit takes `--name=value`, so the program and its arguments follow after `--`. */
export function rlimitArgs(limits: ProcessLimits): string[] {
  return [
    `--cpu=${limits.cpuSeconds}`,
    `--data=${limits.memoryBytes}`,
    `--fsize=${limits.maxFileBytes}`,
    `--nofile=${limits.maxOpenFiles}`,
    `--nproc=${limits.maxProcesses}`,
    '--core=0',
  ];
}

/** Node arguments. With `nodePermission` the runtime itself also refuses spawning, workers, addons, and stray paths. */
export function nodeArgs(limits: ProcessLimits, nodePermission: boolean, paths: NodePaths = INSIDE): string[] {
  const permission = nodePermission
    ? ['--permission', `--allow-fs-read=${paths.input}`, `--allow-fs-read=${paths.script}`, `--allow-fs-read=${paths.output}`, `--allow-fs-write=${paths.output}`]
    : [];
  return [...permission, `--max-old-space-size=${heapMegabytes(limits.memoryBytes)}`, paths.scriptFile];
}

/**
 * Chromium arguments. The sandbox already has no network; the resolver rule and disabled background networking are a
 * second layer. `--no-sandbox` is deliberate: Chromium's own sandbox cannot nest inside this user namespace, and the
 * outer sandbox is the boundary.
 */
export function browserArgs(settleMs: number, heapMb: number): string[] {
  return [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--no-first-run',
    '--hide-scrollbars',
    `--user-data-dir=${INSIDE.tmp}/profile`,
    '--host-resolver-rules=MAP * ~NOTFOUND',
    `--js-flags=--max-old-space-size=${heapMb}`,
    `--virtual-time-budget=${settleMs}`,
    '--dump-dom',
    `file://${INSIDE.page}`,
  ];
}

function programArgs(plan: LaunchPlan): string[] {
  const { program, limits } = plan;
  if (program.kind === 'script') return [INSIDE.node, ...nodeArgs(limits, program.nodePermission)];
  const heap = Math.max(64, Math.floor(limits.memoryBytes / MiB / 3));
  return [`${INSIDE.browserDir}/${browserName(program.hostBrowser)}`, ...browserArgs(program.settleMs, heap)];
}

export function buildLaunch(plan: LaunchPlan): Launch {
  const { tools, dirs, limits, program } = plan;
  const args = [
    ...isolationFlags(),
    ...systemMounts(limits.tmpBytes),
    ...dataMounts(dirs, program),
    ...runtimeMounts(program),
    ...environmentFlags(),
    '--',
    tools.prlimit,
    ...rlimitArgs(limits),
    '--',
    ...programArgs(plan),
  ];
  return { command: tools.bwrap, args };
}

/** Paths visible inside the persistent warm exec container. */
export const EXEC_INSIDE = {
  space: '/work/space',
  brokerDir: '/work/broker',
  sdk: '/opt/sdk',
  node: '/opt/runtime/node',
  python: '/opt/runtime/python3',
  tmp: '/tmp',
} as const;

export interface ExecWorkerLaunchPlan {
  readonly tools: HostTools;
  readonly runtime: 'node' | 'python';
  readonly hostRuntimeBin: string;
  readonly sdkDir: string;
  readonly spaceDir: string;
  readonly brokerDir: string;
  readonly limits: ProcessLimits;
}

/** Builds a network-less bwrap launch for a persistent Node/Python worker sharing only `/work/space` and `/work/broker`. */
export function buildExecWorkerLaunch(plan: ExecWorkerLaunchPlan): Launch {
  const { tools, runtime, hostRuntimeBin, sdkDir, spaceDir, brokerDir, limits } = plan;
  const underUsr = hostRuntimeBin.startsWith('/usr/');
  const insideRuntime = underUsr ? hostRuntimeBin : runtime === 'node' ? EXEC_INSIDE.node : EXEC_INSIDE.python;
  const mounts = [
    ...isolationFlags(),
    ...systemMounts(limits.tmpBytes),
    '--dir',
    '/work',
    '--ro-bind',
    sdkDir,
    EXEC_INSIDE.sdk,
    '--bind',
    spaceDir,
    EXEC_INSIDE.space,
    '--bind',
    brokerDir,
    EXEC_INSIDE.brokerDir,
    ...(underUsr ? [] : ['--ro-bind', hostRuntimeBin, insideRuntime]),
    '--clearenv',
    '--setenv',
    'PATH',
    '/usr/bin:/bin',
    '--setenv',
    'HOME',
    EXEC_INSIDE.tmp,
    '--setenv',
    'TMPDIR',
    EXEC_INSIDE.tmp,
    '--setenv',
    'LANG',
    'C.UTF-8',
    ...(runtime === 'python' && underUsr ? ['--setenv', 'PYTHONHOME', '/usr'] : []),
    '--setenv',
    'LIBERTY_SPACE_DIR',
    EXEC_INSIDE.space,
    '--chdir',
    EXEC_INSIDE.space,
  ];
  const runtimeCmd =
    runtime === 'node'
      ? [
          insideRuntime,
          '--permission',
          `--allow-fs-read=${EXEC_INSIDE.sdk}`,
          `--allow-fs-read=${EXEC_INSIDE.space}`,
          `--allow-fs-read=${EXEC_INSIDE.brokerDir}`,
          `--allow-fs-write=${EXEC_INSIDE.space}`,
          `--max-old-space-size=${heapMegabytes(limits.memoryBytes)}`,
          `${EXEC_INSIDE.sdk}/worker.mjs`,
        ]
      : [insideRuntime, '-u', `${EXEC_INSIDE.sdk}/worker.py`];
  return {
    command: tools.bwrap,
    args: [...mounts, '--', tools.prlimit, ...rlimitArgs(limits), '--', ...runtimeCmd],
  };
}
