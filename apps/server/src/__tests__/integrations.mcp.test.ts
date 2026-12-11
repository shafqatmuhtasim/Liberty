import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, checkEndpoint } from '../integrations/http';
import { createMcpClient, sseMessages } from '../integrations/mcp-client';
import { IntegrationError } from '../integrations/types';
import { AGENT_KEY, json, listen, startDashboard, type Dashboard, type Fixture } from './integrations-fixtures';

const open: Fixture[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((fixture) => fixture.close()));
});
const track = async <T extends Fixture>(fixture: Promise<T>): Promise<T> => {
  const started = await fixture;
  open.push(started);
  return started;
};

const signal = () => new AbortController().signal;
const clientFor = (dashboard: Fixture, token = AGENT_KEY, limits = DEFAULT_LIMITS) => createMcpClient({ url: new URL(dashboard.url), token, fetch, limits });
const failure = async (work: Promise<unknown>): Promise<IntegrationError> => {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(IntegrationError);
  return error as IntegrationError;
};

describe('Streamable HTTP MCP client', () => {
  it('initialises, lists tools and calls one, over JSON', async () => {
    const dashboard: Dashboard = await track(startDashboard());
    const client = clientFor(dashboard);
    expect((await client.info(signal())).name).toBe('zitemaker');
    const names = (await client.listTools(signal())).map((tool) => tool.name);
    expect(names).toContain('get_today');
    const result = await client.callTool('get_today', {}, signal());
    expect(result.isError).toBe(false);
    expect(result.value).toMatchObject({ status: 'ok' });
    // one initialize, one initialized notification, one list, one call
    expect(dashboard.requests.map((r) => (JSON.parse(r.body) as { method: string }).method)).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
  });

  it('reads the answer out of a server-sent-event stream and ignores other events', async () => {
    const dashboard = await track(startDashboard({ sse: true }));
    const result = await clientFor(dashboard).callTool('get_today', {}, signal());
    expect(result.value).toMatchObject({ status: 'ok' });
  });

  it('sends the bearer key and the negotiated protocol version, never in the URL', async () => {
    const dashboard = await track(startDashboard());
    await clientFor(dashboard).callTool('get_today', {}, signal());
    const last = dashboard.requests.at(-1);
    expect(last?.headers['authorization']).toBe(`Bearer ${AGENT_KEY}`);
    expect(last?.headers['mcp-protocol-version']).toBe('2025-06-18');
    expect(dashboard.requests.every((r) => !r.path.includes('zk_'))).toBe(true);
  });

  it('turns a rejected credential into unauthorized without echoing it', async () => {
    const dashboard = await track(startDashboard());
    const error = await failure(clientFor(dashboard, 'zk_wrong_secret_value').callTool('get_today', {}, signal()));
    expect(error.code).toBe('unauthorized');
    expect(error.message).not.toContain('zk_wrong');
  });

  it('keeps the session id a server issues and sends it back', async () => {
    const fixture = await track(
      listen((request, res) => {
        const rpc = JSON.parse(request.body) as { id?: number; method: string };
        if (rpc.id === undefined) return void res.writeHead(202).end();
        if (rpc.method === 'initialize') return json(res, 200, { jsonrpc: '2.0', id: rpc.id, result: { protocolVersion: '2025-03-26', serverInfo: { name: 's', version: '1' } } }, { 'mcp-session-id': 'abc' });
        if (request.headers['mcp-session-id'] !== 'abc') return json(res, 400, {});
        return json(res, 200, { jsonrpc: '2.0', id: rpc.id, result: { content: [{ type: 'text', text: '{"ok":true}' }] } });
      }),
    );
    const result = await clientFor(fixture, 'token-value').callTool('x', {}, signal());
    expect(result.value).toEqual({ ok: true });
    expect(fixture.requests.at(-1)?.headers['mcp-protocol-version']).toBe('2025-03-26');
  });

  it('refuses a response larger than the cap', async () => {
    const fixture = await track(listen((_request, res) => json(res, 200, { padding: 'x'.repeat(5_000) })));
    const error = await failure(clientFor(fixture, 'token-value', { ...DEFAULT_LIMITS, maxBytes: 1_000 }).info(signal()));
    expect(error.code).toBe('invalid_response');
  });

  it('refuses to follow a redirect, so the key is never forwarded', async () => {
    const target = await track(listen((_request, res) => json(res, 200, {})));
    const fixture = await track(listen((_request, res) => void res.writeHead(307, { location: `${target.url}/stolen` }).end()));
    const error = await failure(clientFor(fixture).info(signal()));
    expect(error.code).toBe('unavailable');
    expect(target.requests).toHaveLength(0);
  });

  it('times out a server that never answers', async () => {
    const fixture = await track(listen(() => undefined));
    const error = await failure(clientFor(fixture, 'token-value', { ...DEFAULT_LIMITS, timeoutMs: 150 }).info(signal()));
    expect(error.code).toBe('timeout');
  });

  it('reports a cancelled request as aborted', async () => {
    const dashboard = await track(startDashboard());
    const controller = new AbortController();
    controller.abort();
    const error = await failure(clientFor(dashboard).info(controller.signal));
    expect(error.code).toBe('aborted');
    expect(error.retryable).toBe(true);
    expect(dashboard.requests).toHaveLength(0);
  });

  it('rejects a body that is not JSON-RPC', async () => {
    const fixture = await track(listen((_request, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>proxy</html>')));
    const error = await failure(clientFor(fixture).info(signal()));
    expect(error.code).toBe('invalid_response');
  });

  it('parses event-stream bodies with comments, CRLF and multi-line data', () => {
    const body = ': ping\r\n\r\nevent: message\r\ndata: {"a":\r\ndata: 1}\r\n\r\n';
    expect(sseMessages(body)).toEqual(['{"a":\n1}']);
  });
});

describe('operator-supplied endpoints', () => {
  it('accepts https anywhere and http only on private networks', () => {
    expect(checkEndpoint('https://crm.example.com/mcp', 'URL').host).toBe('crm.example.com');
    expect(checkEndpoint('http://127.0.0.1:4000/mcp', 'URL').port).toBe('4000');
    expect(checkEndpoint('http://100.101.102.103/mcp', 'URL').hostname).toBe('100.101.102.103');
    expect(checkEndpoint('http://vps.tail1234.ts.net/mcp', 'URL').hostname).toBe('vps.tail1234.ts.net');
  });

  it('rejects public http, credentials in the URL, and junk', () => {
    for (const bad of ['http://crm.example.com/mcp', 'https://user:pass@crm.example.com/mcp', 'ftp://example.com', 'not a url']) {
      expect(() => checkEndpoint(bad, 'URL')).toThrow(IntegrationError);
    }
  });
});
