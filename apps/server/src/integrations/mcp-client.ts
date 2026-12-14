import { isRecord, parseJson, scrub, sendHttp, statusFailure, type HttpLimits, type HttpResponse } from './http';
import { IntegrationError, type FetchLike } from './types';

/**
 * A minimal MCP client over Streamable HTTP: JSON-RPC 2.0 by POST, answered as JSON or as a server-sent-event stream.
 * It speaks only `initialize`, `tools/list` and `tools/call`. It never opens the optional GET stream, never answers a
 * server-initiated request, and keeps no state beyond the session id the server hands out.
 */

const PROTOCOL_VERSION = '2025-06-18';
const MAX_TOOL_PAGES = 10;

export interface McpToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly destructiveHint?: boolean;
}

export interface McpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations?: McpToolAnnotations;
}

export interface McpServerInfo {
  readonly name: string;
  readonly version: string;
  readonly protocolVersion: string;
}

export interface McpToolResult {
  /** The server flagged the call as a tool error. */
  readonly isError: boolean;
  /** `structuredContent` when the server sent it, otherwise the first text block parsed as JSON, otherwise undefined. */
  readonly value: unknown;
  readonly text: string;
}

export interface McpClient {
  readonly origin: string;
  info(signal: AbortSignal): Promise<McpServerInfo>;
  listTools(signal: AbortSignal): Promise<readonly McpTool[]>;
  callTool(name: string, args: Readonly<Record<string, unknown>>, signal: AbortSignal): Promise<McpToolResult>;
}

export interface McpClientOptions {
  readonly url: URL;
  readonly token: string;
  readonly fetch: FetchLike;
  readonly limits: HttpLimits;
}

interface RpcMessage {
  readonly id?: unknown;
  readonly result?: unknown;
  readonly error?: unknown;
}

interface Session {
  readonly id: string | null;
  readonly info: McpServerInfo;
}

/** The `data:` payloads of each event in an SSE body, in order. */
export function sseMessages(body: string): string[] {
  return body
    .split(/\r?\n\r?\n/)
    .map((event) =>
      event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n'),
    )
    .filter((data) => data !== '');
}

function messagesOf(response: HttpResponse): RpcMessage[] {
  const type = response.headers.get('content-type') ?? '';
  const raw = type.includes('text/event-stream') ? sseMessages(response.text).map((data) => parseJson(data, 'The MCP server')) : [parseJson(response.text, 'The MCP server')];
  return raw.flatMap((each) => (Array.isArray(each) ? each : [each])).filter(isRecord);
}

function rpcError(error: unknown, secrets: readonly string[]): IntegrationError {
  const message = isRecord(error) && typeof error['message'] === 'string' ? error['message'] : 'The MCP server returned an error.';
  return new IntegrationError('provider_error', scrub(message.slice(0, 200), secrets));
}

function parseTool(raw: unknown): McpTool | null {
  if (!isRecord(raw) || typeof raw['name'] !== 'string' || raw['name'] === '') return null;
  const rawAnn = isRecord(raw['annotations']) ? raw['annotations'] : null;
  const annotations: McpToolAnnotations | undefined = rawAnn
    ? {
        ...(typeof rawAnn['readOnlyHint'] === 'boolean' ? { readOnlyHint: rawAnn['readOnlyHint'] } : {}),
        ...(typeof rawAnn['destructiveHint'] === 'boolean' ? { destructiveHint: rawAnn['destructiveHint'] } : {}),
      }
    : undefined;
  return {
    name: raw['name'],
    description: typeof raw['description'] === 'string' ? raw['description'] : '',
    inputSchema: isRecord(raw['inputSchema']) ? raw['inputSchema'] : {},
    ...(annotations && Object.keys(annotations).length > 0 ? { annotations } : {}),
  };
}

function parseResult(result: unknown): McpToolResult {
  if (!isRecord(result) || !Array.isArray(result['content'])) throw new IntegrationError('invalid_response', 'The MCP tool result has no content.');
  const blocks = result['content'].filter(isRecord);
  const text = blocks.flatMap((block) => (block['type'] === 'text' && typeof block['text'] === 'string' ? [block['text']] : [])).join('\n');
  const isError = result['isError'] === true;
  if (result['structuredContent'] !== undefined) return { isError, value: result['structuredContent'], text };
  try {
    return { isError, value: JSON.parse(text) as unknown, text };
  } catch {
    return { isError, value: undefined, text };
  }
}

export function createMcpClient(options: McpClientOptions): McpClient {
  const { url, token, limits } = options;
  const secrets = [token];
  let nextId = 1;
  let session: Promise<Session> | null = null;

  const headers = (sessionId: string | null, protocol: string): Record<string, string> => ({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(token === '' ? {} : { authorization: `Bearer ${token}` }),
    'mcp-protocol-version': protocol,
    ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
  });

  const post = (body: unknown, sessionId: string | null, protocol: string, signal: AbortSignal) =>
    sendHttp(options.fetch, { url: url.href, method: 'POST', headers: headers(sessionId, protocol), body: JSON.stringify(body) }, signal, limits);

  const checked = (response: HttpResponse): HttpResponse => {
    if (response.status >= 200 && response.status < 300) return response;
    throw statusFailure(response.status, url.host, secrets, response.text);
  };

  async function open(signal: AbortSignal): Promise<Session> {
    const id = nextId++;
    const init = { jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'liberty', version: '1' } } };
    const response = checked(await post(init, null, PROTOCOL_VERSION, signal));
    const message = messagesOf(response).find((each) => each.id === id);
    if (message?.error !== undefined) throw rpcError(message.error, secrets);
    const result = message?.result;
    if (!isRecord(result) || typeof result['protocolVersion'] !== 'string') throw new IntegrationError('invalid_response', 'The MCP server did not complete initialization.');
    const server = isRecord(result['serverInfo']) ? result['serverInfo'] : {};
    const info: McpServerInfo = {
      name: typeof server['name'] === 'string' ? server['name'] : 'unknown',
      version: typeof server['version'] === 'string' ? server['version'] : '',
      protocolVersion: result['protocolVersion'],
    };
    const sessionId = response.headers.get('mcp-session-id');
    checked(await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, sessionId, info.protocolVersion, signal));
    return { id: sessionId, info };
  }

  function ensure(signal: AbortSignal): Promise<Session> {
    session ??= open(signal).catch((error: unknown) => {
      session = null;
      throw error;
    });
    return session;
  }

  async function rpc(method: string, params: unknown, signal: AbortSignal, retried = false): Promise<unknown> {
    const current = await ensure(signal);
    const id = nextId++;
    const response = await post({ jsonrpc: '2.0', id, method, params }, current.id, current.info.protocolVersion, signal);
    if (response.status === 404 && current.id && !retried) {
      session = null;
      return rpc(method, params, signal, true);
    }
    const message = messagesOf(checked(response)).find((each) => each.id === id);
    if (!message) throw new IntegrationError('invalid_response', 'The MCP server did not answer the request.');
    if (message.error !== undefined) throw rpcError(message.error, secrets);
    return message.result;
  }

  return {
    origin: url.origin,
    async info(signal) {
      return (await ensure(signal)).info;
    },
    async listTools(signal) {
      const tools: McpTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_TOOL_PAGES; page += 1) {
        const result = await rpc('tools/list', cursor ? { cursor } : {}, signal);
        if (!isRecord(result) || !Array.isArray(result['tools'])) throw new IntegrationError('invalid_response', 'The MCP server returned no tool list.');
        tools.push(...result['tools'].flatMap((raw) => parseTool(raw) ?? []));
        cursor = typeof result['nextCursor'] === 'string' && result['nextCursor'] !== '' ? result['nextCursor'] : undefined;
        if (!cursor) return tools;
      }
      throw new IntegrationError('invalid_response', 'The MCP server listed more tools than this connector reads.');
    },
    async callTool(name, args, signal) {
      return parseResult(await rpc('tools/call', { name, arguments: args }, signal));
    },
  };
}
