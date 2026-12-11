import { checkEndpoint, DEFAULT_LIMITS, isRecord, type HttpLimits } from './http';
import { createMcpClient, type McpClient } from './mcp-client';
import { IntegrationError, type FetchLike, type IntegrationSettings, type LookupCandidate, type LookupVerdict } from './types';
import { bestGrade, gradeLead, hasIdentity, searchTerms } from './zitemaker-match';
import {
  parseApproval,
  parseLead,
  parseLeadDetail,
  parseLeadList,
  parseOutcome,
  parsePage,
  parseQueue,
  parseToday,
  type ZmApproval,
  type ZmLead,
  type ZmLeadDetail,
  type ZmOutcome,
  type ZmPage,
  type ZmQueue,
  type ZmToday,
} from './zitemaker-schema';

/**
 * The dashboard side of Liberty's CRM integration: a direct Streamable HTTP MCP client authenticated as one dedicated
 * agent. It is independent of the legacy `/v1/events` feed and of the `zitemaker` connector's settings.
 *
 * The dashboard lists every tool, human-only ones included, and a listed tool or a read-only hint grants nothing. So the
 * tools Liberty may call are named here, and `call` refuses any other name before it reaches the network.
 */

export const ZITEMAKER_KEYS = { url: 'ZITEMAKER_MCP_URL', agentKey: 'ZITEMAKER_AGENT_KEY' } as const;

export const READ_TOOLS = ['get_today', 'list_due_followups', 'list_approval_queue', 'find_leads', 'get_lead', 'get_approval_status'] as const;
export const WRITE_TOOLS = ['add_lead', 'add_draft'] as const;
/** Used only to learn which agent the configured key is, so a decision can be bound to it. */
const IDENTITY_TOOL = 'list_agents';
const CALLABLE: ReadonlySet<string> = new Set<string>([...READ_TOOLS, ...WRITE_TOOLS, IDENTITY_TOOL]);

export type ZitemakerReadName = (typeof READ_TOOLS)[number];
export type ZitemakerWriteName = (typeof WRITE_TOOLS)[number];

export interface FindLeadsArgs {
  readonly query?: string;
  readonly stage?: string;
  readonly owner_id?: string;
  readonly niche?: string;
  readonly source?: string;
  readonly state?: string;
  readonly flagged?: boolean;
  readonly needs_contact?: boolean;
  readonly follow_up_due?: boolean;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface ZitemakerReads {
  readonly get_today: { readonly args: Readonly<Record<string, never>>; readonly result: ZmToday };
  readonly list_due_followups: { readonly args: Readonly<Record<string, never>>; readonly result: readonly ZmLead[] };
  readonly list_approval_queue: { readonly args: Readonly<Record<string, never>>; readonly result: ZmQueue };
  readonly find_leads: { readonly args: FindLeadsArgs; readonly result: ZmPage<ZmLead> };
  readonly get_lead: { readonly args: { readonly lead_id: string }; readonly result: ZmLeadDetail };
  readonly get_approval_status: { readonly args: { readonly approval_id: string }; readonly result: ZmApproval };
}

export interface ZitemakerIdentity {
  /** What an owner decision binds to: dashboard origin plus agent id. Never contains the key. */
  readonly account: string;
  readonly agentId: string;
  readonly agentName: string;
  readonly crm: 'none' | 'read' | 'write';
}

export interface ZitemakerConfig {
  readonly url: URL;
  readonly key: string;
  readonly keyId: string;
}

const KEY_FORMAT = /^zk_(key_[0-9a-z]+)_[A-Za-z0-9_-]{43}$/;

export function readZitemakerConfig(settings: IntegrationSettings): ZitemakerConfig {
  const rawUrl = settings.getConnectorSecret(ZITEMAKER_KEYS.url).trim();
  const key = settings.getConnectorSecret(ZITEMAKER_KEYS.agentKey).trim();
  if (rawUrl === '' || key === '') throw new IntegrationError('not_configured', 'Add the dashboard MCP URL and the agent key in Settings > Connectors.');
  const keyId = KEY_FORMAT.exec(key)?.[1];
  if (!keyId) throw new IntegrationError('not_configured', 'The Zitemaker credential must be an agent key (zk_…), not a user token.');
  return { url: checkEndpoint(rawUrl, 'The dashboard MCP URL'), key, keyId };
}

type Args = Readonly<Record<string, unknown>>;

function exactKeys(args: unknown, allowed: readonly string[], op: string): Args {
  if (!isRecord(args)) throw new IntegrationError('invalid_input', `${op} takes an object of arguments.`);
  const stray = Object.keys(args).find((key) => !allowed.includes(key));
  if (stray) throw new IntegrationError('invalid_input', `${op} does not take "${stray}".`);
  return args;
}

function textArg(args: Args, key: string, op: string): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '' || value.length > 500) throw new IntegrationError('invalid_input', `${op}: "${key}" must be non-empty text.`);
  return value;
}

function boolArg(args: Args, key: string, op: string): boolean | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new IntegrationError('invalid_input', `${op}: "${key}" must be true or false.`);
  return value;
}

const FIND_TEXT = ['query', 'stage', 'owner_id', 'niche', 'source', 'state', 'cursor'] as const;
const FIND_BOOL = ['flagged', 'needs_contact', 'follow_up_due'] as const;

function findArgs(raw: unknown): Args {
  const args = exactKeys(raw, [...FIND_TEXT, ...FIND_BOOL, 'limit'], 'find_leads');
  const out: Record<string, unknown> = {};
  for (const key of FIND_TEXT) out[key] = textArg(args, key, 'find_leads');
  for (const key of FIND_BOOL) out[key] = boolArg(args, key, 'find_leads');
  const limit = args['limit'];
  if (limit !== undefined && !(typeof limit === 'number' && Number.isInteger(limit) && limit >= 1 && limit <= 100)) throw new IntegrationError('invalid_input', 'find_leads: "limit" must be a whole number from 1 to 100.');
  out['limit'] = limit;
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined));
}

function idArg(key: string, op: string) {
  return (raw: unknown): Args => {
    const args = exactKeys(raw, [key], op);
    const id = textArg(args, key, op);
    if (id === undefined) throw new IntegrationError('invalid_input', `${op}: "${key}" is required.`);
    return { [key]: id };
  };
}

const noArgs = (name: string) => (raw: unknown): Args => exactKeys(raw ?? {}, [], name);

interface ReadSpec {
  readonly args: (raw: unknown) => Args;
  readonly result: (raw: unknown) => unknown;
}

const READ_SPECS: Readonly<Record<ZitemakerReadName, ReadSpec>> = {
  get_today: { args: noArgs('get_today'), result: parseToday },
  list_due_followups: { args: noArgs('list_due_followups'), result: parseLeadList },
  list_approval_queue: { args: noArgs('list_approval_queue'), result: parseQueue },
  find_leads: { args: findArgs, result: (raw) => parsePage(raw, parseLead) },
  get_lead: { args: idArg('lead_id', 'get_lead'), result: parseLeadDetail },
  get_approval_status: { args: idArg('approval_id', 'get_approval_status'), result: parseApproval },
};

const NEEDS_CRM: ReadonlySet<string> = new Set(['list_due_followups', 'list_approval_queue', 'find_leads', 'get_lead']);
const PERMISSION_LEVELS = ['none', 'read', 'write'] as const;

function parseIdentity(raw: unknown, config: ZitemakerConfig): ZitemakerIdentity {
  const agents = Array.isArray(raw) ? (raw as unknown[]) : null;
  if (!agents) throw new IntegrationError('invalid_response', 'The dashboard did not return its agent list.');
  const mine = agents.find((agent) => isRecord(agent) && Array.isArray(agent['key_ids']) && agent['key_ids'].includes(config.keyId));
  if (!isRecord(mine) || typeof mine['id'] !== 'string' || typeof mine['name'] !== 'string') {
    throw new IntegrationError('account_mismatch', 'The configured key does not belong to any agent the dashboard lists.');
  }
  if (mine['active'] !== true) throw new IntegrationError('forbidden', 'The dashboard has switched this agent off.');
  const level = isRecord(mine['permissions']) ? mine['permissions']['crm'] : undefined;
  const crm = PERMISSION_LEVELS.find((each) => each === level);
  if (!crm) throw new IntegrationError('invalid_response', 'The dashboard did not report this agent’s CRM permission.');
  return { account: `zitemaker:${config.url.origin}#${mine['id']}`, agentId: mine['id'], agentName: mine['name'], crm };
}

export interface ZitemakerClient {
  /** Reads and checks the agent behind the configured key, fresh from the dashboard. */
  identify(signal: AbortSignal): Promise<ZitemakerIdentity>;
  /** The same, remembered briefly, for reads. */
  identity(signal: AbortSignal): Promise<ZitemakerIdentity>;
  read<N extends ZitemakerReadName>(name: N, args: ZitemakerReads[N]['args'], signal: AbortSignal): Promise<ZitemakerReads[N]['result']>;
  /** One allowlisted dashboard tool, answered as the dashboard's own outcome envelope. */
  call(name: ZitemakerReadName | ZitemakerWriteName, args: Args, signal: AbortSignal): Promise<ZmOutcome>;
  lookup(candidate: LookupCandidate, signal: AbortSignal): Promise<LookupVerdict>;
  missingTools(signal: AbortSignal): Promise<readonly string[]>;
}

export interface ZitemakerClientOptions {
  readonly settings: IntegrationSettings;
  readonly fetch: FetchLike;
  readonly limits?: HttpLimits;
  readonly now?: () => number;
}

const IDENTITY_TTL_MS = 60_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

function failureOfOutcome(outcome: Extract<ZmOutcome, { status: 'error' }>): IntegrationError {
  const message = outcome.message === '' ? 'The dashboard refused the call.' : outcome.message.slice(0, 200);
  if (outcome.code === 'forbidden' || outcome.code === 'not_visible') return new IntegrationError('forbidden', message);
  if (outcome.code === 'invalid') return new IntegrationError('invalid_input', message);
  return new IntegrationError('provider_error', message);
}

export function createZitemakerClient(options: ZitemakerClientOptions): ZitemakerClient {
  const limits = options.limits ?? DEFAULT_LIMITS;
  const now = options.now ?? Date.now;
  let cached: { readonly fingerprint: string; readonly client: McpClient } | null = null;
  let identityCache: { readonly fingerprint: string; readonly at: number; readonly value: ZitemakerIdentity } | null = null;

  function session(): { readonly config: ZitemakerConfig; readonly client: McpClient; readonly fingerprint: string } {
    const config = readZitemakerConfig(options.settings);
    const fingerprint = `${config.url.href}|${config.key}`;
    if (cached?.fingerprint !== fingerprint) cached = { fingerprint, client: createMcpClient({ url: config.url, token: config.key, fetch: options.fetch, limits }) };
    return { config, client: cached.client, fingerprint };
  }

  async function call(name: string, args: Args, signal: AbortSignal): Promise<ZmOutcome> {
    if (!CALLABLE.has(name)) throw new IntegrationError('not_allowed', `Liberty does not call the dashboard tool "${name}".`);
    const result = await session().client.callTool(name, args, signal);
    if (result.value === undefined) throw new IntegrationError('invalid_response', 'The dashboard answered without a result.');
    return parseOutcome(result.value);
  }

  async function okValue(name: string, args: Args, signal: AbortSignal): Promise<unknown> {
    const outcome = await call(name, args, signal);
    if (outcome.status === 'ok') return outcome.value;
    if (outcome.status === 'error') throw failureOfOutcome(outcome);
    throw new IntegrationError('invalid_response', `${name} is a read and cannot wait for approval.`);
  }

  async function identify(signal: AbortSignal): Promise<ZitemakerIdentity> {
    const { config, fingerprint } = session();
    const value = parseIdentity(await okValue(IDENTITY_TOOL, {}, signal), config);
    identityCache = { fingerprint, at: now(), value };
    return value;
  }

  async function identity(signal: AbortSignal): Promise<ZitemakerIdentity> {
    const { fingerprint } = session();
    if (identityCache?.fingerprint === fingerprint && now() - identityCache.at < IDENTITY_TTL_MS) return identityCache.value;
    return identify(signal);
  }

  async function read<N extends ZitemakerReadName>(name: N, args: ZitemakerReads[N]['args'], signal: AbortSignal): Promise<ZitemakerReads[N]['result']> {
    const spec = READ_SPECS[name] as ReadSpec | undefined;
    if (!spec || !(READ_TOOLS as readonly string[]).includes(name)) throw new IntegrationError('not_allowed', `"${String(name)}" is not a Zitemaker read Liberty supports.`);
    const checked = spec.args(args);
    const found = await identity(signal);
    if (found.crm === 'none' && NEEDS_CRM.has(name)) throw new IntegrationError('forbidden', 'The agent has no CRM access.');
    return spec.result(await okValue(name, checked, signal)) as ZitemakerReads[N]['result'];
  }

  async function missingTools(signal: AbortSignal): Promise<readonly string[]> {
    const listed = new Set((await session().client.listTools(signal)).map((tool) => tool.name));
    return [...READ_TOOLS, IDENTITY_TOOL].filter((tool) => !listed.has(tool));
  }

  /** Every page of one search, or `null` when the search could not be completed. */
  async function sweep(query: string, signal: AbortSignal): Promise<ZmLead[] | null> {
    const leads: ZmLead[] = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = await read('find_leads', { query, limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) }, signal);
      leads.push(...result.items);
      if (result.next_cursor === null) return leads;
      if (seen.has(result.next_cursor) || result.items.length === 0) return null;
      seen.add(result.next_cursor);
      cursor = result.next_cursor;
    }
    return null;
  }

  async function lookup(candidate: LookupCandidate, signal: AbortSignal): Promise<LookupVerdict> {
    if (!hasIdentity(candidate)) return 'unknown';
    try {
      const sweeps: (ZmLead[] | null)[] = [];
      for (const term of searchTerms(candidate)) sweeps.push(await sweep(term, signal));
      const grade = bestGrade(sweeps.flatMap((leads) => leads ?? []).map((lead) => gradeLead(candidate, lead)));
      if (grade !== 'none') return grade;
      return sweeps.every((leads) => leads !== null) ? 'new' : 'unknown';
    } catch {
      return 'unknown';
    }
  }

  return { identify, identity, read, call, lookup, missingTools };
}
