import type { RawRun } from './execute';
import type { RunOutcome } from './process';
import type { ApprovedSource, RenderOutput, ScriptOutput, WorkspaceError, WorkspaceResult } from './types';
import { fail, ok } from './types';

const TAIL_BYTES = 1024;

/** The end of a log, for messages. It is the script's own text, never host paths. */
export function tail(bytes: Buffer): string {
  const text = bytes.subarray(Math.max(0, bytes.length - TAIL_BYTES)).toString('utf8').trim();
  return text === '' ? 'no error output' : text;
}

const OUT_OF_MEMORY = /heap out of memory|allocation failed|out of memory/i;

/** Exit codes 129-159 are 128 plus a signal: the sandbox's init reports a signalled child that way. */
const killedBySignal = (code: number | null): boolean => code !== null && code >= 129 && code <= 159;

function exitFailure(outcome: RunOutcome): WorkspaceError | null {
  if (outcome.signal !== null) return { code: 'resource_limit', message: `the program was stopped by ${outcome.signal}` };
  if (outcome.exitCode === 0) return null;
  if (killedBySignal(outcome.exitCode) || OUT_OF_MEMORY.test(outcome.stderr.toString('utf8'))) {
    return { code: 'resource_limit', message: 'the program exceeded a CPU, memory, or file-size limit' };
  }
  return { code: 'script_failed', message: `the program exited with code ${outcome.exitCode}: ${tail(outcome.stderr)}` };
}

/** Maps how a process ended to the error the caller sees, or null for a clean exit. */
export function endFailure(outcome: RunOutcome): WorkspaceError | null {
  switch (outcome.reason) {
    case 'exit':
      return exitFailure(outcome);
    case 'timeout':
      return { code: 'timeout', message: 'the run took longer than its time limit' };
    case 'cancelled':
      return { code: 'cancelled', message: 'the run was cancelled' };
    case 'stdout_limit':
    case 'stderr_limit':
      return { code: 'output_limit', message: 'the program wrote more log output than allowed' };
    case 'guard':
      return { code: 'output_limit', message: `the program's output was refused: ${outcome.detail ?? 'over a limit'}` };
    default:
      return { code: 'internal', message: 'the sandbox could not be started' };
  }
}

export function toScriptResult(requestId: string | null, run: RawRun): WorkspaceResult<ScriptOutput> {
  const failure = endFailure(run.outcome);
  if (failure) return { ok: false, error: failure };
  if (!run.collected) return fail('internal', 'the run left no output record');
  if (!run.collected.ok) return run.collected;
  const { outcome } = run;
  return ok({
    requestId,
    stdout: outcome.stdout.toString('utf8'),
    stderr: outcome.stderr.toString('utf8'),
    outputs: run.collected.value,
    durationMs: outcome.durationMs,
  });
}

export function toRenderResult(requestId: string | null, source: ApprovedSource, run: RawRun): WorkspaceResult<RenderOutput> {
  const failure = endFailure(run.outcome);
  if (failure) return { ok: false, error: failure };
  const dom = run.outcome.stdout.toString('utf8');
  if (dom.trim() === '') return fail('script_failed', 'the page produced no document');
  return ok({ requestId, dom, untrusted: true, source, durationMs: run.outcome.durationMs });
}
