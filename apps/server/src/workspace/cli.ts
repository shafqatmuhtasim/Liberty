/**
 * Operator command: `tsx apps/server/src/workspace/cli.ts [check|selftest]`, with LIBERTY_WORKSPACE_* in the environment.
 *
 *   check     probes the host (read-only) and prints the capability report.
 *   selftest  runs the hostile-program probes and records the result. Only run it on the disposable host.
 *
 * Exit status is 0 only when the script feature ends up ready.
 */
import { loadWorkspaceConfig } from './config';
import { createWorkspace } from './service';

async function main(mode: string): Promise<number> {
  const workspace = createWorkspace(loadWorkspaceConfig(process.env));
  const report = await workspace.refresh();
  if (mode !== 'selftest') return print({ report }, report.script.state === 'ready');
  const run = await workspace.selfTest();
  if (!run.ok) return print({ report, error: run.error }, false);
  return print({ report: run.value.report, probes: run.value.results }, run.value.report.script.state === 'ready');
}

function print(value: unknown, ready: boolean): number {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  return ready ? 0 : 1;
}

const mode = process.argv[2] ?? 'check';
if (mode !== 'check' && mode !== 'selftest') {
  process.stderr.write('usage: cli.ts [check|selftest]\n');
  process.exit(2);
}
main(mode).then(
  (code) => process.exit(code),
  (error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exit(2);
  },
);
