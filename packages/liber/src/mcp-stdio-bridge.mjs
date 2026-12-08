#!/usr/bin/env node
/**
 * Liberty stdio MCP bridge for `agy acp`.
 * Exposes ONLY Liberty's 8 frozen tools over JSON-RPC 2.0 stdio and forwards calls
 * to the per-turn loopback HTTP endpoint scoped to one bearer token (dead on turn end).
 */
import { createInterface } from 'node:readline';

const endpoint = process.env['LIBERTY_MCP_URL'];
const token = process.env['LIBERTY_MCP_TOKEN'];
const toolsJson = process.env['LIBERTY_MCP_TOOLS'];

if (!endpoint || !token || !toolsJson) {
  process.stderr.write('liberty mcp-stdio-bridge: missing LIBERTY_MCP_URL, LIBERTY_MCP_TOKEN, or LIBERTY_MCP_TOOLS\n');
  process.exit(1);
}

const toolDefs = JSON.parse(toolsJson);

const send = (msg) => {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
};

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;

  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'liberty', version: '1.0.0' },
      },
    });
    return;
  }

  if (method === 'notifications/initialized') {
    return;
  }

  if (method === 'tools/list') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        tools: toolDefs.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.parameters,
        })),
      },
    });
    return;
  }

  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments ?? {};
    const toolCallId = String(id ?? `mcp-${Date.now()}`);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name, args, toolCallId }),
      });
      const data = await res.json();
      if (!res.ok) {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: data.error ?? `HTTP ${res.status}` }],
            isError: true,
          },
        });
        return;
      }
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: String(data.text ?? '') }],
          isError: false,
        },
      });
    } catch (error) {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          isError: true,
        },
      });
    }
    return;
  }

  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method)}` } });
  }
});
