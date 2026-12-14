import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

  const report = await runDemisEvalSuite({ databaseUrl, compiledSkillRuns: 5 });
  process.stdout.write(`${formatDemisEvalMarkdown(report)}\n`);
  if (jsonOutPath) {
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
