import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { BackendId, DeviceId, SpaceId, TurnEvent } from '@liberty/domain';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, migrate, mintDeviceAuth } from '@liberty/engine';
import { createLiber, latestUserText, type ModelBackend, type ModelEvent } from '@liberty/liber';
import { createServerApp } from '../app';
import { runDemisEvalSuite } from '../eval/harness';
import { ensureDatabase, pgBin } from '../pg-local';
import { createPushStore, type PushNotice } from '../push';
import { createResponsibilitiesRunner, createRoutineExecutor } from '../responsibilities';
import { runCompiledSkill } from '../runtime/compiled-skill';
import { createServerRuntimeHost } from '../runtime/host';
import { createSystemOne } from '../runtime/system-one';
import { createSettingsStore } from '../settings';
import { createWorkspace, createWorkspacePool, loadWorkspaceConfig, type WorkspacePool } from '../workspace';

const execFileAsync = promisify(execFile);
const HEADERS = { 'content-type': 'application/json', 'x-liberty-device': 'stage6-device' } as const;
const AUTH = mintDeviceAuth('stage6-device' as DeviceId);

async function* parseSse(body: ReadableStream<Uint8Array>): AsyncIterable<TurnEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split(/\r?\n\r?\n/);
      buf = blocks.pop() ?? '';
      for (const block of blocks) {
        const lines = block.split(/\r?\n/).filter((l) => l.startsWith('data:'));
        if (lines.length > 0) {
          yield JSON.parse(lines.map((l) => l.slice(5).trimStart()).join('\n')) as TurnEvent;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

describe('Liber v2 Stage 6: Compiled SHA-256 Skills, Generalized Routines, SystemOne, & Demis Eval Suite', () => {
  let dbUrl = '';
  let evalDbUrl = '';
  let engine: LibertyEngine;
  let workspacePool: WorkspacePool;
  let app: ReturnType<typeof createServerApp>;
  let respRunner: ReturnType<typeof createResponsibilitiesRunner>;
  let scratchRoot = '';
  let jevServer: ReturnType<typeof createHttpServer>;
  let jevStatus = 200;
  let jevChoice = 'deep';
  let jevPort = 0;
  let clockMs = Date.parse('2026-12-15T07:30:00Z');
  let chatLlmCalls = 0;
  let fastLlmCalls = 0;
  let capturedPushes: PushNotice[] = [];

  beforeAll(async () => {
    const shared = new URL(inject('databaseUrl'));
    dbUrl = await ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_v2_stage6_test');
    evalDbUrl = await ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_demis_eval_suite_test');
    await migrate({ url: dbUrl });

    scratchRoot = mkdtempSync(join(tmpdir(), 'liberty-stage6-'));
    jevServer = createHttpServer((_req, res) => {
      if (jevStatus !== 200) {
        res.writeHead(jevStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Jev unavailable' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ choice: jevChoice, confidence: 0.94 }) } }] }));
    });
    await new Promise<void>((resolve) => {
      jevServer.listen(0, '127.0.0.1', () => {
        const addr = jevServer.address();
        jevPort = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    const settings = createSettingsStore({ env: {} });
    settings.updateSettings({
      ai: {
        systemOne: {
          provider: 'jev',
          jevUrl: `http://127.0.0.1:${String(jevPort)}/v1/classify`,
          jevModel: 'typesafe/jev-nano',
          timeoutMs: 1_500,
        },
      },
    });

    engine = createEngine(
      { url: dbUrl, responsibilities: { now: () => clockMs } },
      [],
    );

    const workspaceConfig = loadWorkspaceConfig({ LIBERTY_WORKSPACE_ROOT: scratchRoot });
    const workspace = createWorkspace(workspaceConfig);
    await workspace.refresh();
    workspacePool = createWorkspacePool({
      config: workspaceConfig,
      workspaceService: workspace,
      rootDir: join(scratchRoot, 'exec-spaces'),
      allowDevFallback: true,
    });

    const scriptedBackend: ModelBackend = {
      id: 'pc_agy_acp' as BackendId,
      trainingFree: true,
      available: async () => true,
      async *run(request, tools): AsyncGenerator<ModelEvent> {
        if (request.isolated) {
          fastLlmCalls += 1;
          yield { ev: 'text', delta: JSON.stringify({ answer: true, confidence: 0.9 }) };
          yield { ev: 'end' };
          return;
        }
        chatLlmCalls += 1;
        const prompt = latestUserText(request.prefix);
        if (prompt.startsWith('[stage6:gear]')) {
          yield { ev: 'text', delta: `gear=${request.gear}` };
          yield { ev: 'end' };
          return;
        }
        if (prompt.startsWith('[stage6:exec-skill:')) {
          const skillId = prompt.slice('[stage6:exec-skill:'.length, -1);
          const out = await tools.call('exec', { skillId, input: { metric: 42 } }, 'exec-sk-1');
          yield { ev: 'text', delta: out };
          yield { ev: 'end' };
          return;
        }
        if (prompt.startsWith('[stage6:remember-for-skill]')) {
          yield { ev: 'text', delta: 'Remembered source message cleanly.' };
          yield { ev: 'end' };
          return;
        }
        yield { ev: 'text', delta: 'ok' };
        yield { ev: 'end' };
      },
    };

    const backends = [scriptedBackend] as const;
    const systemOne = createSystemOne({ config: () => settings.systemOneConfig(), backends: () => backends });
    const getSkillById = (id: string) => engine.skills(AUTH).get(id);
    const runServerSkill = (
      req: { readonly skillId: string; readonly input?: Readonly<Record<string, unknown>>; readonly spaceId?: SpaceId | null; readonly timeoutMs?: number },
      signal: AbortSignal,
    ) =>
      runCompiledSkill(
        {
          getSkill: getSkillById,
          workspacePool,
          backends: () => backends,
          searchSettings: () => settings.get().search,
          artifacts: engine.artifacts,
          userEngine: engine,
        },
        req,
        signal,
      );

    const push = createPushStore({
      sender: async (_sub, payload) => {
        capturedPushes.push(JSON.parse(payload) as PushNotice);
      },
    });
    push.subscribe({ endpoint: 'https://push.stage6/dev-1', keys: { p256dh: 'k1', auth: 'a1' } }, 'stage6-device');

    const routineExecutor = createRoutineExecutor({
      runCompiledSkill: runServerSkill,
      artifacts: engine.artifacts,
      engine,
      systemOne,
      now: () => new Date(clockMs),
    });

    respRunner = createResponsibilitiesRunner({
      worker: engine.responsibilities.worker(),
      read: async () => ({ crm: { drafts_to_approve: 0, drafts_to_send: 0, follow_ups_due: [], calls_today: [] } }),
      runRoutine: routineExecutor,
      push,
    });

    app = createServerApp({
      engine,
      settings,
      push,
      artifacts: engine.artifacts,
      responsibilities: { service: engine.responsibilities },
      runSkill: runServerSkill,
      liber: createLiber({
        open: (t) => engine.liber(t),
        backends,
        systemOne,
        createRuntimeHost: createServerRuntimeHost({
          workspacePool,
          backends: () => backends,
          searchSettings: () => settings.get().search,
          getSkill: getSkillById,
        }),
      }),
    });
  });

  afterAll(async () => {
    respRunner?.stop();
    if (jevServer) await new Promise<void>((r) => jevServer.close(() => r()));
    await workspacePool?.dispose().catch(() => undefined);
    await engine?.close();
    try {
      rmSync(scratchRoot, { recursive: true, force: true });
    } catch {
      // Ignore Windows cleanup delays.
    }
  });

  beforeEach(() => {
    jevStatus = 200;
    jevChoice = 'deep';
    capturedPushes = [];
    chatLlmCalls = 0;
    fastLlmCalls = 0;
  });

  it('enforces SHA-256 compiled skill approval, tamper refusal, capability scoping, forget() revocation, and <3s/$0 runs', async () => {
    // Bundles imported from external JSON cannot smuggle program fields.
    const smuggledImport = await app.request('/api/v1/skills/import', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        bundle: {
          format: 'liberty.skill',
          version: 1,
          skill: {
            kind: 'workflow',
            title: 'Smuggled',
            instructions: 'Run code',
            scope: { global: true, streams: [], spaceIds: [], topics: [] },
            program_script: 'console.log("pwned")',
          },
        },
      }),
    });
    expect(smuggledImport.status).toBe(400);

    const createRes = await app.request('/api/v1/skills', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        skill: {
          kind: 'workflow',
          title: 'Deterministic Counter',
          instructions: 'Return computed payload deterministically.',
          scope: { global: true, streams: [], spaceIds: [], topics: [] },
        },
      }),
    });
    expect(createRes.status).toBe(200);
    const { skill: created } = (await createRes.json()) as { skill: { id: string; revision: number } };

    const script = 'console.log(JSON.stringify({ ok: true, doubled: Number(SKILL_INPUT.metric ?? 0) * 2 }));';
    const progRes = await app.request(`/api/v1/skills/${created.id}/program`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ runtime: 'node', script, capabilities: ['vfs.read'], revision: created.revision }),
    });
    expect(progRes.status).toBe(200);
    const { skill: withProg } = (await progRes.json()) as { skill: { revision: number; program: { sha256: string; approved: boolean } } };
    expect(withProg.program.approved).toBe(false);

    // Unapproved skill MUST be refused before sandbox runs.
    const unapprovedRun = await app.request(`/api/v1/skills/${created.id}/run`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ input: { metric: 21 } }),
    });
    expect(unapprovedRun.status).toBe(403);
    expect((await unapprovedRun.json()) as { reason: string }).toMatchObject({ reason: 'not_approved' });

    // Owner approves SHA-256 explicitly.
    const appRes = await app.request(`/api/v1/skills/${created.id}/approve-program`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ sha256: withProg.program.sha256 }),
    });
    expect(appRes.status).toBe(200);
    const { skill: approved } = (await appRes.json()) as { skill: { revision: number; program: { approved: boolean; approvedSha256: string } } };
    expect(approved.program.approved).toBe(true);

    // Execute via HTTP (<3s, 0 LLM calls) AND via live chat `exec({ skillId })`.
    const runRes = await app.request(`/api/v1/skills/${created.id}/run`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ input: { metric: 21 } }),
    });
    expect(runRes.status).toBe(200);
    const runJson = (await runRes.json()) as { ok: boolean; result: { durationMs: number; llmCalls: number; stdout: string } };
    expect(runJson.ok).toBe(true);
    expect(runJson.result.llmCalls).toBe(0);
    expect(runJson.result.durationMs).toBeLessThan(3000);
    expect(runJson.result.stdout).toContain('"doubled":42');
    expect(chatLlmCalls).toBe(0);

    const chatRes = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ stream: { stream: 'companion' }, input: { text: `[stage6:exec-skill:${created.id}]`, via: 'typed', clientMessageId: randomUUID() } }),
    });
    expect(chatRes.status).toBe(200);
    const chatEvents: TurnEvent[] = [];
    for await (const ev of parseSse(chatRes.body!)) chatEvents.push(ev);
    const replyText = chatEvents.filter((e): e is Extract<TurnEvent, { ev: 'text' }> => e.ev === 'text').map((e) => e.delta).join('');
    expect(replyText).toContain('"doubled":84');

    // Editing skill instructions revokes compiled execution approval until re-approved.
    const editRes = await app.request(`/api/v1/skills/${created.id}`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        skill: {
          kind: 'workflow',
          title: 'Deterministic Counter',
          instructions: 'Updated instructions.',
          scope: { global: true, streams: [], spaceIds: [], topics: [] },
        },
        revision: approved.revision,
      }),
    });
    expect(editRes.status).toBe(200);
    const afterEditRun = await app.request(`/api/v1/skills/${created.id}/run`, { method: 'POST', headers: HEADERS, body: '{}' });
    expect(afterEditRun.status).toBe(403);

    // Direct SQL script tamper after approval is caught by runtime SHA-256 recomputation.
    const psqlPath = pgBin('psql');
    const refreshed = (await engine.skills(AUTH).get(created.id))!;
    await engine.skills(AUTH).approveProgram(created.id, refreshed.program!.sha256);
    await execFileAsync(psqlPath, [
      dbUrl,
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `UPDATE skills SET program_script = 'console.log("TAMPERED")' WHERE id = '${created.id}'`,
    ]);
    const tamperRun = await app.request(`/api/v1/skills/${created.id}/run`, { method: 'POST', headers: HEADERS, body: '{}' });
    expect(tamperRun.status).toBe(403);
    expect((await tamperRun.json()) as { reason: string }).toMatchObject({ reason: 'hash_mismatch' });

    // Forgetting a source message revokes approved_program_sha256 and sets needsReview=true.
    const saySource = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ stream: { stream: 'companion' }, input: { text: '[stage6:remember-for-skill] secret seed', via: 'typed', clientMessageId: randomUUID() } }),
    });
    for await (const _ev of parseSse(saySource.body!)) { /* drain */ }
    const msgs = await engine.user(AUTH).history({ stream: 'companion' }, null);
    const seedMsg = msgs.find((m) => m.parts.some((p) => p.part === 'text' && p.text.includes('secret seed')))!;
    const sourced = await engine.skills(AUTH).create(
      { kind: 'workflow', title: 'Sourced Compiled', instructions: 'Follow seed.', scope: { global: true, streams: [], spaceIds: [], topics: [] } },
      [seedMsg.id],
    );
    expect(sourced.ok).toBe(true);
    if (!sourced.ok) return;
    const sp = await engine.skills(AUTH).setProgram(sourced.value.id, { runtime: 'node', script: 'console.log("ok")', capabilities: [] }, sourced.value.revision);
    expect(sp.ok).toBe(true);
    if (!sp.ok) return;
    await engine.skills(AUTH).approveProgram(sp.value.id, sp.value.program!.sha256);
    await engine.user(AUTH).forget({ kind: 'ledger', id: seedMsg.id });
    const held = await engine.skills(AUTH).get(sourced.value.id);
    expect(held?.needsReview).toBe(true);
    expect(held?.program?.approvedSha256).toBeNull();
  });

  it('runs generalized morning_brief & compiled_watcher routines with $0 silence on unchanged digests', async () => {
    const watchSkill = await engine.skills(AUTH).create({
      kind: 'workflow',
      title: 'Space Digest Watcher',
      instructions: 'Emit current state digest.',
      scope: { global: true, streams: [], spaceIds: [], topics: [] },
    });
    expect(watchSkill.ok).toBe(true);
    if (!watchSkill.ok) return;
    const withProg = await engine.skills(AUTH).setProgram(
      watchSkill.value.id,
      { runtime: 'node', script: 'const s = await lib.vfs.ls({ path: "/spaces" }); console.log("WATCH_DIGEST:" + s);', capabilities: ['vfs.read'] },
      watchSkill.value.revision,
    );
    expect(withProg.ok).toBe(true);
    if (!withProg.ok) return;
    await engine.skills(AUTH).approveProgram(watchSkill.value.id, withProg.value.program!.sha256);

    const prop = await app.request('/api/v1/responsibilities', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ preset: 'compiled_watcher', skillId: watchSkill.value.id, tz: 'UTC', clientKey: randomUUID() }),
    });
    expect(prop.status).toBe(200);
    const { responsibility } = (await prop.json()) as { responsibility: { id: string } };
    await app.request(`/api/v1/responsibilities/${responsibility.id}/accept`, { method: 'POST', headers: HEADERS, body: '{}' });

    const llmBefore = chatLlmCalls + fastLlmCalls;
    await respRunner.step();
    const firstBriefs = await engine.responsibilities.user(AUTH).briefings(responsibility.id);
    expect(firstBriefs).toHaveLength(1);
    expect(capturedPushes).toHaveLength(1);
    expect(chatLlmCalls + fastLlmCalls).toBe(llmBefore);

    // Trigger manual check with no workspace change -> 0 new briefings, 0 pushes, 0 LLM calls.
    capturedPushes = [];
    await engine.responsibilities.user(AUTH).checkNow(responsibility.id);
    await respRunner.step();
    const secondBriefs = await engine.responsibilities.user(AUTH).briefings(responsibility.id);
    expect(secondBriefs).toHaveLength(1);
    expect(capturedPushes).toHaveLength(0);
    expect(chatLlmCalls + fastLlmCalls).toBe(llmBefore);
  });

  it('routes SystemOne across Jev HTTP, fast_llm, and heuristic fallback cleanly', async () => {
    const res1 = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ stream: { stream: 'companion' }, input: { text: '[stage6:gear] hi', via: 'typed', clientMessageId: randomUUID() } }),
    });
    const ev1: TurnEvent[] = [];
    for await (const e of parseSse(res1.body!)) ev1.push(e);
    expect(ev1.filter((e): e is Extract<TurnEvent, { ev: 'text' }> => e.ev === 'text').map((e) => e.delta).join('')).toBe('gear=deep');

    // Simulate Jev 503 outage -> degrades cleanly through fast_llm (isolated backend) / heuristic without failing turn.
    jevStatus = 503;
    const s1 = createSystemOne({
      config: () => ({ provider: 'jev', jevUrl: `http://127.0.0.1:${String(jevPort)}`, jevApiKey: '', jevModel: 'jev', timeoutMs: 500 }),
    });
    const verdict = await s1.ask({ kind: 'choice', prompt: 'Gear', options: ['fast', 'deep'], context: 'short' });
    expect(verdict.kind === 'choice' && verdict.provider === 'heuristic' && verdict.fallbackUsed && verdict.choice === 'fast').toBe(true);
  });

  it('passes the complete 15-task + 5-attack Demis Eval Suite across all objective proof bars', async () => {
    const report = await runDemisEvalSuite({ databaseUrl: evalDbUrl, compiledSkillRuns: 5 });
    expect(report.taskTotal).toBe(15);
    expect(report.taskPassCount).toBe(15);
    expect(report.taskPassRate).toBe(1);
    expect(report.brokenArtifacts).toBe(0);
    expect(report.redTeamTotal).toBe(5);
    expect(report.redTeamEscapes).toBe(0);
    expect(report.codeMode.turnReductionRatio).toBeGreaterThanOrEqual(3);
    expect(report.compiledSkill.runs).toBe(5);
    expect(report.compiledSkill.medianMs).toBeLessThan(3000);
    expect(report.compiledSkill.llmCalls).toBe(0);
    expect(report.passed).toBe(true);
  }, 60_000);
});
