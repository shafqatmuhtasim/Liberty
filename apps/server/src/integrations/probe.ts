import { secretOf } from './effect-kit';
import type { McpAdapter } from './mcp-adapter';
import { MCP_KEYS } from './mcp-adapter';
import { IntegrationError, type ConnectorTestOutcome, type IntegrationSettings } from './types';
import { ZITEMAKER_KEYS, type ZitemakerClient } from './zitemaker';

/** The "Test" button of the connectors this module owns. Reads only. Messages never contain a credential. */

interface ProbeDeps {
  readonly zitemaker: ZitemakerClient;
  readonly mcp: McpAdapter;
  readonly settings: IntegrationSettings;
}

type Probe = { readonly ok: boolean; readonly message: string };

function reason(error: unknown): string {
  return error instanceof IntegrationError ? error.message : 'The check ended unexpectedly.';
}

async function probeZitemaker(deps: ProbeDeps, signal: AbortSignal): Promise<Probe> {
  const who = await deps.zitemaker.identify(signal);
  const missing = await deps.zitemaker.missingTools(signal);
  if (missing.length > 0) return { ok: false, message: `Connected as ${who.agentName}, but the dashboard does not offer ${missing.join(', ')}.` };
  if (who.crm === 'none') return { ok: false, message: `Connected as ${who.agentName}, but this agent has no CRM access.` };
  const today = await deps.zitemaker.read('get_today', {}, signal);
  const due = today.crm ? `${String(today.crm.follow_ups_due.length)} follow-up(s) due` : 'CRM not readable';
  return { ok: true, message: `Connected as ${who.agentName} (CRM ${who.crm}). Read get_today: ${due}.` };
}

async function probeMcp(deps: ProbeDeps, signal: AbortSignal): Promise<Probe> {
  const tools = await deps.mcp.inspect(signal);
  if (tools.length === 0) return { ok: true, message: 'Connected. No tools are allowed yet, so Liberty cannot act through this server.' };
  const missing = tools.filter((tool) => !tool.offered).map((tool) => tool.name);
  if (missing.length > 0) return { ok: false, message: `Connected, but the server does not offer ${missing.join(', ')}.` };
  return { ok: true, message: `Connected. ${String(tools.length)} allowed tool(s) offered.` };
}

async function measure(configured: boolean, signal: AbortSignal, probe: () => Promise<Probe>, empty: string): Promise<{ readonly mode: 'live' | 'starter'; readonly ok: boolean; readonly message: string; readonly latencyMs: number }> {
  const started = Date.now();
  if (!configured) return { mode: 'starter', ok: false, message: empty, latencyMs: 0 };
  try {
    signal.throwIfAborted();
    const result = await probe();
    return { mode: 'live', ...result, latencyMs: Date.now() - started };
  } catch (error) {
    return { mode: 'live', ok: false, message: reason(error), latencyMs: Date.now() - started };
  }
}

export async function runConnectorTest(id: string, deps: ProbeDeps, signal: AbortSignal): Promise<ConnectorTestOutcome | null> {
  if (id === 'zitemaker-crm') {
    const configured = secretOf(deps.settings, ZITEMAKER_KEYS.url) !== '' && secretOf(deps.settings, ZITEMAKER_KEYS.agentKey) !== '';
    return { id, ...(await measure(configured, signal, () => probeZitemaker(deps, signal), 'Not connected. Add the dashboard MCP URL and an agent key above.')) };
  }
  if (id === 'mcp') {
    const configured = secretOf(deps.settings, MCP_KEYS.url) !== '';
    return { id, ...(await measure(configured, signal, () => probeMcp(deps, signal), 'Not connected. Add the MCP server URL above.')) };
  }
  return null;
}
