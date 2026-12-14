import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TurnEvent } from '@liberty/domain';
import type { ModelText } from '@liberty/engine/ports';
import type { ModelBackend, RuntimeHost, ToolHost } from '../index';
import { createLiber, LIBER_TOOLS } from '../index';
import { fakePort, ticket, world } from './fake-port';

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
