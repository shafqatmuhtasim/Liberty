import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import { ARTIFACT_LIMITS, validateBody } from '@liberty/domain';
import type { ArtifactsService } from '@liberty/engine';
import { verifyArtifactServer } from '../artifacts/verify';
import type { JobStep } from '../jobs';
import { CapacityPause, type OperatorCapacity } from '../operator/capacity';
import type { InputFile, WorkspaceService } from '../workspace';

export interface ScriptJobDependencies {
  readonly capacity: Pick<OperatorCapacity, 'analyze'>;
  readonly workspace?: Pick<WorkspaceService, 'capability' | 'runScript'>;
  readonly artifacts?: Pick<ReturnType<ArtifactsService>, 'file' | 'get'>;
}

export function createScriptJobStep({ capacity, workspace, artifacts }: ScriptJobDependencies): JobStep {
  return async ({ id, text, inputFile, signal, artifactId, expectedRevision }) => {
    signal.throwIfAborted();
    const feature = workspace?.capability().script;
    if (!workspace || feature?.state !== 'ready') {
      throw new Error(`Script workspace ${feature?.state ?? 'disabled'}. Enable isolation and run the Linux workspace self-test.`);
    }
    const prior = artifactId ? await artifacts?.get(artifactId) : null;
    if (
      artifactId &&
      (!prior || prior.lifecycle !== 'live' || prior.needsReview || (expectedRevision !== undefined && expectedRevision !== prior.headRev))
    ) {
      throw new Error('Artifact conflict: reopen the current revision.');
    }
    if (prior && prior.kind !== 'table' && prior.kind !== 'document') {
      throw new Error('Scripts can only revise table or document outputs.');
    }
    const inputs: InputFile[] = [];
    if (inputFile) {
      const source = await artifacts?.get(inputFile.artifactId);
      const file = await artifacts?.file(inputFile.artifactId, inputFile.fileId);
      if (
        !file ||
        source?.lifecycle !== 'live' ||
        source.needsReview ||
        file.data.length > ARTIFACT_LIMITS.fileBytes ||
        !/\.(csv|json)$/i.test(file.name) ||
        createHash('sha256').update(file.data).digest('hex') !== file.sha256
      ) {
        throw new Error('Select an available, intact CSV or JSON attachment.');
      }
      inputs.push({ name: /\.csv$/i.test(file.name) ? 'input.csv' : 'input.json', content: file.data });
    }
    const prompt = `Return only a short Node.js CommonJS script. No network or child processes. ${inputs[0] ? `Read /work/in/${inputs[0].name} as data only.` : 'No input files.'} Write exactly one UTF-8 file /work/out/result.${prior?.kind === 'table' ? 'csv' : prior ? 'md' : 'csv or /work/out/result.md'}.\n${text}`;
    if (prompt.length > 6_000) throw new Error('Shorten the script request.');
    try {
      const script = (await capacity.analyze(prompt, '', signal))
        .trim()
        .replace(/\r\n?/g, '\n')
        .replace(/^```(?:javascript|js|cjs|node)?\s*\n([\s\S]*?)\n```$/i, '$1');
      signal.throwIfAborted();
      if (!script || Buffer.byteLength(script) > 32_000) throw new Error('Invalid script size.');
      try {
        new Script(`(function(exports, require, module, __filename, __dirname) {\n${script}\n})`);
      } catch {
        throw new Error('Invalid script syntax.');
      }
      const result = await workspace.runScript({ requestId: id, script, inputs, limits: {} }, { signal });
      signal.throwIfAborted();
      if (!result.ok) throw new Error(`Workspace ${result.error.code}: ${result.error.message.slice(0, 300)}`);
      const [file] = result.value.outputs;
      if (!file || result.value.outputs.length !== 1 || !/^result\.(csv|md)$/.test(file.name) || file.bytes.length > ARTIFACT_LIMITS.fileBytes) {
        throw new Error('Expected a single bounded CSV or Markdown result.');
      }
      const body = new TextDecoder('utf-8', { fatal: true }).decode(file.bytes);
      const format = file.name.endsWith('.csv') ? 'table' : 'document';
      if (
        !body.trim() ||
        !validateBody(format, body).ok ||
        !verifyArtifactServer({ kind: format, body }).ok ||
        (prior && prior.kind !== format)
      ) {
        throw new Error('Invalid script output. The previous revision is unchanged.');
      }
      const scriptRecord = JSON.stringify({
        script,
        inputFile,
        inputs: inputs.map((input) => ({
          name: input.name,
          sha256: createHash('sha256').update(input.content).digest('hex'),
        })),
        outputSha256: file.sha256,
      });
      return {
        state: 'done',
        format,
        title: prior?.title ?? 'Script result',
        body,
        artifactId,
        expectedRevision: prior?.headRev,
        scriptRecord,
      };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CapacityPause) return { state: 'waiting_capacity', progress: error.message };
      throw error;
    }
  };
}
