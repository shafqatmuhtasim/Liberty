import { expect, it, vi } from 'vitest';
import { scriptRunner } from '../operator/script';

const input = {id: 'task', text:'Summarize', revision:1, checkpoint:null, checkpointRevision:null, stream:{stream:'companion' as const}, spaceId:null, signal:AbortSignal.timeout(10000)};
it.each(['disabled','unavailable','untested'] as const)('does not generate or run a script when %s', async state => {
  const status = {state,reason:null};
  const runScript = vi.fn();
  const analyze = vi.fn();
  const run = scriptRunner({capacity:{analyze},workspace:{capability:()=>({state,script:status,render:status,checkedAt:null}),runScript}});
  await expect(run(input)).rejects.toThrow(state);
  expect(analyze).not.toHaveBeenCalled();
  expect(runScript).not.toHaveBeenCalled();
});
it('propagates cancellation through the isolated workspace', async () => {
  const status = {state:'ready' as const,reason:null};
  const controller = new AbortController();
  const run = scriptRunner({capacity:{analyze:async ()=>'void 0'},workspace:{capability:()=>({...status,script:status,render:status,checkedAt:null}),runScript:async (_,options)=>{
    expect(options?.signal).toBe(controller.signal);
    controller.abort();
    return {ok:false,error:{code:'cancelled',message:'Stopped'}};
  }}});
  await expect(run({...input,signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
});
