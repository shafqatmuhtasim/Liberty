/**
 * Single source of truth for Liberty's tool allowlist, shared directly by TypeScript (`tools.ts`),
 * system prompt schemas (`prompt.ts`), and the Node PreToolUse containment guard (`pre-tool-guard.mjs`).
 * Kept strictly sorted alphabetically.
 */
export const LIBER_TOOLS = Object.freeze([
  'artifact',
  'browser',
  'cat',
  'connector',
  'delegate',
  'draft',
  'exec',
  'learn_reveal',
  'ls',
  'record',
  'rg',
  'show',
  'sql',
  'web',
]);

export const PARALLEL_READ_TOOLS = new Set(['cat', 'connector', 'ls', 'rg', 'sql', 'web']);
