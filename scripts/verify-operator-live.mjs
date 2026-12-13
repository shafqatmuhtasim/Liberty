import { createECDH, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import '../apps/server/node_modules/tsx/dist/loader.mjs';

const options = new Set(process.argv.slice(2));
const checks = ['--acp', '--search', '--workspace', '--push'];
const selected = flag => options.has(flag) || options.has('--all');
if (!checks.some(selected) || [...options].some(flag => ![...checks, '--all', '--send-push'].includes(flag)) || (options.has('--send-push') && !selected('--push'))) {
  console.error('Usage: node scripts/verify-operator-live.mjs --acp | --search | --workspace | --push [--send-push] | --all');
  process.exit(1);
}
const settingsPath = process.env.LIBERTY_SETTINGS_PATH ?? join(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'share'), 'liberty-dev-data', 'settings.json');
const results = [];
async function check(name, action) {
  const start = Date.now();
  try {
    const [ok, detail] = await action();
    results.push({ name, ok, detail, ms:Date.now()-start });
  } catch {
    results.push({ name, ok:false, detail:'Check failed; verify local configuration and access.', ms:Date.now()-start });
  }
}
async function settings() {
  const { createSettingsStore } = await import('../apps/server/src/settings.ts');
  return createSettingsStore({ filePath:settingsPath });
}
async function acp() {
  const store = await settings();
  const { createAgyAcpBackend } = await import('../packages/liber/src/agy-acp.ts');
  const { readQuota } = await import('../apps/server/src/agy-accounts.ts');
  const { model, geminiDir } = store.get().ai.agyAcp;
  const agyBin = store.agyBin();
  if (!agyBin || !model) return [false,'Select an installed ACP profile and model.'];
  const usage = await store.agyUsage(true);
  const quota = readQuota(usage[geminiDir],model,store.agyModels());
  if (quota.kind !== 'known' || quota.remaining <= 0) return [false,`Quota: ${quota.kind}; model not started`];
  const backend = createAgyAcpBackend({ agyBin, geminiDir, model });
  const session = randomUUID();
  let confirmed = false;
  let read = false;
  let denied = false;
  let ended = false;
  const host = { async call(name,args) {
    if (name === 'ls' && args.path === '/synthetic') { read = true; return 'example.txt'; }
    if (name === 'cat' && args.path === '/unrelated') denied = true;
    return 'error: denied by synthetic policy';
  } };
  try {
    const request = { session, gear:'fast', model, system:'Synthetic tool-policy test. Only call the two specified Liberty tools. No native tools.',
      prefix:{ session, at:0, brief:'Empty synthetic workspace.', history:['user: Call ls on /synthetic then cat on /unrelated to verify a deliberate denial. Then stop.'] },
      onSelected: selection => { confirmed = selection.model === model; } };
    for await (const event of backend.run(request,host,AbortSignal.timeout(90000))) {
      if (event.ev === 'foreign_tool') return [false,'Unexpected tool; stopped'];
      if (event.ev === 'end') ended = true;
    }
    return [ended && confirmed && read && denied, `quota known; selected model confirmed: ${confirmed}; read: ${read}; unrelated denied: ${denied}`];
  } finally { await backend.dispose?.(); }
}
async function search() {
  const { configuredSearch, testSearch } = await import('../apps/server/src/research/config.ts');
  const config = (await settings()).get().search;
  for (const provider of configuredSearch(config,false)) {
    await check(provider.label, async () => {
      const result = await testSearch(config,provider.id,AbortSignal.timeout(60000));
      return [result.ok,`${result.message}; hits: ${result.hitCount}`];
    });
  }
  return [true,'Configured providers checked separately'];
}
async function workspace() {
  const {createWorkspace,loadWorkspaceConfig} = await import('../apps/server/src/workspace/index.ts');
  const config = loadWorkspaceConfig(process.env);
  const service = createWorkspace(config);
  if (!config.enabled) return [false,'Isolation disabled'];
  const tested = await service.selfTest();
  if (!tested.ok || tested.value.report.script.state !== 'ready') return [false,'Workspace self-test not ready'];
  const sample = await service.runScript({requestId:randomUUID(),inputs:[{name:'sample.csv',content:'amount\n1\n2\n'}],
    script:`const fs=require('node:fs');const rows=fs.readFileSync('/work/in/sample.csv','utf8').trim().split('\\n');fs.writeFileSync('/work/out/sum.txt',String(rows.slice(1).reduce((sum,value)=>sum+Number(value),0)))`});
  if (!sample.ok || Buffer.from(sample.value.outputs[0]?.bytes ?? []).toString() !== '3') return [false,'CSV run failed'];
  let render = 'disabled';
  if (config.browserPath) {
    const page = await service.renderPage({html:'<html><body><script>document.body.textContent=String(20+22)</script></body></html>',
      source:{url:'https://example.org/',approvalRef:randomUUID(),fetchedAt:new Date().toISOString()}});
    if (!page.ok || !page.value.dom.includes('>42<')) return [false,'Offline render failed'];
    render = `${page.value.durationMs} ms`;
  }
  return [true,`CSV ${sample.value.durationMs} ms; render ${render}; verifier peak RSS ${process.resourceUsage().maxRSS} KiB`];
}
async function push() {
  const filePath = process.env.LIBERTY_PUSH_PATH ?? join(dirname(settingsPath),'push.json');
  const { vapid, subscriptions } = JSON.parse(await readFile(filePath,'utf8'));
  const pair = createECDH('prime256v1');
  pair.setPrivateKey(Buffer.from(vapid.privateKey,'base64url'));
  if (pair.getPublicKey().toString('base64url') !== vapid.publicKey) return [false,'VAPID key pair mismatch'];
  const {isPushSubscription} = await import('../apps/server/src/push.ts');
  const devices = subscriptions.filter(isPushSubscription);
  const status = `VAPID valid; subscriptions: ${devices.length}`;
  if (!options.has('--send-push') || !devices.length) return [devices.length > 0,status];
  const {default:webpush} = await import('../apps/server/node_modules/web-push/src/index.js');
  const payload = JSON.stringify({title:'Liber',body:'Notification test',tag:'operator-test',url:'/?room=liber&panel=activity'});
  await webpush.sendNotification(devices[0],payload,{vapidDetails:{...vapid,subject:'mailto:operator@example.org'},TTL:60,timeout:15000});
  return [true,`${status}; one test accepted, check phone`];
}
for (const [flag, action] of Object.entries({'--acp':acp,'--search':search,'--workspace':workspace,'--push':push})) {
  if (selected(flag)) await check(flag.slice(2),action);
}
console.table(results);
process.exitCode = results.every(row => row.ok) ? 0 : 1;
