import { randomUUID } from 'node:crypto';
import { expect, inject, it } from 'vitest';
import type { DeviceId } from '@liberty/domain';
import { createEngine, createJobOutputStore, migrate, mintDeviceAuth } from '@liberty/engine';
import { createScriptJobStep } from '../runtime/script-job';
import { ensureDatabase } from '../pg-local';

it('publishes only successful scripts with provenance and keeps the good revision on timeout', async () => {
  const url = await ensureDatabase({dataDir:'',port:Number(new URL(inject('databaseUrl')).port)},'liberty_workspace_jobs');
  await migrate({url});
  const engine = createEngine({url,jobOutputs:createJobOutputStore()},[]);
  try {
    const auth = mintDeviceAuth('owner' as DeviceId);
    const artifacts = engine.artifacts(auth);
    const stream = {stream:'companion' as const};
    const source = await artifacts.create({title:'Input',kind:'document',body:'CSV',stream,spaceId:null,author:'user',origin:'user'});
    if (source.kind !== 'saved') throw new Error(source.kind);
    const attached = await artifacts.addFile(source.artifact.id,{name:'data.csv',mime:'text/csv',data:Buffer.from('count\n1')});
    if (attached.kind !== 'saved') throw new Error(attached.kind);
    const inputFile = {artifactId:source.artifact.id,fileId:attached.file.id};
    const status = {state:'ready' as const,reason:null};
    let fail = false;
    const run = createScriptJobStep({artifacts, capacity:{analyze:async ()=>'void 0'},workspace:{capability:()=>({...status,script:status,render:status,checkedAt:null}),runScript:async request=>{
      expect(request.inputs?.[0]?.name).toBe('input.csv');
      if (fail) return {ok:false,error:{code:'timeout',message:'Timeout'}};
      return {ok:true,value:{requestId:null,stdout:'',stderr:'',durationMs:2,outputs:[{name:'result.csv',bytes:Buffer.from('count\n1'),sha256:attached.file.sha256}]}};
    }}});
    const jobs = engine.jobs.user(auth);
    const worker = engine.jobs.worker();
    const accepted = await jobs.accept({kind:'script',text:'Summarize',stream,spaceId:null,clientMessageId:randomUUID(),inputFile});
    if (accepted.kind !== 'accepted') throw new Error(accepted.kind);
    const claim = (await worker.claim('worker',60000))!;
    const input = {...claim,id:claim.lease.job,revision:1,signal:AbortSignal.timeout(5000)};
    const done = await run(input);
    if (done.state !== 'done') throw new Error(done.state);
    expect(done.scriptRecord).toContain(attached.file.sha256);
    expect(await worker.complete(claim.lease,done)).toBe('saved');
    const artifactId = (await jobs.get(accepted.job.id))!.result!.artifactId!;
    fail = true;
    await expect(run({...input,artifactId})).rejects.toThrow('timeout');
    expect(await artifacts.get(artifactId)).toMatchObject({headRev:1,kind:'table',files:[{mime:'application/json'}]});
  } finally { await engine.close(); }
});
