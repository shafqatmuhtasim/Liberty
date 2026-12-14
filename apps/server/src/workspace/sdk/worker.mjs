import { Console } from 'node:console';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { createBrokerClient } from './lib.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const realStdoutWrite = process.stdout.write.bind(process.stdout);
const realStderrWrite = process.stderr.write.bind(process.stderr);

const persistentState = Object.create(null);

function makeCaptureStream(chunks) {
  return new Writable({
    write(chunk, encoding, callback) {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString(encoding === 'buffer' ? 'utf8' : encoding));
      callback();
    },
  });
}

async function runEval(req) {
  const outChunks = [];
  const errChunks = [];
  const outStream = makeCaptureStream(outChunks);
  const errStream = makeCaptureStream(errChunks);
  const scopedConsole = new Console({ stdout: outStream, stderr: errStream });
  const lib = createBrokerClient(req.brokerSock);

  const origConsole = globalThis.console;
  process.stdout.write = (chunk, encoding, cb) => {
    outChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    if (typeof encoding === 'function') encoding();
    else if (typeof cb === 'function') cb();
    return true;
  };
  process.stderr.write = (chunk, encoding, cb) => {
    errChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    if (typeof encoding === 'function') encoding();
    else if (typeof cb === 'function') cb();
    return true;
  };
  globalThis.console = scopedConsole;

  let exitCode = 0;
  let errorMessage;
  try {
    const fn = new AsyncFunction('lib', 'state', 'console', req.code);
    const ret = await fn(lib, persistentState, scopedConsole);
    if (ret !== undefined && outChunks.length === 0) {
      outChunks.push(typeof ret === 'string' ? ret : JSON.stringify(ret, null, 2));
    }
  } catch (err) {
    exitCode = 1;
    errorMessage = err instanceof Error ? err.stack || err.message : String(err);
    errChunks.push(errorMessage);
  } finally {
    globalThis.console = origConsole;
    process.stdout.write = realStdoutWrite;
    process.stderr.write = realStderrWrite;
    await lib.close().catch(() => undefined);
  }

  return {
    id: req.id,
    ok: exitCode === 0,
    exitCode,
    stdout: outChunks.join(''),
    stderr: errChunks.join(''),
    ...(errorMessage ? { error: errorMessage } : {}),
  };
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (raw) => {
  const line = raw.trim();
  if (!line) return;
  void (async () => {
    let req;
    try {
      req = JSON.parse(line);
    } catch (err) {
      realStdoutWrite(`${JSON.stringify({ id: null, ok: false, exitCode: 1, stdout: '', stderr: '', error: `Invalid worker JSON: ${err instanceof Error ? err.message : String(err)}` })}\n`);
      return;
    }
    const res = await runEval(req);
    realStdoutWrite(`${JSON.stringify(res)}\n`);
  })();
});
rl.on('close', () => {
  process.exit(0);
});
