import { createHash } from 'node:crypto';
import { defineOp, done, listOf, secretOf, sha, type EffectAdapter, type OpFactory } from './effect-kit';
import { checkEndpoint, DEFAULT_LIMITS, isRecord, scrub, type HttpLimits } from './http';
import { createMcpClient, type McpClient, type McpTool } from './mcp-client';
import { IntegrationError, type EffectResult, type FetchLike, type IntegrationSettings, type ReconcileResult } from './types';

/**
 * Any other MCP server the operator configures. Liberty calls only the tools the operator listed under "Allowed tools",
 * and only after an owner decision named that tool and its exact arguments. The tool's own result is the receipt, so
 * what counts as success is whatever the server says, checked for shape and size, never assumed.
 */

export const MCP_KEYS = { url: 'MCP_SERVER_URL', token: 'MCP_SERVER_TOKEN', tools: 'MCP_ALLOWED_TOOLS', readTools: 'MCP_READ_TOOLS' } as const;
const MAX_ARGUMENT_CHARS = 20_000;
const IDEMPOTENCY_FIELD = 'idempotency_key';

interface Call {
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
}

function prepareArgs(tool: string, payload: unknown, allowed: readonly string[]): Call {
  if (!allowed.includes(tool)) throw new IntegrationError('not_allowed', `"${tool}" is not on the allowed tools list in Settings > Connectors.`);
  if (!isRecord(payload)) throw new IntegrationError('invalid_input', 'The arguments must be an object.');
  if (JSON.stringify(payload).length > MAX_ARGUMENT_CHARS) throw new IntegrationError('invalid_input', 'The arguments are too large.');
  if (IDEMPOTENCY_FIELD in payload) throw new IntegrationError('invalid_input', 'Liberty supplies the idempotency key itself.');
  return { tool, args: payload };
}

const declaresIdempotency = (tool: McpTool): boolean => isRecord(tool.inputSchema['properties']) && IDEMPOTENCY_FIELD in tool.inputSchema['properties'];

function receiptFields(value: unknown): { readonly id: string | null; readonly url: string | undefined } {
  const record = isRecord(value) ? value : {};
  const inner = isRecord(record['value']) ? record['value'] : record;
  const id = typeof inner['id'] === 'string' || typeof inner['id'] === 'number' ? String(inner['id']) : null;
  const url = typeof inner['url'] === 'string' && /^https?:\/\//.test(inner['url']) ? inner['url'] : undefined;
  return { id, url };
}

export interface McpAdapterOptions {
  readonly settings: IntegrationSettings;
  readonly fetch: FetchLike;
  readonly limits?: HttpLimits | undefined;
}

export interface McpAdapter extends EffectAdapter {
  /** The tools the operator listed, with whether the server offers each right now. */
  inspect(signal: AbortSignal): Promise<readonly { readonly name: string; readonly offered: boolean }[]>;
}

export function createMcpAdapter(options: McpAdapterOptions): McpAdapter {
  const limits = options.limits ?? DEFAULT_LIMITS;
  let cached: { readonly fingerprint: string; readonly client: McpClient } | null = null;

  const client = (): McpClient => {
    const rawUrl = secretOf(options.settings, MCP_KEYS.url);
    if (rawUrl === '') throw new IntegrationError('not_configured', 'Add the MCP server URL in Settings > Connectors.');
    const token = secretOf(options.settings, MCP_KEYS.token);
    const fingerprint = `${rawUrl}|${token}`;
    if (cached?.fingerprint !== fingerprint) cached = { fingerprint, client: createMcpClient({ url: checkEndpoint(rawUrl, 'The MCP server URL'), token, fetch: options.fetch, limits }) };
    return cached.client;
  };
  const allowed = () => listOf(options.settings, MCP_KEYS.tools);
  const secrets = () => [secretOf(options.settings, MCP_KEYS.token)];

  const run = async (call: Call, operationKey: string, account: string, signal: AbortSignal): Promise<EffectResult> => {
    const mcp = client();
    const tool = (await mcp.listTools(signal)).find((each) => each.name === call.tool);
    if (!tool) return { status: 'denied', code: 'not_allowed', message: `The server does not offer "${call.tool}".` };
    const keyed = declaresIdempotency(tool);
    const args = keyed ? { ...call.args, [IDEMPOTENCY_FIELD]: operationKey } : call.args;
    try {
      const result = await mcp.callTool(call.tool, args, signal);
      if (result.isError) return { status: 'failed', code: 'provider_error', message: scrub(result.text.slice(0, 200), secrets()) || 'The tool reported an error.', retryable: false };
      const fields = receiptFields(result.value);
      const digest = createHash('sha256').update(result.text).digest('hex').slice(0, 16);
      return done({ provider: 'mcp', operation: call.tool, id: fields.id ?? `result:${digest}`, account, url: fields.url, detail: { result_digest: digest, idempotent: keyed } });
    } catch (error) {
      if (error instanceof IntegrationError && (error.retryable || ['unauthorized', 'forbidden', 'rate_limited'].includes(error.code))) throw error;
      const message = error instanceof IntegrationError ? scrub(error.message, secrets()) : 'The call ended unexpectedly.';
      return { status: 'unknown', code: error instanceof IntegrationError ? error.code : 'provider_error', message: `${message} It may have been applied.`, retrySafe: keyed };
    }
  };

  const callOp = (tool: string): OpFactory =>
    defineOp<Call>({
      prepare: (payload) => prepareArgs(tool, payload, allowed()),
      send: (call, ctx) => run(call, ctx.operationKey, ctx.account, ctx.signal),
      async reconcile(call, ctx): Promise<ReconcileResult> {
        const found = (await client().listTools(ctx.signal)).find((each) => each.name === call.tool);
        const keyed = found ? declaresIdempotency(found) : false;
        return { status: 'unknown', message: 'A generic MCP server has no way to read back what a tool did. Ask the owner to verify.', retrySafe: keyed };
      },
    });

  return {
    provider: 'mcp',
    // Operations are the tools the operator listed; each is validated again at prepare().
    operations: allowed,
    operation: (name) => (allowed().includes(name) ? callOp(name) : undefined),
    retrySafe: false,
    configured: () => secretOf(options.settings, MCP_KEYS.url) !== '',
    async account(signal) {
      const info = await client().info(signal);
      return `mcp:${client().origin}#${sha(info.name, 12)}`;
    },
    secrets,
    async inspect(signal) {
      const offered = new Set((await client().listTools(signal)).map((tool) => tool.name));
      return allowed().map((name) => ({ name, offered: offered.has(name) }));
    },
  };
}
