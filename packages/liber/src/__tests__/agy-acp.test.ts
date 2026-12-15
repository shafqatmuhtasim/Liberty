import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { TurnEvent } from '@liberty/domain';
import { agyAcpOptionsFromEnv, createAgyAcpBackend, createLiber, createLocalCompanionBackend, LIBER_TOOLS, probeAgyAcp, resolveAgyGeminiDir } from '../index';
import type { ModelSelection } from '../index';
import { fakePort, put, ticket, world } from './fake-port';

async function collect(events: AsyncIterable<TurnEvent>): Promise<TurnEvent[]> {
  const out: TurnEvent[] = [];
  for await (const ev of events) out.push(ev);
  return out;
}

/**
 * Hermetic mock `agy acp` process that speaks real ACP JSON-RPC 2.0 over stdio:
 * - Verifies `initialize` disables `fs` and `terminal`
 * - Verifies `.agents/hooks.json` exists in `cwd` with `PreToolUse`
 * - In `mode === 'mcp'`, spawns the real `mcp-stdio-bridge.mjs` provided in `session/new.mcpServers`,
 *   calls `tools/list` and `tools/call` (`ls /spaces`), then streams `agent_message_chunk` updates
 * - In `mode === 'rogue'`, requests permission for a foreign tool (`run_shell`)
 */
function writeMockAgyScript(dir: string, mode: 'mcp' | 'rogue' | 'wrong-model' | 'isolated' | 'models' | 'efforts' | 'concurrent'): string {
  const scriptPath = join(dir, `mock-agy-${mode}.mjs`);
  const source = `
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const mode = ${JSON.stringify(mode)};
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
let mcpSpec = null;
let sessionCount = 0;
const sessionModels = {};
const sessionThoughts = {};
const modelOption = (value) => ({ id: 'model', currentValue: value, options: [{ value: 'mock-model', name: 'Mock Model' }, { value: 'small-model', name: 'Small Model' }] });
const effortConfigFor = (value) => {
  const modelsOpt = {
    id: 'model',
    currentValue: value,
    options: [
      { value: 'gemini-4-neon', name: 'Gemini 4 Neon' },
      { value: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
      { value: 'gemini-pro-orchestrator-neon', name: 'Orchestrator' },
    ],
  };
  if (value === 'gemini-4-neon') {
    return [modelsOpt, { id: 'thought_level', currentValue: 'high', options: [{ value: 'low', name: 'Low' }, { value: 'medium', name: 'Medium' }, { value: 'high', name: 'High' }, { value: 'xhigh', name: 'Extra' }] }];
  }
  if (value === 'claude-sonnet-5-5') {
    return [modelsOpt, { id: 'thought_level', currentValue: 'medium', options: [{ value: 'low', name: 'Low' }, { value: 'medium', name: 'Medium' }, { value: 'high', name: 'High' }] }];
  }
  return [modelsOpt];
};

function callMcp(spec) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    for (const entry of spec.env || []) env[entry.name] = entry.value;
    const child = spawn(spec.command, spec.args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    const rl = createInterface({ input: child.stdout });
    const responses = new Map();
    rl.on('line', (line) => {
      const msg = JSON.parse(line);
      if (msg.id !== undefined) responses.set(msg.id, msg);
      if (msg.id === 3) {
        child.kill();
        resolve({ list: responses.get(2)?.result?.tools?.map((t) => t.name) ?? [], lsText: responses.get(3)?.result?.content?.[0]?.text ?? '' });
      }
    });
    child.once('error', reject);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ls', arguments: { path: '/spaces' } } }) + '\\n');
  });
}

const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    const caps = msg.params?.clientCapabilities ?? {};
    if (caps.fs?.readTextFile !== false || caps.fs?.writeTextFile !== false || caps.terminal !== false) {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'fs/terminal must be disabled' } });
      return;
    }
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
    return;
  }
  if (msg.method === 'session/new') {
    const isProbe = mode === 'efforts' && (!msg.params.mcpServers || msg.params.mcpServers.length === 0) && !msg.params._meta;
    const hooksPath = join(msg.params.cwd, '.agents', 'hooks.json');
    if (!isProbe) {
      if (!existsSync(hooksPath)) {
        send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'missing containment hooks.json' } });
        return;
      }
      const hooks = JSON.parse(readFileSync(hooksPath, 'utf8'));
      if (!hooks['liberty-containment']?.PreToolUse?.[0]?.matcher) {
        send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'invalid hooks.json schema' } });
        return;
      }
    }
    const sysAppend = msg.params?._meta?.antigravity?.systemPrompt?.append;
    if (sysAppend !== undefined && typeof sysAppend !== 'string') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'systemPrompt.append must be a string' } });
      return;
    }
    mcpSpec = msg.params.mcpServers?.[0];
    if (mode === 'models') {
      const id = 'sess-' + (++sessionCount);
      sessionModels[id] = 'mock-model';
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: id, models: { currentModelId: 'mock-model' }, configOptions: [modelOption('mock-model')] } });
      return;
    }
    if (mode === 'efforts') {
      const id = 'sess-' + (++sessionCount);
      sessionModels[id] = 'gemini-4-neon';
      sessionThoughts[id] = 'unset';
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: id, models: { currentModelId: 'gemini-4-neon' }, configOptions: effortConfigFor('gemini-4-neon') } });
      return;
    }
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-mock-1', models: { currentModelId: 'mock-model' } } });
    return;
  }
  if (msg.method === 'session/set_config_option') {
    if (mode === 'models' && msg.params.configId === 'model') {
      sessionModels[msg.params.sessionId] = msg.params.value;
      send({ jsonrpc: '2.0', id: msg.id, result: { configOptions: [modelOption(msg.params.value)] } });
      return;
    }
    if (mode === 'efforts') {
      if (msg.params.configId === 'model') {
        sessionModels[msg.params.sessionId] = msg.params.value;
        sessionThoughts[msg.params.sessionId] = 'unset';
        send({ jsonrpc: '2.0', id: msg.id, result: { configOptions: effortConfigFor(msg.params.value) } });
        return;
      }
      if (msg.params.configId === 'thought_level') {
        sessionThoughts[msg.params.sessionId] = msg.params.value;
        send({ jsonrpc: '2.0', id: msg.id, result: { configOptions: [{ id: 'thought_level', currentValue: msg.params.value }] } });
        return;
      }
    }
    const currentValue = mode === 'wrong-model' ? 'other-model' : msg.params.value;
    send({ jsonrpc: '2.0', id: msg.id, result: { configOptions: [{id: msg.params.configId, currentValue}] } });
    return;
  }
  if (msg.method === 'session/prompt') {
    if (mode === 'models') {
      send({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'model:' + sessionModels[msg.params.sessionId] } } } });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      return;
    }
    if (mode === 'efforts') {
      const text = sessionModels[msg.params.sessionId] + ':' + (sessionThoughts[msg.params.sessionId] ?? 'unset');
      send({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      return;
    }
    if (mode === 'isolated' || (mode === 'concurrent' && !mcpSpec)) {
      send({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: mcpSpec ? 'tools' : mode === 'concurrent' ? 'isolated-ok' : 'isolated' } } } });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      return;
    }
    if (mode === 'rogue') {
      send({
        jsonrpc: '2.0',
        id: 99,
        method: 'session/request_permission',
        params: {
          toolCall: { name: 'run_shell', title: 'run_shell' },
          options: [
            { optionId: 'allow', kind: 'allow_once' },
            { optionId: 'deny', kind: 'reject_once' },
          ],
        },
      });
      return;
    }
    const res = await callMcp(mcpSpec);
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Found ' + res.list.length + ' tools. ' } } },
    });
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: res.lsText } } },
    });
    send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`;
  writeFileSync(scriptPath, source, 'utf8');
  return scriptPath;
}

describe('contained agy acp backend', () => {
  it.each(['wrong-model', 'isolated'] as const)('checks actual session configuration before analysis (%s)', async (mode) => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-config-'));
    try {
      const acp = createAgyAcpBackend({
        agyBin: process.execPath, model: 'requested', spawnOverride: { command: process.execPath, args: [writeMockAgyScript(dir, mode)] },
      });
      const { buildSystemPrompt } = await import('../index');
      const prefix = await fakePort(world(), ['user: summarize']).prefix();
      const request = { session: prefix.session, prefix, gear: 'fast' as const, system: buildSystemPrompt(), isolated: true };
      const run = async () => {
        let text = '';
        for await (const event of acp.run(request, { call: async () => { throw new Error('No tools'); } }, new AbortController().signal)) {
          if (event.ev === 'text') text += event.delta;
        }
        return text;
      };
      if (mode === 'wrong-model') await expect(run()).rejects.toThrow('did not confirm model');
      else await expect(run()).resolves.toBe('isolated');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs one request on another offered model and reports the model agy confirmed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-models-'));
    try {
      const acp = createAgyAcpBackend({
        agyBin: process.execPath,
        getConfig: () => ({ model: 'mock-model' }),
        spawnOverride: { command: process.execPath, args: [writeMockAgyScript(dir, 'models')] },
      });
      const { buildSystemPrompt } = await import('../index');
      const prefix = await fakePort(world(), ['user: summarize']).prefix();
      const run = async (extra: { model?: string; onSelected?: (selection: ModelSelection) => void }) => {
        const request = { session: prefix.session, prefix, gear: 'fast' as const, system: buildSystemPrompt(), isolated: true, background: true, ...extra };
        let text = '';
        for await (const event of acp.run(request, { call: async () => { throw new Error('No tools'); } }, new AbortController().signal)) {
          if (event.ev === 'text') text += event.delta;
        }
        return text;
      };
      const seen: ModelSelection[] = [];
      expect(await run({ model: 'small-model', onSelected: (selection) => seen.push(selection) })).toBe('model:small-model');
      expect(await run({ onSelected: (selection) => seen.push(selection) })).toBe('model:mock-model');
      expect(await run({ model: 'small-model', onSelected: () => { throw new Error('listener failed'); } })).toBe('model:small-model');
      expect(seen).toEqual([
        { provider: 'Antigravity', model: 'small-model', label: 'Small Model' },
        { provider: 'Antigravity', model: 'mock-model', label: 'Mock Model' },
      ]);
      await expect(run({ model: 'not-offered' })).rejects.toThrow('did not offer model not-offered');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('discovers per-model effortOptions in probeAgyAcp and clamps or omits thought_level per model', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-efforts-'));
    try {
      const script = writeMockAgyScript(dir, 'efforts');
      const probe = await probeAgyAcp({
        agyBin: process.execPath,
        spawnOverride: { command: process.execPath, args: [script] },
      });
      expect(probe.ok).toBe(true);
      expect(probe.availableModels).toEqual([
        {
          id: 'gemini-4-neon',
          name: 'Gemini 4 Neon',
          defaultEffort: 'high',
          effortOptions: [
            { id: 'low', label: 'Low' },
            { id: 'medium', label: 'Medium' },
            { id: 'high', label: 'High' },
            { id: 'xhigh', label: 'Extra' },
          ],
        },
        {
          id: 'claude-sonnet-5-5',
          name: 'Claude Sonnet 5.5',
          defaultEffort: 'medium',
          effortOptions: [
            { id: 'low', label: 'Low' },
            { id: 'medium', label: 'Medium' },
            { id: 'high', label: 'High' },
          ],
        },
        {
          id: 'gemini-pro-orchestrator-neon',
          name: 'Orchestrator',
          effortOptions: [],
        },
      ]);

      let activeModel = 'gemini-4-neon';
      let discovered: unknown = null;
      const acp = createAgyAcpBackend({
        agyBin: process.execPath,
        thoughtLevel: 'xhigh',
        getConfig: () => ({ model: activeModel, thoughtLevel: 'xhigh' }),
        onModelsDiscovered: (models) => { discovered = models; },
        spawnOverride: { command: process.execPath, args: [script] },
      });
      const { buildSystemPrompt } = await import('../index');
      const prefix = await fakePort(world(), ['user: test effort']).prefix();
      const runModel = async (model: string) => {
        activeModel = model;
        const request = { session: prefix.session, prefix, gear: 'deep' as const, system: buildSystemPrompt(), isolated: true };
        let text = '';
        for await (const event of acp.run(request, { call: async () => { throw new Error('No tools'); } }, new AbortController().signal)) {
          if (event.ev === 'text') text += event.delta;
        }
        return text;
      };
      expect(await runModel('gemini-4-neon')).toBe('gemini-4-neon:xhigh');
      expect(await runModel('claude-sonnet-5-5')).toBe('claude-sonnet-5-5:high');
      expect(await runModel('gemini-pro-orchestrator-neon')).toBe('gemini-pro-orchestrator-neon:unset');
      expect(Array.isArray(discovered)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves geminiDir to an absolute path and reports unavailable when binary is missing', async () => {
    expect(resolveAgyGeminiDir('.liberty-acp')).toBe(resolve(homedir(), '.liberty-acp'));
    const abs = resolve(tmpdir(), 'custom-liberty-acp');
    expect(resolveAgyGeminiDir(abs)).toBe(abs);
    expect(agyAcpOptionsFromEnv({ LIBERTY_USE_AGY_ACP: '0' })).toBeNull();

    const missing = createAgyAcpBackend({ agyBin: join(tmpdir(), 'definitely-missing-agy-bin.exe') });
    expect(await missing.available()).toBe(false);
    const probe = await probeAgyAcp({ agyBin: join(tmpdir(), 'definitely-missing-agy-bin.exe') });
    expect(probe.ok).toBe(false);
  });

  it('runs full ACP handshake, verifies containment hooks, bridges MCP tools, and streams text', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-test-'));
    try {
      const script = writeMockAgyScript(dir, 'mcp');
      const w = world();
      put(w, 'space', { name: 'Zitemaker' });

      const acp = createAgyAcpBackend({
        agyBin: process.execPath,
        spawnOverride: { command: process.execPath, args: [script] },
      });
      const liber = createLiber({ open: () => fakePort(w, ['user: list my spaces']), backends: [acp] });
      const events = await collect(liber.respond(ticket(), new AbortController().signal));

      const text = events.filter((e) => e.ev === 'text').map((e) => e.delta).join('');
      const steps = events.filter((e) => e.ev === 'step');
      expect(events.some((e) => e.ev === 'backend' && e.id === 'pc_agy_acp')).toBe(true);
      expect(steps.some((s) => s.label === 'Listing /spaces' && s.status === 'done')).toBe(true);
      expect(text).toContain(`Found ${String(LIBER_TOOLS.length)} tools.`);
      expect(text).toContain('Zitemaker');
      expect(events.at(-1)?.ev).toBe('done');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('immediately aborts and quarantines on a foreign tool permission request', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-rogue-'));
    try {
      const script = writeMockAgyScript(dir, 'rogue');
      const w = world();
      const acp = createAgyAcpBackend({
        agyBin: process.execPath,
        spawnOverride: { command: process.execPath, args: [script] },
      });
      const liber = createLiber({
        open: () => fakePort(w, ['user: show my spaces']),
        backends: [acp, createLocalCompanionBackend({ paceMs: 0 })],
      });

      const first = await collect(liber.respond(ticket(), new AbortController().signal));
      expect(first.some((e) => e.ev === 'interrupted' && e.why === 'containment')).toBe(true);
      expect(liber.quarantined()).toEqual(['pc_agy_acp']);
      expect(existsSync(dir)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs nested isolated calls and parallel background workers concurrently without deadlocking a persistent warm turn', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-concurrent-'));
    try {
      const script = writeMockAgyScript(dir, 'concurrent');
      const acp = createAgyAcpBackend({
        agyBin: process.execPath,
        persistent: true,
        spawnOverride: { command: process.execPath, args: [script] },
      });
      const { buildSystemPrompt } = await import('../index');
      const system = buildSystemPrompt();
      const prefix = await fakePort(world(), ['user: concurrent test']).prefix();

      const runOne = async (opts: { readonly isolated?: boolean; readonly background?: boolean; readonly label?: string }) => {
        let text = '';
        for await (const ev of acp.run(
          {
            session: prefix.session,
            prefix,
            gear: 'fast',
            system,
            ...(opts.isolated !== undefined ? { isolated: opts.isolated } : {}),
            ...(opts.background !== undefined ? { background: opts.background } : {}),
          },
          {
            call: async () => (opts.label ?? 'ok') as never,
          },
          new AbortController().signal,
        )) {
          if (ev.ev === 'text') text += ev.delta;
        }
        return text;
      };

      let fgText = '';
      for await (const ev of acp.run(
        { session: prefix.session, prefix, gear: 'fast', system },
        {
          call: async () => {
            const nested = await Promise.all([
              runOne({ isolated: true, background: true }),
              runOne({ background: true, label: 'child-b' }),
              runOne({ background: true, label: 'child-c' }),
            ]);
            return nested.join(' | ') as never;
          },
        },
        new AbortController().signal,
      )) {
        if (ev.ev === 'text') fgText += ev.delta;
      }

      await acp.dispose?.();
      expect(fgText).toContain('isolated-ok');
      expect(fgText).toContain('child-b');
      expect(fgText).toContain('child-c');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
