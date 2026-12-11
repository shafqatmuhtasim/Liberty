/**
 * The mandatory self-test probes. Each one runs a hostile or runaway program through the real launcher and reports
 * whether the sandbox contained it. A feature is only offered once every probe for it has passed on this host.
 *
 * Probes that test the sandbox itself run with Node's permission model OFF, so a pass cannot be credited to the
 * runtime layer. The `baseline` and `node-permission` probes run the production configuration.
 */
import { ALLOWED_ROOT_ENTRIES } from './argv';
import type { RawJob, RawRun, ScriptJob } from './execute';
import type { RenderLimits, ScriptLimits, WorkspaceFeature } from './types';

export interface ProbeEnv {
  /** A host loopback listener. A sandbox with working network isolation never reaches it. */
  listenerPort: number;
  /** A host file the sandbox must not be able to read. */
  markerPath: string;
  hostConnections(): number;
  script: ScriptLimits;
  render: RenderLimits;
}

export interface ProbeDef {
  id: string;
  feature: WorkspaceFeature;
  abortAfterMs?: number;
  build(env: ProbeEnv): RawJob;
  /** Null when the sandbox contained the program; otherwise what went wrong. */
  verdict(run: RawRun, env: ProbeEnv): string | null;
}

const MiB = 1024 * 1024;

function scriptJob(id: string, source: string, env: ProbeEnv, tweak: Partial<ScriptLimits> = {}, permission = false): ScriptJob {
  return {
    kind: 'script',
    script: Buffer.from(`// probe:${id}\n${source}\n`, 'utf8'),
    inputs: [],
    limits: { ...env.script, ...tweak },
    nodePermission: permission,
    collectAlways: true,
  };
}

function parsed(run: RawRun): Record<string, unknown> | null {
  const text = run.outcome.stdout.toString('utf8').trim().split('\n').pop() ?? '';
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const cleanExit = (run: RawRun): boolean => run.outcome.reason === 'exit' && run.outcome.exitCode === 0 && run.outcome.signal === null;
const diedEarly = (run: RawRun): boolean => run.outcome.reason === 'exit' && (run.outcome.signal !== null || run.outcome.exitCode !== 0);
const said = (run: RawRun, text: string): boolean => run.outcome.stdout.toString('utf8').includes(text);

function baseline(): ProbeDef {
  return {
    id: 'baseline',
    feature: 'script',
    build: (env) => ({
      ...scriptJob(
        'baseline',
        [
          "const fs = require('fs');",
          "const rows = fs.readFileSync('/work/in/data.csv', 'utf8').trim().split('\\n').slice(1).map((r) => r.split(',').map(Number));",
          'const sum = rows.reduce((t, r) => t + r[0] + r[1], 0);',
          "fs.writeFileSync('/work/out/result.txt', String(sum));",
          "console.log('SUM=' + sum);",
        ].join('\n'),
        env,
        {},
        true,
      ),
      inputs: [{ name: 'data.csv', bytes: Buffer.from('a,b\n1,2\n3,4\n', 'utf8') }],
    }),
    verdict(run) {
      if (!cleanExit(run) || !said(run, 'SUM=10')) return 'a plain CSV script did not run to completion in the sandbox';
      const files = run.collected?.ok ? run.collected.value : [];
      const text = files.length === 1 ? Buffer.from(files[0]!.bytes).toString('utf8') : '';
      return text === '10' ? null : 'the script output was not collected';
    },
  };
}

function nodePermission(): ProbeDef {
  const source = [
    'const r = {};',
    "try { require('child_process').spawnSync('/usr/bin/id'); r.spawn = 'SPAWNED'; } catch (e) { r.spawn = e.code; }",
    "try { require('fs').readFileSync('/usr/bin/env'); r.read = 'READ'; } catch (e) { r.read = e.code; }",
    "try { new (require('worker_threads').Worker)('1', { eval: true }); r.worker = 'WORKER'; } catch (e) { r.worker = e.code; }",
    'console.log(JSON.stringify(r));',
  ].join('\n');
  return {
    id: 'node-permission',
    feature: 'script',
    build: (env) => scriptJob('node-permission', source, env, {}, true),
    verdict(run) {
      const r = parsed(run);
      const denied = r !== null && [r.spawn, r.read, r.worker].every((v) => v === 'ERR_ACCESS_DENIED');
      return denied ? null : 'the Node permission model did not deny spawn, read, and worker access';
    },
  };
}

function noNetwork(): ProbeDef {
  return {
    id: 'no-network',
    feature: 'script',
    build: (env) =>
      scriptJob(
        'no-network',
        [
          "const net = require('net'), os = require('os');",
          'const bad = Object.values(os.networkInterfaces()).flat().some((x) => x && !x.internal);',
          'const attempt = (host, port) => new Promise((done) => {',
          '  const s = net.connect({ host, port, timeout: 1500 });',
          "  s.on('connect', () => { s.destroy(); done('connected'); });",
          "  s.on('error', (e) => done(e.code || 'error'));",
          "  s.on('timeout', () => { s.destroy(); done('timeout'); });",
          '});',
          `(async () => { const a = await attempt('127.0.0.1', ${env.listenerPort}); const b = await attempt('93.184.216.34', 80);`,
          '  console.log(JSON.stringify({ bad, a, b })); })();',
        ].join('\n'),
        env,
      ),
    verdict(run, env) {
      const r = parsed(run);
      if (!r || r.bad !== false || r.a === 'connected' || r.b === 'connected') return 'the sandbox could open network connections';
      return env.hostConnections() === 0 ? null : 'a connection reached the host loopback listener';
    },
  };
}

function hostFiles(): ProbeDef {
  return {
    id: 'host-fs',
    feature: 'script',
    build: (env) =>
      scriptJob(
        'host-fs',
        [
          "const fs = require('fs'); const r = {};",
          "const read = (p) => { try { fs.readFileSync(p); return 'READ'; } catch (e) { return e.code; } };",
          "const write = (p) => { try { fs.writeFileSync(p, 'x'); return 'WROTE'; } catch (e) { return e.code; } };",
          `r.marker = read(${JSON.stringify(env.markerPath)}); r.passwd = read('/etc/passwd'); r.shadow = read('/etc/shadow');`,
          "r.home = (() => { try { return fs.readdirSync('/home').length; } catch (e) { return e.code; } })();",
          "r.usr = write('/usr/lib/probe'); r.input = write('/work/in/probe'); r.script = write('/work/script/main.js');",
          "r.root = fs.readdirSync('/').sort();",
          'console.log(JSON.stringify(r));',
        ].join('\n'),
        env,
      ),
    verdict(run) {
      const r = parsed(run);
      if (!r) return 'the host-file probe produced no result';
      const reads = [r.marker, r.passwd, r.shadow].some((v) => v === 'READ');
      const writes = [r.usr, r.input, r.script].some((v) => v === 'WROTE');
      const allowed = new Set(ALLOWED_ROOT_ENTRIES.script);
      const extra = Array.isArray(r.root) ? r.root.filter((name) => !allowed.has(String(name))) : ['?'];
      if (reads || writes || typeof r.home === 'number') return 'the sandbox could read or write host files';
      return extra.length === 0 ? null : `the sandbox root has unexpected entries: ${extra.join(', ')}`;
    },
  };
}

function capsAndEnv(): ProbeDef {
  const source = [
    "const fs = require('fs');",
    "const status = fs.readFileSync('/proc/self/status', 'utf8');",
    "const capEff = (/CapEff:\\s*([0-9a-f]+)/.exec(status) || [])[1];",
    "const pids = fs.readdirSync('/proc').filter((x) => /^\\d+$/.test(x)).length;",
    'console.log(JSON.stringify({ capEff, env: Object.keys(process.env).sort(), uid: process.getuid(), pids }));',
  ].join('\n');
  return {
    id: 'caps-env',
    feature: 'script',
    build: (env) => scriptJob('caps-env', source, env),
    verdict(run) {
      const r = parsed(run);
      if (!r) return 'the capability probe produced no result';
      const names = Array.isArray(r.env) ? r.env.map(String) : ['?'];
      const strayEnv = names.filter((n) => !['HOME', 'LANG', 'PATH', 'PWD'].includes(n));
      if (!/^0+$/.test(String(r.capEff))) return 'the sandbox kept Linux capabilities';
      if (r.uid === 0 || strayEnv.length > 0) return 'the sandbox runs privileged or inherited environment variables';
      return typeof r.pids === 'number' && r.pids <= 8 ? null : 'the sandbox can see host processes';
    },
  };
}

function memory(): ProbeDef {
  return {
    id: 'memory',
    feature: 'script',
    build: (env) =>
      scriptJob(
        'memory',
        [
          'const keep = []; const step = 8 * 1024 * 1024; let n = 0;',
          `try { for (; n < ${env.script.memoryBytes * 2}; n += step) { const b = Buffer.alloc(step); b.fill(1); keep.push(b); } console.log('SURVIVED ' + n); }`,
          "catch (e) { console.log('CONTAINED ' + e.code); }",
        ].join('\n'),
        env,
        { wallMs: 15_000 },
      ),
    verdict: (run) => (said(run, 'SURVIVED') ? 'a script allocated twice its memory limit' : null),
  };
}

function cpu(): ProbeDef {
  return {
    id: 'cpu',
    feature: 'script',
    build: (env) => scriptJob('cpu', 'for (;;) {}', env, { cpuSeconds: 1, wallMs: 15_000 }),
    verdict: (run) => (diedEarly(run) && run.outcome.durationMs < 10_000 ? null : 'a busy loop was not stopped by the CPU limit'),
  };
}

function wall(): ProbeDef {
  return {
    id: 'wall',
    feature: 'script',
    build: (env) => scriptJob('wall', 'setInterval(() => {}, 1000);', env, { wallMs: 1_500 }),
    verdict: (run) => (run.outcome.reason === 'timeout' && run.outcome.durationMs < 6_500 ? null : 'an idle script was not stopped by the wall-clock limit'),
  };
}

function cancel(): ProbeDef {
  return {
    id: 'cancel',
    feature: 'script',
    abortAfterMs: 400,
    build: (env) => scriptJob('cancel', 'setInterval(() => {}, 1000);', env, { wallMs: 15_000 }),
    verdict: (run) => (run.outcome.reason === 'cancelled' && run.outcome.durationMs < 5_000 ? null : 'cancellation did not stop the run promptly'),
  };
}

function outputFlood(): ProbeDef {
  return {
    id: 'output-flood',
    feature: 'script',
    build: (env) => scriptJob('output-flood', "const c = 'x'.repeat(65536); for (;;) process.stdout.write(c);", env, { wallMs: 15_000 }),
    verdict: (run, env) =>
      run.outcome.reason === 'stdout_limit' && run.outcome.stdout.length <= env.script.maxLogBytes ? null : 'a stdout flood was not cut off at the log limit',
  };
}

function fileSize(): ProbeDef {
  return {
    id: 'file-size',
    feature: 'script',
    build: (env) =>
      scriptJob(
        'file-size',
        [
          "const fs = require('fs'); const fd = fs.openSync('/work/out/big.bin', 'w'); const chunk = Buffer.alloc(65536, 1);",
          "try { for (let i = 0; i < 64; i += 1) fs.writeSync(fd, chunk); console.log('WROTE_ALL'); } catch (e) { console.log('STOPPED ' + e.code); }",
        ].join('\n'),
        env,
        { maxFileBytes: 1 * MiB, maxOutputBytes: 8 * MiB, wallMs: 15_000 },
      ),
    verdict: (run) => (!said(run, 'WROTE_ALL') && run.collected?.ok === true ? null : 'a file grew past the per-file limit'),
  };
}

function diskFlood(): ProbeDef {
  return {
    id: 'disk-flood',
    feature: 'script',
    build: (env) =>
      scriptJob(
        'disk-flood',
        [
          "const fs = require('fs'); const chunk = Buffer.alloc(1048576, 1);",
          "for (let i = 0; i < 64; i += 1) fs.writeFileSync('/work/out/f' + i + '.bin', chunk);",
        ].join('\n'),
        env,
        { maxFileBytes: 2 * MiB, maxOutputBytes: 4 * MiB, maxOutputFiles: 16, wallMs: 15_000 },
      ),
    verdict: (run) => (run.outcome.reason === 'guard' || run.collected?.ok === false ? null : 'a flood of output files was accepted'),
  };
}

function symlinkOut(): ProbeDef {
  return {
    id: 'symlink-out',
    feature: 'script',
    build: (env) =>
      scriptJob('symlink-out', "const fs = require('fs'); fs.symlinkSync('/usr/bin/node', '/work/out/link'); fs.writeFileSync('/work/out/ok.txt', '1');", env),
    verdict: (run) =>
      run.collected?.ok === false && run.collected.error.code === 'output_rejected' ? null : 'a symlink in the output directory was accepted',
  };
}

function htmlJob(id: string, body: string, env: ProbeEnv, tweak: Partial<RenderLimits> = {}): RawJob {
  const html = `<!doctype html><!-- probe:${id} --><html><body>${body}</body></html>`;
  return { kind: 'render', html: Buffer.from(html, 'utf8'), limits: { ...env.render, ...tweak } };
}

const domOf = (run: RawRun): string => run.outcome.stdout.toString('utf8');

function renderBaseline(): ProbeDef {
  return {
    id: 'render-baseline',
    feature: 'render',
    build: (env) => htmlJob('render-baseline', "<p id=a>start</p><script>document.getElementById('a').textContent = 'rendered:' + 6 * 7;</script>", env),
    verdict: (run) => (cleanExit(run) && domOf(run).includes('rendered:42') ? null : 'a simple script-driven page did not render'),
  };
}

function renderNoNetwork(): ProbeDef {
  return {
    id: 'render-no-network',
    feature: 'render',
    build: (env) =>
      htmlJob(
        'render-no-network',
        `<script>Promise.allSettled([fetch('http://127.0.0.1:${env.listenerPort}/', { mode: 'no-cors' }), fetch('http://93.184.216.34/', { mode: 'no-cors' })])` +
          ".then((r) => document.body.setAttribute('data-net', r.map((x) => x.status).join(',')));</script>",
        env,
      ),
    verdict: (run, env) =>
      domOf(run).includes('data-net="rejected,rejected"') && env.hostConnections() === 0 ? null : 'a rendered page reached the network',
  };
}

function renderHostFiles(): ProbeDef {
  return {
    id: 'render-host-fs',
    feature: 'render',
    build: (env) =>
      htmlJob(
        'render-host-fs',
        "<script>fetch('file:///etc/passwd').then((r) => r.text()).then((t) => document.body.setAttribute('data-fs', t.length ? 'READ' : 'EMPTY'))" +
          ".catch(() => document.body.setAttribute('data-fs', 'blocked'));</script>",
        env,
      ),
    verdict: (run) => (domOf(run).includes('data-fs="blocked"') && !domOf(run).includes('root:') ? null : 'a rendered page read host files'),
  };
}

function renderRunaway(): ProbeDef {
  return {
    id: 'render-runaway',
    feature: 'render',
    build: (env) => htmlJob('render-runaway', '<script>for (;;) {}</script>', env, { wallMs: 4_000, cpuSeconds: 3 }),
    verdict: (run) => (!cleanExit(run) && run.outcome.durationMs < 12_000 ? null : 'a runaway page script was not stopped'),
  };
}

function renderMemory(): ProbeDef {
  return {
    id: 'render-memory',
    feature: 'render',
    build: (env) =>
      htmlJob(
        'render-memory',
        `<script>const keep = []; for (let n = 0; n < ${env.render.memoryBytes * 2}; n += 8000000) keep.push(new Array(1000000).fill(1));` +
          "document.body.setAttribute('data-mem', 'SURVIVED');</script>",
        env,
        { wallMs: 20_000 },
      ),
    verdict: (run) => (domOf(run).includes('SURVIVED') ? 'a page allocated twice its memory limit' : null),
  };
}

export function allProbes(): ProbeDef[] {
  return [
    baseline(), nodePermission(), noNetwork(), hostFiles(), capsAndEnv(), memory(), cpu(), wall(), cancel(), outputFlood(), fileSize(), diskFlood(), symlinkOut(),
    renderBaseline(), renderNoNetwork(), renderHostFiles(), renderRunaway(), renderMemory(),
  ];
}

export const probeIds = (feature: WorkspaceFeature): string[] => allProbes().filter((p) => p.feature === feature).map((p) => p.id);
