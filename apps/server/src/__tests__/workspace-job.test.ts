import { expect, it, vi } from 'vitest';
import { createScriptJobStep } from '../runtime/script-job';

const input = {id: 'task', text:'Summarize', revision:1, checkpoint:null, checkpointRevision:null, stream:{stream:'companion' as const}, spaceId:null, signal:AbortSignal.timeout(10000)};
it.each(['disabled','unavailable','untested'] as const)('does not generate or run a script when %s', async state => {
  const status = {state,reason:null};
  const runScript = vi.fn();
  const analyze = vi.fn();
  const run = createScriptJobStep({capacity:{analyze},workspace:{capability:()=>({state,script:status,render:status,checkedAt:null}),runScript}});
  await expect(run(input)).rejects.toThrow(state);
  expect(analyze).not.toHaveBeenCalled();
  expect(runScript).not.toHaveBeenCalled();
});
it('propagates cancellation through the isolated workspace', async () => {
  const status = {state:'ready' as const,reason:null};
  const controller = new AbortController();
  const run = createScriptJobStep({capacity:{analyze:async ()=>'void 0'},workspace:{capability:()=>({...status,script:status,render:status,checkedAt:null}),runScript:async (_,options)=>{
    expect(options?.signal).toBe(controller.signal);
    controller.abort();
    return {ok:false,error:{code:'cancelled',message:'Stopped'}};
  }}});
  await expect(run({...input,signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
});

it('rejects unsupported target artifact kinds before calling the model or sandbox', async () => {
  const status = { state: 'ready' as const, reason: null };
  const analyze = vi.fn();
  const runScript = vi.fn();
  const get = vi.fn(async () => ({ id: 'art-1', kind: 'chart', title: 'Sales', body: '{}', headRev: 1, lifecycle: 'live', needsReview: false }));
  const run = createScriptJobStep({
    capacity: { analyze },
    workspace: { capability: () => ({ ...status, script: status, render: status, checkedAt: null }), runScript },
    artifacts: { get: get as never, file: vi.fn() as never },
  });
  await expect(run({ ...input, artifactId: 'art-1' })).rejects.toThrow('table or document');
  expect(analyze).not.toHaveBeenCalled();
  expect(runScript).not.toHaveBeenCalled();
});

it('accepts top-level CommonJS return statements inside cjs markdown fences', async () => {
  const status = { state: 'ready' as const, reason: null };
  const runScript = vi.fn(async ({ script }: { script: string }) => {
    expect(script).toBe("if (!process.env) return;\nconsole.log('ok');");
    return { ok: true as const, value: { requestId: null, stdout: '', stderr: '', durationMs: 1, outputs: [{ name: 'result.md', bytes: Buffer.from('# Done'), sha256: 'abc' }] } };
  });
  const run = createScriptJobStep({
    capacity: { analyze: async () => "```cjs\r\nif (!process.env) return;\r\nconsole.log('ok');\r\n```" },
    workspace: { capability: () => ({ ...status, script: status, render: status, checkedAt: null }), runScript },
  });
  await expect(run(input)).resolves.toMatchObject({ state: 'done', format: 'document', body: '# Done' });
  expect(runScript).toHaveBeenCalledTimes(1);
});
