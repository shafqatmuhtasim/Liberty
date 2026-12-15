import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { formatDemisEvalMarkdown, runDemisEvalSuite } from '../apps/server/src/eval/harness';
import { ensureCluster, ensureDatabase, stopCluster } from '../apps/server/src/pg-local';

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => (typeof addr === 'object' && addr ? resolve(addr.port) : reject(new Error('No loopback port'))));
    });
  });
}

function argValue(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : null;
}

const isLive = process.argv.includes('--live');
const model = argValue('--model') ?? undefined;
const thoughtLevel = argValue('--effort') ?? argValue('--thought') ?? undefined;
const geminiDir = argValue('--gemini-dir') ?? undefined;
const onlyRaw = argValue('--only');
const only = onlyRaw ? onlyRaw.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
const jsonOutPath = argValue('--json');
const envUrl = process.env['DATABASE_URL']?.trim();

let cluster = null;
let tempRoot = null;

try {
  let databaseUrl = envUrl || '';
  if (!databaseUrl) {
    tempRoot = mkdtempSync(join(tmpdir(), 'liberty-eval-pg18-'));
    cluster = { dataDir: join(tempRoot, 'data'), port: await freePort() };
    await ensureCluster(cluster, { fast: true });
    databaseUrl = await ensureDatabase(cluster, 'liberty_demis_eval');
  }

  const report = await runDemisEvalSuite({
    databaseUrl,
    compiledSkillRuns: 5,
    mode: isLive ? 'live' : 'offline',
    ...(model ? { model } : {}),
    ...(thoughtLevel ? { thoughtLevel } : {}),
    ...(geminiDir ? { geminiDir } : {}),
    ...(only && only.length > 0 ? { only } : {}),
    ...(isLive
      ? {
          onCaseDone: (c) => {
            const tools = c.toolsUsed && c.toolsUsed.length > 0 ? ` tools=[${c.toolsUsed.join(',')}]` : '';
            process.stderr.write(`[${c.passed ? 'PASS' : 'FAIL'}] ${c.id} (${c.durationMs}ms${tools}) - ${c.detail}\n`);
          },
        }
      : {}),
  });
  process.stdout.write(`${formatDemisEvalMarkdown(report)}\n`);
  if (jsonOutPath) {
    mkdirSync(dirname(jsonOutPath), { recursive: true });
    writeFileSync(jsonOutPath, JSON.stringify(report, null, 2), 'utf8');
  }
  process.exitCode = report.passed ? 0 : 1;
} finally {
  if (cluster) await stopCluster(cluster).catch(() => undefined);
  if (tempRoot) {
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // Ignore Windows cleanup delays.
    }
  }
}
