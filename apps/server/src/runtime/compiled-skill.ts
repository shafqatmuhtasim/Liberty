import { randomUUID } from 'node:crypto';
import type { Label, SearchSettings, SpaceId, StateVersion, SyncEntity, TurnId } from '@liberty/domain';
import type { ArtifactsPort, Engine, LiberArtifactPort, LiberPort, ModelText, Skill, TurnTicket } from '@liberty/engine';
import { mintDeviceAuth, verifyApprovedSkillProgram } from '@liberty/engine';
import type { ArtifactTouchedEvent, ModelBackend } from '@liberty/liber';
import type { BrowserManager } from '../browser';
import type { ChatProposer } from '../decisions/chat-proposal';
import type { ConnectorReaders } from '../integrations';
import { type PageFetcher } from '../research/net';
import type { WorkspacePool } from '../workspace';
import { applyArtifactHunks } from './artifact-ops';
import type { QuarantinedExtractRequest, QuarantinedExtractResult } from './camel-extract';
import { createTurnBroker } from './turn-broker';
import type { ResolveSearchProviders } from './web-ops';

export interface CompiledSkillRunRequest {
  readonly skillId: string;
  readonly input?: Readonly<Record<string, unknown>>;
  readonly spaceId?: SpaceId | null;
  readonly timeoutMs?: number;
  readonly port?: LiberPort;
  readonly ticket?: TurnTicket;
  readonly promptText?: string;
  readonly onArtifactTouched?: (ev: ArtifactTouchedEvent) => void;
  readonly onProposalEmitted?: (decisionId: string) => void;
}

export interface CompiledSkillRunResult {
  readonly ok: boolean;
  readonly refused: boolean;
  readonly reason?: string;
  readonly skillId: string;
  readonly sha256?: string;
  readonly durationMs: number;
  readonly llmCalls: 0;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly artifactsTouched: readonly ArtifactTouchedEvent[];
  readonly proposalsEmitted: readonly string[];
  readonly savedFiles: readonly string[];
  readonly tainted: boolean;
  readonly error?: string;
}

export interface CompiledSkillRunnerDeps {
  readonly getSkill: (id: string) => Promise<Skill | null>;
  readonly workspacePool: WorkspacePool;
  readonly backends: () => readonly ModelBackend[];
  readonly searchSettings: () => SearchSettings;
  readonly searchProviders?: ResolveSearchProviders;
  readonly pageFetcher?: PageFetcher;
  readonly extractFn?: (req: QuarantinedExtractRequest, signal: AbortSignal) => Promise<QuarantinedExtractResult>;
  readonly proposeExternalAction?: ChatProposer;
  readonly connectorReaders?: ConnectorReaders;
  readonly browserManager?: BrowserManager;
  readonly artifacts?: (auth: ReturnType<typeof mintDeviceAuth>) => ArtifactsPort;
  readonly userEngine?: Engine;
}

function wrapCompiledScript(
  runtime: 'node' | 'python',
  script: string,
  input: Readonly<Record<string, unknown>> | undefined,
): string {
  const payload = JSON.stringify(input ?? {});
  if (runtime === 'node') {
    return `const SKILL_INPUT = ${payload};\n${script}`;
  }
  const pyLiteral = JSON.stringify(payload);
  return `import json as _liberty_json\nSKILL_INPUT = _liberty_json.loads(${pyLiteral})\n${script}`;
}

export function createStandalonePort(
  artifactsPort: ArtifactsPort | undefined,
  userEngine: Engine | undefined,
): LiberPort {
  const auth = mintDeviceAuth('compiled-skill' as never);
  const userPort = userEngine?.user(auth);
  const artifacts: LiberArtifactPort | undefined = artifactsPort
    ? {
        list: async (q) => (await artifactsPort.list(q)).items,
        read: (id) => artifactsPort.get(id),
        create: (input) =>
          artifactsPort.create({
            kind: input.kind,
            title: input.title,
            body: input.body,
            spaceId: input.spaceId,
            stream: { stream: 'companion' },
            origin: 'liber',
            author: 'assistant',
            ...(input.sources ? { sources: input.sources } : {}),
            ...(input.id ? { id: input.id } : {}),
            ...(input.note ? { note: input.note } : {}),
          }),
        patch: async (id, input) => {
          const head = await artifactsPort.get(id);
          if (!head) return { kind: 'not_found' };
          let body = input.body ?? head.body;
          if (input.hunks && input.hunks.length > 0 && input.body === undefined) {
            const applied = applyArtifactHunks(head.body, input.hunks);
            if (!applied.ok) return { kind: 'invalid', error: applied.error };
            body = applied.body;
          }
          return artifactsPort.save(id, {
            expectedRev: input.expectedRev,
            title: input.title ?? head.title,
            body,
            author: 'assistant',
            ...(input.sources ? { sources: input.sources } : {}),
            ...(input.note ? { note: input.note } : {}),
            ...(input.revisionKey ? { revisionKey: input.revisionKey } : {}),
          });
        },
      }
    : undefined;

  const unavailableVfs = (fn: string): Promise<ModelText> => Promise.resolve(`(${fn} unavailable outside live chat turn)` as ModelText);
  return {
    turn: randomUUID() as TurnId,
    prefix: () => Promise.resolve({ session: randomUUID() as never, at: 0 as StateVersion, brief: '' as ModelText, history: [] }),
    vfs: {
      ls: async (path) => {
        if (!userPort) return unavailableVfs('vfs.ls');
        if (path.startsWith('/spaces')) {
          const delta = await userPort.changes(0 as StateVersion);
          const spaces = delta.upserts.filter(
            (u): u is Extract<SyncEntity, { readonly e: 'item' }> => u.e === 'item' && u.v.kind === 'space',
          );
          return spaces.map((u) => `${u.v.id} · ${String((u.v.fields as Record<string, unknown>)['name'] ?? 'Space')}`).join('\n') as ModelText;
        }
        return unavailableVfs(`vfs.ls(${path})`);
      },
      cat: async (path) => unavailableVfs(`vfs.cat(${path})`),
      rg: async (pattern) => {
        if (!userPort) return unavailableVfs('vfs.rg');
        const hits = await userPort.recall(pattern, null);
        return hits
          .map((h) => {
            if (h.kind === 'decision') return `[decision] ${h.decision.title}: ${h.decision.body}`;
            if (h.kind === 'message') return `[message ${h.streamKey}] ${h.excerpt}`;
            return `[thread] ${h.streamKey}`;
          })
          .join('\n') as ModelText;
      },
      sql: async () => unavailableVfs('vfs.sql'),
    },
    item: () => Promise.reject(new Error('Direct item read is unavailable outside live turn')),
    submit: () => Promise.resolve({ kind: 'rejected', rejection: { why: 'session_cut' } }),
    draft: () => Promise.resolve({ why: 'session_cut' }),
    finish: () => Promise.resolve({ why: 'session_cut' }),
    ...(artifacts ? { artifacts } : {}),
    workspaceScopeLabel: () => Promise.resolve('assistant' as Label),
  };
}

export async function runCompiledSkill(
  deps: CompiledSkillRunnerDeps,
  req: CompiledSkillRunRequest,
  signal: AbortSignal,
): Promise<CompiledSkillRunResult> {
  const started = performance.now();
  const skill = await deps.getSkill(req.skillId);
  const verdict = verifyApprovedSkillProgram(skill);
  if (!verdict.ok) {
    return {
      ok: false,
      refused: true,
      reason: verdict.reason,
      skillId: req.skillId,
      ...(skill?.program?.sha256 ? { sha256: skill.program.sha256 } : {}),
      durationMs: Math.round(performance.now() - started),
      llmCalls: 0,
      exitCode: 1,
      stdout: '',
      stderr: '',
      artifactsTouched: [],
      proposalsEmitted: [],
      savedFiles: [],
      tainted: false,
      error: `${verdict.reason}: ${verdict.message}`,
    };
  }

  const port = req.port ?? createStandalonePort(deps.artifacts?.(mintDeviceAuth('compiled-skill' as never)), deps.userEngine);
  const effectiveSpaceId: SpaceId | null = req.spaceId ?? null;
  const spaceScope = effectiveSpaceId ?? 'global';
  const priorLabel = await port.workspaceScopeLabel?.(spaceScope);
  const broker = createTurnBroker({
    port,
    ...(req.ticket ? { ticket: req.ticket } : {}),
    backends: deps.backends,
    searchSettings: deps.searchSettings,
    ...(deps.searchProviders ? { searchProviders: deps.searchProviders } : {}),
    ...(deps.pageFetcher ? { pageFetcher: deps.pageFetcher } : {}),
    ...(deps.extractFn ? { extractFn: deps.extractFn } : {}),
    ...(deps.proposeExternalAction ? { proposeExternalAction: deps.proposeExternalAction } : {}),
    ...(deps.connectorReaders ? { connectorReaders: deps.connectorReaders } : {}),
    ...(deps.browserManager ? { browserManager: deps.browserManager } : {}),
    spaceId: effectiveSpaceId,
    promptText: req.promptText ?? `compiled_skill:${verdict.skill.title}`,
    initialExternalTainted: priorLabel === 'external',
    allowedCapabilityGrants: verdict.program.capabilities,
    signal,
    ...(req.onArtifactTouched ? { onArtifactTouched: req.onArtifactTouched } : {}),
    ...(req.onProposalEmitted ? { onProposalEmitted: req.onProposalEmitted } : {}),
  });

  try {
    const code = wrapCompiledScript(verdict.program.runtime, verdict.program.script, req.input);
    const result = await deps.workspacePool.run({
      runtime: verdict.program.runtime,
      code,
      spaceScope,
      bindBroker: (preferredPath) => broker.listen(preferredPath),
      timeoutMs: req.timeoutMs ?? 15_000,
      signal,
    });
    for (const file of result.changedFiles) {
      await port.recordWorkspaceFile?.(
        spaceScope,
        file.relPath,
        file.sha256,
        broker.externalTainted ? 'external' : 'assistant',
      );
    }
    if (broker.rawExternalExposed) {
      await port.taint?.('exec:raw_external');
    }
    return {
      ok: result.exitCode === 0 && !result.error,
      refused: false,
      skillId: verdict.skill.id,
      sha256: verdict.program.sha256,
      durationMs: Math.round(performance.now() - started),
      llmCalls: 0,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      artifactsTouched: [...broker.artifactsTouched],
      proposalsEmitted: [...broker.proposalsEmitted],
      savedFiles: result.changedFiles.map((f) => f.relPath),
      tainted: broker.rawExternalExposed,
      ...(result.error ? { error: result.error } : {}),
    };
  } finally {
    await broker.dispose().catch(() => undefined);
  }
}
