/**
 * `/api/v1/library/workspace`: the owner's door to the isolated script runner, for the Library.
 *
 * Mounted after the device-auth middleware. Every route fails closed: nothing runs unless the service reports
 * the script feature `ready` (enabled, host checked, self-test passed and fresh), and the service re-checks
 * that on every call. The server never executes anything itself: a request becomes a validated `ScriptRequest`,
 * and only the service's bubblewrap launcher, with no shell and no caller-chosen argv, ever starts a process.
 * One run at a time, bounded request and response sizes, and a cancel route keyed by the caller's request id.
 */
import type { Context, Hono } from 'hono';
import type { Env } from '../app';
import { readBoundedJson } from '../skills/body';
import type { CapabilityReport, CapabilityState, InputFile, ScriptLimits, ScriptOutput, WorkspaceError, WorkspaceErrorCode, WorkspaceService } from './index';

export interface WorkspaceRoutesDeps {
  readonly workspace: WorkspaceService;
  /** The configured ceilings. Requests may only lower them, and the body cap is derived from them. */
  readonly limits: ScriptLimits;
  /** Least time between two host re-checks, so a held button cannot spawn probes in a loop. */
  readonly minRefreshMs?: number;
  readonly now?: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** JSON escaping can double a text's size; the rest is framing. */
const ESCAPE_FACTOR = 2;
const FRAMING_BYTES = 64 * 1024;
const DEFAULT_REFRESH_MS = 5_000;
const RETRY_AFTER_SECONDS = 2;

const GATE_CODE: Readonly<Record<CapabilityState, WorkspaceErrorCode>> = {
  disabled: 'disabled',
  unavailable: 'unavailable',
  untested: 'not_ready',
  ready: 'internal',
};

const STATUS: Readonly<Record<WorkspaceErrorCode, 400 | 409 | 422 | 429 | 500 | 503>> = {
  disabled: 503,
  unavailable: 503,
  not_ready: 503,
  invalid: 400,
  busy: 429,
  cancelled: 409,
  timeout: 422,
  resource_limit: 422,
  output_limit: 422,
  output_rejected: 422,
  script_failed: 422,
  internal: 500,
};

/** The most a script request may weigh on the wire. */
export const bodyCap = (limits: ScriptLimits): number => (limits.maxScriptBytes + limits.maxInputBytes) * ESCAPE_FACTOR + FRAMING_BYTES;

export interface LimitsView {
  readonly wallMs: number;
  readonly cpuSeconds: number;
  readonly memoryBytes: number;
  readonly maxInputFiles: number;
  readonly maxInputBytes: number;
  readonly maxScriptBytes: number;
  readonly maxCsvLines: number;
  readonly maxOutputFiles: number;
  readonly maxOutputBytes: number;
  readonly maxLogBytes: number;
}

const limitsView = (l: ScriptLimits): LimitsView => ({
  wallMs: l.wallMs,
  cpuSeconds: l.cpuSeconds,
  memoryBytes: l.memoryBytes,
  maxInputFiles: l.maxInputFiles,
  maxInputBytes: l.maxInputBytes,
  maxScriptBytes: l.maxScriptBytes,
  maxCsvLines: l.maxCsvLines,
  maxOutputFiles: l.maxOutputFiles,
  maxOutputBytes: l.maxOutputBytes,
  maxLogBytes: l.maxLogBytes,
});

const wireOutput = (out: ScriptOutput) => ({
  requestId: out.requestId,
  stdout: out.stdout,
  stderr: out.stderr,
  durationMs: out.durationMs,
  outputs: out.outputs.map((f) => ({ name: f.name, sha256: f.sha256, size: f.bytes.byteLength, base64: Buffer.from(f.bytes).toString('base64') })),
});

const errorBody = (error: WorkspaceError) => ({ error: { code: error.code, message: error.message } });

/** The fields of a script request this API accepts. Anything else in the body is ignored, never forwarded. */
function requestOf(body: Readonly<Record<string, unknown>>, requestId: string) {
  const inputs = body['inputs'];
  return {
    requestId,
    script: body['script'] as string,
    inputs: inputs as InputFile[] | undefined,
    limits: body['limits'] as Record<string, number> | undefined,
  };
}

function requestIdOf(body: Readonly<Record<string, unknown>>): string {
  const id = body['requestId'];
  if (typeof id !== 'string' || !UUID.test(id)) throw new TypeError('requestId must be a uuid you generate for this run');
  return id;
}

export function mountWorkspaceRoutes(app: Hono<Env>, deps: WorkspaceRoutesDeps): void {
  const { workspace, limits } = deps;
  const now = () => deps.now?.() ?? Date.now();
  const minRefresh = deps.minRefreshMs ?? DEFAULT_REFRESH_MS;
  const active = new Map<string, AbortController>();
  let slotTaken = false;
  let lastRefresh = Number.NEGATIVE_INFINITY;
  let refreshing: Promise<CapabilityReport> | null = null;

  const view = (report: CapabilityReport) => ({ capability: report, limits: limitsView(limits), running: active.size > 0 });

  /** Re-reads the host and the saved self-test. Coalesced, and spaced out, so it is safe to call from a button. */
  const refresh = (): Promise<CapabilityReport> => {
    if (refreshing) return refreshing;
    if (now() - lastRefresh < minRefresh) return Promise.resolve(workspace.capability());
    lastRefresh = now();
    refreshing = workspace.refresh().finally(() => {
      refreshing = null;
    });
    return refreshing;
  };

  const failure = (c: Context<Env>, error: WorkspaceError): Response => {
    if (error.code === 'busy') c.header('retry-after', String(RETRY_AFTER_SECONDS));
    return c.json(errorBody(error), STATUS[error.code]);
  };

  /** Checked and taken in one synchronous step, so two requests can never both pass while one reads its body. */
  const takeSlot = (): boolean => {
    if (slotTaken) return false;
    slotTaken = true;
    return true;
  };

  const execute = async (c: Context<Env>): Promise<Response> => {
    const body = await readBoundedJson(c.req.raw, bodyCap(limits));
    const requestId = requestIdOf(body);
    const controller = new AbortController();
    active.set(requestId, controller);
    c.req.raw.signal.addEventListener('abort', () => { controller.abort(); }, { once: true });
    try {
      const result = await workspace.runScript(requestOf(body, requestId), { signal: controller.signal });
      return result.ok ? c.json({ result: wireOutput(result.value) }) : failure(c, result.error);
    } finally {
      active.delete(requestId);
    }
  };

  const run = async (c: Context<Env>): Promise<Response> => {
    const gate = workspace.capability().script;
    if (gate.state !== 'ready') return failure(c, { code: GATE_CODE[gate.state], message: gate.reason ?? 'the workspace is not ready' });
    if (!takeSlot()) return failure(c, { code: 'busy', message: 'the workspace is running another request; try again shortly' });
    try {
      return await execute(c);
    } finally {
      slotTaken = false;
    }
  };

  const cancel = (c: Context<Env>): Response => {
    const id = c.req.param('requestId') ?? '';
    const controller = UUID.test(id) ? active.get(id) : undefined;
    if (!controller) return c.json({ error: { code: 'invalid', message: 'no such run is in progress' } }, 404);
    controller.abort();
    return c.json({ cancelled: true });
  };

  app.get('/api/v1/library/workspace', (c) => c.json(view(workspace.capability())));
  app.post('/api/v1/library/workspace/refresh', async (c) => c.json(view(await refresh())));
  app.post('/api/v1/library/workspace/script', run);
  app.post('/api/v1/library/workspace/script/:requestId/cancel', cancel);
}
