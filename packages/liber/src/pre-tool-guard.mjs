#!/usr/bin/env node
/**
 * Liberty PreToolUse containment hook for `agy acp`.
 * Denies EVERY tool outside Liberty's 8 frozen MCP tools.
 */
const ALLOWED = new Set([
  'cat',
  'draft',
  'learn_reveal',
  'ls',
  'record',
  'rg',
  'show',
  'sql',
  'mcp__liberty__cat',
  'mcp__liberty__draft',
  'mcp__liberty__learn_reveal',
  'mcp__liberty__ls',
  'mcp__liberty__record',
  'mcp__liberty__rg',
  'mcp__liberty__show',
  'mcp__liberty__sql',
]);

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  raw += chunk;
});
process.stdin.on('end', () => {
  try {
    const payload = JSON.parse(raw || '{}');
    const name = String(payload?.toolCall?.name ?? payload?.tool_name ?? payload?.name ?? '');
    if (ALLOWED.has(name)) {
      process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
      return;
    }
    process.stdout.write(
      JSON.stringify({
        decision: 'deny',
        reason: `Tool "${name || 'unknown'}" is blocked by Liberty containment.`,
      }) + '\n',
    );
  } catch {
    process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'Malformed PreToolUse payload' }) + '\n');
  }
});
