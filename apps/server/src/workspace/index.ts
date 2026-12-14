/**
 * Optional isolated execution layer: bounded offline scripts and sandboxed page rendering.
 *
 * Mounting (parent): `const workspace = createWorkspace(loadWorkspaceConfig(process.env));`, then
 * `await workspace.refresh()` at boot. Offer a feature only while `workspace.capability().script.state === 'ready'`
 * (or `.render`); `runScript` and `renderPage` re-check on every call and fail closed with a typed error. Off by default.
 */
export { loadWorkspaceConfig, DEFAULT_SCRIPT_LIMITS, DEFAULT_RENDER_LIMITS, CEILINGS } from './config';
export { createWorkspace } from './service';
export { createWorkspacePool } from './pool';
export type { WorkspacePool, WorkspacePoolDeps, WorkspacePoolExecRequest, WorkspacePoolExecResult, WorkspaceExecFileChange } from './pool';
export type { SelfTestSummary, WorkspaceDeps, WorkspaceService } from './service';
export type { ProbeResult } from './selftest';
export type {
  ApprovedSource,
  CapabilityReport,
  CapabilityState,
  FeatureStatus,
  InputFile,
  InputKind,
  LimitOverrides,
  OutputFile,
  RenderLimits,
  RenderOutput,
  RenderRequest,
  RunOptions,
  ScriptLimits,
  ScriptOutput,
  ScriptRequest,
  WorkspaceConfig,
  WorkspaceError,
  WorkspaceErrorCode,
  WorkspaceFeature,
  WorkspaceResult,
} from './types';
