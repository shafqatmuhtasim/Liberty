export type {
  BrowserApprovalGate,
  BrowserApprovalOutcome,
  BrowserApprovalRecord,
  BrowserApprovalResolveResult,
  BrowserApprovalStatus,
} from './approvals';
export { createBrowserApprovalGate } from './approvals';
export type {
  BrowserActionContext,
  BrowserActionRequest,
  BrowserActionResult,
  BrowserFramePayload,
  BrowserManager,
  BrowserManagerOptions,
  BrowserOp,
} from './manager';
export { createBrowserManager, resolveBrowserExecutable } from './manager';
export type { BrowserDomainPolicy, BrowserUrlGuardOptions, ElementRefMeta, SensitiveClassification } from './policy';
export {
  BrowserPolicyError,
  checkBrowserUrl,
  classifyBrowserAction,
  formatA11ySnapshot,
  isAllowedSubresourceUrl,
} from './policy';
export { mountBrowserRoutes } from './routes';
