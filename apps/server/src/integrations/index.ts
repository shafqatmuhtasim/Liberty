import { createDiscordAdapter } from './discord';
import { createEffectDispatcher, type EffectDispatcher } from './effects';
import type { EffectAdapter } from './effect-kit';
import { createGithubAdapter } from './github';
import { createGmailAdapter } from './gmail';
import { DEFAULT_LIMITS } from './http';
import { createMcpAdapter, type McpAdapter } from './mcp-adapter';
import { runConnectorTest } from './probe';
import {
  EFFECT_PROVIDERS,
  INTEGRATION_CONNECTORS,
  type ConnectorTestOutcome,
  type EffectProvider,
  type EffectRequest,
  type EffectResult,
  type IntegrationOptions,
  type IntegrationSettings,
  type LookupCandidate,
  type LookupVerdict,
  type ProviderCapability,
  type ReconcileResult,
} from './types';
import { createZitemakerClient, type ZitemakerReadName, type ZitemakerReads } from './zitemaker';
import { createZitemakerAdapter } from './zitemaker-effects';

export * from './types';
export { READ_TOOLS, WRITE_TOOLS, ZITEMAKER_KEYS } from './zitemaker';
export type { FindLeadsArgs, ZitemakerIdentity, ZitemakerReadName, ZitemakerReads } from './zitemaker';
export type { ZmApproval, ZmDraft, ZmLead, ZmLeadDetail, ZmPage, ZmQueue, ZmToday } from './zitemaker-schema';
export { createConnectorReaders } from './readers';
export type {
  ConnectorReaders,
  ConnectorReadersOptions,
  ConnectorReadStatus,
  DiscordChannelSummary,
  DiscordMessageSummary,
  GcalEventSummary,
  GcalFreeSlot,
  GithubIssueSummary,
  GmailSearchSummary,
  GmailThreadMessage,
  McpToolSummary,
} from './readers';

export interface Integrations {
  /**
   * Whether a prospect is already in the CRM. `new` is returned only when every page of every search was read and
   * nothing matched; any error, cap, malformed page or missing identity gives `unknown`.
   */
  lookup(candidate: LookupCandidate, signal: AbortSignal): Promise<LookupVerdict>;
  /** One of the six dashboard reads. Arguments and results are validated; failures throw `IntegrationError`. */
  read<N extends ZitemakerReadName>(name: N, args: ZitemakerReads[N]['args'], signal: AbortSignal): Promise<ZitemakerReads[N]['result']>;
  /** Performs an already-authorized external effect. Never throws for a provider problem. */
  dispatch(request: EffectRequest): Promise<EffectResult>;
  /** Reads the provider back after an `unknown` dispatch. Never writes. */
  reconcile(request: EffectRequest): Promise<ReconcileResult>;
  /** The account a credential acts as right now, for binding an owner decision to it. */
  accountOf(provider: EffectProvider, signal: AbortSignal): Promise<string>;
  /** What each provider can do and whether it has credentials. No secrets. */
  capabilities(): readonly ProviderCapability[];
  /** The Settings > Connectors "Test" button for the connector ids this module owns; `null` for any other id. */
  testConnector(id: string, signal?: AbortSignal): Promise<ConnectorTestOutcome | null>;
  /** Connector ids this module owns, so the caller can route test requests. */
  readonly connectorIds: readonly string[];
}

export function createIntegrations(settings: IntegrationSettings, options: IntegrationOptions = {}): Integrations {
  const fetchImpl = options.fetch ?? fetch;
  const limits = { ...DEFAULT_LIMITS, ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}) };
  const zitemaker = createZitemakerClient({ settings, fetch: fetchImpl, limits, ...(options.now ? { now: options.now } : {}) });
  const mcp: McpAdapter = createMcpAdapter({ settings, fetch: fetchImpl, limits });
  const adapters: readonly EffectAdapter[] = [
    createZitemakerAdapter(zitemaker, settings),
    createGmailAdapter({ settings, fetch: fetchImpl, limits, base: options.endpoints?.gmail, ensureFreshToken: options.ensureFreshToken }),
    createDiscordAdapter({ settings, fetch: fetchImpl, limits, base: options.endpoints?.discord }),
    createGithubAdapter({ settings, fetch: fetchImpl, limits, base: options.endpoints?.github }),
    mcp,
  ];
  const byProvider = new Map<string, EffectAdapter>(adapters.map((adapter) => [adapter.provider, adapter]));
  const dispatcher: EffectDispatcher = createEffectDispatcher(byProvider);

  return {
    lookup: (candidate, signal) => zitemaker.lookup(candidate, signal),
    read: (name, args, signal) => zitemaker.read(name, args, signal),
    dispatch: (request) => dispatcher.dispatch(request),
    reconcile: (request) => dispatcher.reconcile(request),
    accountOf: (provider, signal) => dispatcher.accountOf(provider, signal),
    capabilities: () => EFFECT_PROVIDERS.map((provider) => ({ provider, configured: byProvider.get(provider)?.configured() ?? false, operations: byProvider.get(provider)?.operations() ?? [] })),
    testConnector: (id, signal = AbortSignal.timeout(30_000)) => runConnectorTest(id, { zitemaker, mcp, settings }, signal),
    connectorIds: INTEGRATION_CONNECTORS,
  };
}
