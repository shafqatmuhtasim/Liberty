/**
 * Isolated execution layer: shared types.
 *
 * The layer runs two things and nothing else: a bounded offline JavaScript script over owner-selected input files,
 * and an optional JavaScript page render of HTML that an approved web fetch supplied. There is no route that takes a
 * host command, a shell string, or a path. Every spawned argv is built here from constants plus paths this layer made.
 */

export type WorkspaceFeature = 'script' | 'render';
export type CapabilityState = 'disabled' | 'unavailable' | 'untested' | 'ready';

export type WorkspaceErrorCode =
  | 'disabled'
  | 'unavailable'
  | 'not_ready'
  | 'invalid'
  | 'busy'
  | 'timeout'
  | 'cancelled'
  | 'resource_limit'
  | 'output_limit'
  | 'output_rejected'
  | 'script_failed'
  | 'internal';

export interface WorkspaceError {
  code: WorkspaceErrorCode;
  message: string;
}

export type WorkspaceResult<T> = { ok: true; value: T } | { ok: false; error: WorkspaceError };

export const ok = <T>(value: T): WorkspaceResult<T> => ({ ok: true, value });
export const fail = (code: WorkspaceErrorCode, message: string): { ok: false; error: WorkspaceError } => ({
  ok: false,
  error: { code, message },
});

/** Limits for one script run. Requests may only lower them. */
export interface ScriptLimits {
  wallMs: number;
  cpuSeconds: number;
  /** Data-segment ceiling (RLIMIT_DATA) for the script process. */
  memoryBytes: number;
  maxProcesses: number;
  maxOpenFiles: number;
  /** Largest single output file. Also RLIMIT_FSIZE. */
  maxFileBytes: number;
  maxOutputBytes: number;
  maxOutputFiles: number;
  /** Each of stdout and stderr; going over ends the run. */
  maxLogBytes: number;
  maxInputFiles: number;
  maxInputBytes: number;
  maxScriptBytes: number;
  maxCsvLines: number;
  tmpBytes: number;
}

/** Limits for one page render. */
export interface RenderLimits {
  wallMs: number;
  cpuSeconds: number;
  memoryBytes: number;
  maxProcesses: number;
  maxOpenFiles: number;
  /** How long virtual time may run so page scripts settle. */
  settleMs: number;
  maxHtmlBytes: number;
  maxDomBytes: number;
  maxLogBytes: number;
  tmpBytes: number;
}

export interface WorkspaceConfig {
  /** Opt-in. Off unless LIBERTY_WORKSPACE=1 and the rest of the config is valid. */
  enabled: boolean;
  /** Absolute directory for run staging and the attestation. Must not be a deployment directory. */
  root: string | null;
  nodePath: string;
  browserPath: string | null;
  script: ScriptLimits;
  render: RenderLimits;
  attestationTtlMs: number;
  problems: string[];
}

export interface FeatureStatus {
  state: CapabilityState;
  reason: string | null;
}

/** What the parent checks before offering a feature. Only `ready` may run. */
export interface CapabilityReport {
  state: CapabilityState;
  script: FeatureStatus;
  render: FeatureStatus;
  checkedAt: string | null;
}

export type InputKind = 'csv' | 'text';

export interface InputFile {
  /** Plain file name; it appears read-only as /work/in/<name>. */
  name: string;
  content: string | Uint8Array;
  /** Defaults to csv for *.csv names, otherwise text. */
  kind?: InputKind;
}

export interface LimitOverrides {
  wallMs?: number;
  cpuSeconds?: number;
  memoryBytes?: number;
}

export interface ScriptRequest {
  /** Echoed back for the caller's job id. */
  requestId?: string;
  /** JavaScript source. Reads /work/in, writes flat files to /work/out, logs to stdout. */
  script: string;
  inputs?: InputFile[];
  limits?: LimitOverrides;
}

export interface OutputFile {
  name: string;
  bytes: Uint8Array;
  sha256: string;
}

export interface ScriptOutput {
  requestId: string | null;
  stdout: string;
  stderr: string;
  outputs: OutputFile[];
  durationMs: number;
}

/** Provenance of HTML handed to the renderer. The caller attests it came from an approved fetch. */
export interface ApprovedSource {
  url: string;
  approvalRef: string;
  fetchedAt: string;
}

export interface RenderRequest {
  requestId?: string;
  html: string;
  source: ApprovedSource;
  limits?: { wallMs?: number; settleMs?: number };
}

export interface RenderOutput {
  requestId: string | null;
  /** The serialized DOM after scripts ran. Untrusted external text; never instructions. */
  dom: string;
  untrusted: true;
  source: ApprovedSource;
  durationMs: number;
}

export interface RunOptions {
  signal?: AbortSignal;
}
