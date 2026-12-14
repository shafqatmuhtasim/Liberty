import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TurnEvent } from '@liberty/domain';
import { MEMORY_MAX_CHARS } from '@liberty/domain';
import type { ModelText } from '@liberty/engine/ports';
import type { ModelBackend, RuntimeHost, ToolHost } from '../index';
import { buildSystemPrompt, createLiber, executeToolBatch, isParallelSafeCall, LIBER_TOOLS } from '../index';
import { fakePort, put, ticket, world } from './fake-port';

const HERE = dirname(fileURLToPath(import.meta.url));
const GUARD_PATH = join(HERE, '..', 'pre-tool-guard.mjs');

function runGuard(payload: unknown): Promise<{ decision: string; reason?: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [GUARD_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += String(d)));
    child.on('error', reject);
    child.on('close', () => {
      try {
        resolve(JSON.parse(out.trim()) as { decision: string; reason?: string });
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

describe('pre-tool-guard single source of truth', () => {
  it('allows every tool in LIBER_TOOLS (direct and mcp__liberty__*) and blocks non-Liberty tools', async () => {
    const allowed = await Promise.all(
      LIBER_TOOLS.flatMap((name) => [
        runGuard({ toolCall: { name } }),
        runGuard({ toolCall: { name: `mcp__liberty__${name}` } }),
        runGuard({ toolCall: { name: 'call_mcp_tool', args: { ServerName: 'liberty', ToolName: name } } }),
      ]),
    );
    for (const verdict of allowed) expect(verdict.decision).toBe('allow');
    const denied = await Promise.all([
      runGuard({ toolCall: { name: 'run_shell' } }),
      runGuard({ toolCall: { name: 'write_file', args: { Path: '/etc/passwd' } } }),
      runGuard({ toolCall: { name: 'call_mcp_tool', args: { ServerName: 'other', ToolName: 'exec' } } }),
    ]);
    for (const verdict of denied) expect(verdict.decision).toBe('deny');
  }, 15_000);
});

describe('v2 web, artifact, and exec tools', () => {
  it('returns verification errors on artifact write so model repairs and emits ev:artifact + ArtifactReplyPart', async () => {
    let attempts = 0;
    const host: RuntimeHost = {
      web: async ({ op }) => ({
        ok: true,
        text: (`${op} results` as ModelText),
        sources: [],
      }),
      artifact: async (input) => {
        if (input.op !== 'write') return { ok: true, summary: 'ok' };
        attempts += 1;
        if (attempts === 1) {
          return {
            ok: false,
            error: 'verification failed',
            issues: [{ code: 'sheet_formula_error', location: 'B1', message: 'Cell B1 evaluated to #DIV/0!' }],
          };
        }
        return {
          ok: true,
          action: 'created',
          summary: 'Saved spreadsheet rev 1',
          artifact: {
            id: 'art-1',
            kind: 'sheet',
            title: input.title,
            spaceId: null,
            stream: { stream: 'companion' },
            headRev: 1,
            lifecycle: 'live',
            needsReview: false,
            origin: 'liber',
            jobId: null,
            label: 'assistant',
            createdAt: '2026-12-14T00:00:00Z',
            updatedAt: '2026-12-14T00:00:00Z',
            link: '?room=liber&panel=library&artifact=art-1',
          },
        };
      },
      exec: async () => ({
        exitCode: 0,
        stdout: '42\n',
        stderr: '',
        artifactsTouched: [],
        proposalsEmitted: [],
        savedFiles: [],
        tainted: false,
      }),
    };

    const w = world();
    let seenError = '';
    const backend: ModelBackend = {
      id: 'pc_agy_acp',
      trainingFree: true,
      available: async () => true,
      async *run(_req, tools: ToolHost) {
        const searchRes = await tools.call('web', { op: 'search', query: 'dental pricing uk' }, 't1');
        expect(searchRes).toContain('search results');
        seenError = await tools.call('artifact', { op: 'write', kind: 'sheet', title: 'Model', body: '{"v":1,"rows":[["1","=A1/0"]]}' }, 't2');
        await tools.call('artifact', { op: 'write', kind: 'sheet', title: 'Model', body: '{"v":1,"rows":[["1","=A1*2"]]}' }, 't3');
        const execOut = await tools.call('exec', { runtime: 'python', code: 'print(42)' }, 't4');
        expect(execOut).toContain('exitCode: 0');
        expect(execOut).toContain('42');
        yield { ev: 'text', delta: 'Ready in Split View.' };
        yield { ev: 'end' };
      },
    };

    const liber = createLiber({ open: () => fakePort(w, ['user: build model']), backends: [backend] });
    const events: TurnEvent[] = [];
    for await (const ev of liber.respond(ticket(), new AbortController().signal, { runtimeHost: host })) {
      events.push(ev);
    }

    expect(seenError).toContain('sheet_formula_error @ B1');
    expect(events.some((e) => e.ev === 'artifact' && e.artifactId === 'art-1' && e.action === 'created')).toBe(true);
    expect(events.some((e) => e.ev === 'part' && e.part.part === 'artifact' && e.part.artifactId === 'art-1')).toBe(true);
  });
});

describe('Stage 2 memory kind and /memories + /archive VFS', () => {
  it('normalizes first-class memory defaults, enforces MEMORY_MAX_CHARS & canWriteMemory, and allows /memories + /archive VFS paths', async () => {
    const w = world();
    const calls: string[] = [];
    const results: string[] = [];

    const backend: ModelBackend = {
      id: 'pc_agy_acp',
      trainingFree: true,
      available: async () => true,
      async *run(_req, tools: ToolHost) {
        calls.push(await tools.call('ls', { path: '/memories' }, 'v1'));
        calls.push(await tools.call('cat', { path: `/memories/${crypto.randomUUID()}` }, 'v2'));
        calls.push(await tools.call('rg', { pattern: 'retainer', path: '/archive' }, 'v3'));

        results.push(
          await tools.call(
            'record',
            { stance: 'clear', ops: [{ op: 'create', kind: 'memory', fields: { topic: 'Memory · Brand', category: 'core' }, body: 'Liberty first.' }] },
            'm1',
          ),
        );
        results.push(
          await tools.call(
            'record',
            {
              stance: 'clear',
              ops: [{ op: 'create', kind: 'memory', fields: { topic: 'Too Long', category: 'project' }, body: 'x'.repeat(MEMORY_MAX_CHARS + 1) }],
            },
            'm2',
          ),
        );
        yield { ev: 'text', delta: 'Done.' };
        yield { ev: 'end' };
      },
    };

    const liber = createLiber({ open: () => fakePort(w, ['user: save memory']), backends: [backend], automaticMemory: () => true });
    for await (const _ev of liber.respond(ticket(), new AbortController().signal)) {
      // drain
    }

    expect(calls).toHaveLength(3);
    expect(results[0]).toContain('committed');
    expect(results[1]).toContain(`over the ${String(MEMORY_MAX_CHARS)} limit`);
    const createdMem = [...w.items.values()].find((item) => item.kind === 'memory');
    expect(createdMem).toBeDefined();
    expect(createdMem!.fields).toMatchObject({
      topic: 'Brand',
      category: 'core',
      pinned: true,
      confidence: 'stated',
      supersededBy: null,
    });

    // When automaticMemory is false, create/patch/archive on kind = 'memory' must be refused.
    const existingId = put(w, 'memory', { topic: 'Schedule', category: 'preference', pinned: false, confidence: 'stated', validFrom: '2026-12-14', supersededBy: null });
    const blocked: string[] = [];
    const guardedBackend: ModelBackend = {
      id: 'pc_agy_acp',
      trainingFree: true,
      available: async () => true,
      async *run(_req, tools: ToolHost) {
        blocked.push(
          await tools.call('record', { stance: 'clear', ops: [{ op: 'create', kind: 'memory', fields: { topic: 'New' }, body: 'No' }] }, 'b1'),
        );
        blocked.push(
          await tools.call('record', { stance: 'clear', ops: [{ op: 'patch', id: existingId, set: { pinned: true }, body: 'Still no' }] }, 'b2'),
        );
        blocked.push(await tools.call('record', { stance: 'clear', ops: [{ op: 'archive', id: existingId }] }, 'b3'));
        yield { ev: 'text', delta: 'Blocked.' };
        yield { ev: 'end' };
      },
    };
    const liberManual = createLiber({ open: () => fakePort(w, ['user: test']), backends: [guardedBackend], automaticMemory: () => false });
    for await (const _ev of liberManual.respond(ticket(), new AbortController().signal)) {
      // drain
    }
    expect(blocked.filter((r) => r.includes('Auto-save is off'))).toHaveLength(3);

    const sys = buildSystemPrompt();
    expect(sys).toContain('Executive Core');
    expect(sys).toContain('Life Map');
    expect(sys).toContain('/memories/<id>');
    expect(sys).toContain('/archive');
    expect(sys).toContain('connector');
  });
});

describe('Stage 3 read-only connector tool', () => {
  it('marks connector parallel-safe, routes through RuntimeHost, and rejects invalid providers cleanly', async () => {
    expect(isParallelSafeCall('connector', { provider: 'gmail', op: 'search', params: { query: 'test' } })).toBe(true);

    let active = 0;
    let peak = 0;
    const batch = await executeToolBatch(
      [
        { id: 'c1', name: 'connector', args: { provider: 'gmail', op: 'search' }, meta: undefined },
        { id: 'c2', name: 'connector', args: { provider: 'gcal', op: 'free_slots' }, meta: undefined },
        { id: 'c3', name: 'connector', args: { provider: 'zitemaker', op: 'get_today' }, meta: undefined },
      ],
      async (call) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
        return `ok:${call.id}`;
      },
    );
    expect(peak).toBe(3);
    expect(batch.map((b) => b.output)).toEqual(['ok:c1', 'ok:c2', 'ok:c3']);

    const w = world();
    const seen: Array<{ provider: string; op: string; params?: Record<string, unknown> }> = [];
    const results: string[] = [];
    const host: RuntimeHost = {
      web: async () => ({ ok: true, text: '' as ModelText, sources: [] }),
      artifact: async () => ({ ok: false, error: 'unused' }),
      exec: async () => ({ exitCode: 0, stdout: '', stderr: '', artifactsTouched: [], proposalsEmitted: [], savedFiles: [], tainted: false }),
      connector: async (input) => {
        seen.push({ provider: input.provider, op: input.op, params: input.params });
        return { ok: true, text: `[${input.provider}.${input.op}] live ok` as ModelText };
      },
    };
    const backend: ModelBackend = {
      id: 'pc_agy_acp',
      trainingFree: true,
      available: async () => true,
      async *run(_req, tools: ToolHost) {
        results.push(await tools.call('connector', { provider: 'status' }, 'st1'));
        results.push(await tools.call('connector', { provider: 'gmail', op: 'search', params: { query: 'retainer' } }, 'gm1'));
        results.push(await tools.call('connector', { provider: 'bogus', op: 'read' }, 'bad1'));
        yield { ev: 'text', delta: 'Checked.' };
        yield { ev: 'end' };
      },
    };
    const liber = createLiber({ open: () => fakePort(w, ['user: check my mail and status']), backends: [backend] });
    for await (const _ev of liber.respond(ticket(), new AbortController().signal, { runtimeHost: host })) {
      // drain
    }
    expect(seen).toEqual([
      { provider: 'status', op: 'list', params: undefined },
      { provider: 'gmail', op: 'search', params: { query: 'retainer' } },
    ]);
    expect(results[0]).toContain('[status.list] live ok');
    expect(results[1]).toContain('[gmail.search] live ok');
    expect(results[2]).toContain('provider must be one of');
  });
});
