import type { AccountConfig, McpToolConfig } from '@liberty/engine';
import type { EffectProvider, Integrations, IntegrationSettings } from '../integrations';

/** Owner-written description of the MCP tools worth proposing. Listing a tool in Settings alone grants nothing. */
export const MCP_DECISION_TOOLS_KEY = 'MCP_DECISION_TOOLS';

const LABELS: Readonly<Record<EffectProvider, string>> = { zitemaker: 'Zitemaker', gmail: 'Gmail', discord: 'Discord', github: 'GitHub', mcp: 'MCP server' };
const REFRESH_MS = 60_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const PROPERTY_TYPES: ReadonlySet<unknown> = new Set(['string', 'number', 'boolean']);
const RISKS: ReadonlySet<unknown> = new Set(['standard', 'money', 'delete', 'permission']);

function propertyOf(raw: unknown): McpToolConfig['properties'][string] | null {
  if (!isObject(raw) || !PROPERTY_TYPES.has(raw['type'])) return null;
  const max = typeof raw['maxLength'] === 'number' && raw['maxLength'] > 0 ? raw['maxLength'] : undefined;
  return { type: raw['type'] as 'string' | 'number' | 'boolean', required: raw['required'] === true, multiline: raw['multiline'] === true, ...(max === undefined ? {} : { maxLength: max }) };
}

function propertiesOf(raw: unknown): McpToolConfig['properties'] | null {
  if (!isObject(raw)) return null;
  const entries = Object.entries(raw).map(([name, value]) => [name, propertyOf(value)] as const);
  return entries.some(([, p]) => p === null) ? null : Object.fromEntries(entries as [string, NonNullable<ReturnType<typeof propertyOf>>][]);
}

function toolOf(raw: unknown): McpToolConfig | null {
  if (!isObject(raw)) return null;
  const tool = str(raw['tool']);
  const target = str(raw['targetProperty']);
  const properties = propertiesOf(raw['properties']);
  if (tool === null || target === null || properties === null) return null;
  const recipients = str(raw['recipientsProperty']);
  const risk = RISKS.has(raw['risk']) ? (raw['risk'] as McpToolConfig['risk']) : undefined;
  return { tool, label: str(raw['label']) ?? tool, eligible: raw['eligible'] === true, targetProperty: target, properties, ...(recipients === null ? {} : { recipientsProperty: recipients }), ...(risk === undefined ? {} : { risk }) };
}

/** A malformed entry is dropped, never repaired: a tool the owner did not describe cleanly is not offered. */
export function parseMcpTools(raw: string): readonly McpToolConfig[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.flatMap((entry) => toolOf(entry) ?? []) : [];
  } catch {
    return [];
  }
}

export interface DecisionAccounts {
  /** The accounts as last verified. Empty until the first refresh: nothing can be proposed before an account is bound. */
  accounts(): readonly AccountConfig[];
  /** Re-reads which account each configured credential acts as. A credential that cannot be verified drops out. */
  refresh(signal: AbortSignal, force?: boolean): Promise<void>;
}

/**
 * The accounts a decision can name. An account's id is what the provider says the credential acts as right now, so an
 * approval is bound to a real identity and a swapped credential no longer matches.
 */
export function createDecisionAccounts(integrations: Pick<Integrations, 'capabilities' | 'accountOf'>, settings: IntegrationSettings, now: () => number = Date.now): DecisionAccounts {
  let current: readonly AccountConfig[] = [];
  let verifiedAt = Number.NEGATIVE_INFINITY;

  async function build(signal: AbortSignal): Promise<readonly AccountConfig[]> {
    const tools = parseMcpTools(settings.getConnectorSecret(MCP_DECISION_TOOLS_KEY));
    const out: AccountConfig[] = [];
    for (const capability of integrations.capabilities()) {
      if (!capability.configured) continue;
      const id = await integrations.accountOf(capability.provider, signal).catch(() => null);
      if (id === null) continue;
      const operations = capability.provider === 'mcp' ? capability.operations.filter((name) => tools.some((t) => t.tool === name && t.eligible)) : capability.operations;
      out.push({ id, provider: capability.provider, label: LABELS[capability.provider], operations, ...(capability.provider === 'mcp' ? { mcp: tools } : {}) });
    }
    return out;
  }

  return {
    accounts: () => current,
    async refresh(signal, force = false) {
      if (!force && now() - verifiedAt < REFRESH_MS) return;
      current = await build(signal);
      verifiedAt = now();
    },
  };
}
