import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelBackend, ModelEvent, ModelRequest, ToolHost } from '@liberty/liber';
import { afterEach, describe, expect, it } from 'vitest';
import { backgroundReadiness, createSwitchingBackend, isQuotaMessage, listAgyAccounts, nextProfileName, parseAgyUsage, pickBackgroundModel, remainingFor } from '../agy-accounts';

const USAGE = JSON.stringify({
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          description: 'Models within this group: Gemini 4 Neon, Gemini 4 Carbon',
          buckets: [
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.04, reset_time: '2026-12-13T18:51:53Z' },
            { id: 'gemini-5h', window: '5h', remaining_fraction: 1, reset_time: '2026-12-11T13:08:06Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5',
          buckets: [{ id: '3p-weekly', window: 'weekly', remaining_fraction: 1 }],
        },
      ],
    },
  },
});

describe('agy usage', () => {
  it('reads groups, their models and limits', () => {
    const groups = parseAgyUsage(USAGE);
    expect(groups?.map((g) => g.name)).toEqual(['Gemini Models', 'Claude and GPT models']);
    expect(groups?.[0]?.models).toEqual(['Gemini 4 Neon', 'Gemini 4 Carbon']);
    expect(groups?.[0]?.buckets[0]).toEqual({ id: 'gemini-weekly', window: 'weekly', remaining: 0.04, resetsAt: '2026-12-13T18:51:53Z' });
    expect(groups?.[1]?.buckets[0]?.resetsAt).toBeNull();
    expect(remainingFor(groups, 'gemini 4 neon')).toBe(0.04);
    expect(remainingFor(groups, 'Claude Opus 5.5')).toBe(1);
    expect(remainingFor(groups, 'Unknown')).toBeNull();
  });

  it('gives null for output it cannot read', () => {
    expect(parseAgyUsage('Error: Please sign in')).toBeNull();
    expect(parseAgyUsage('{"command":{}}')).toBeNull();
  });

  it('knows how agy says an account is out of quota', () => {
    expect(isQuotaMessage('You have exhausted your quota on this model.')).toBe(true);
    expect(isQuotaMessage('agy acp error -32000: RESOURCE_EXHAUSTED')).toBe(true);
    expect(isQuotaMessage('Five-hour usage limit reached')).toBe(true);
    expect(isQuotaMessage('Here is your plan for today.')).toBe(false);
  });
});

describe('agy accounts on disk', () => {
  let home = '';
  afterEach(() => {
    if (home) rmSync(home, { recursive: true, force: true });
  });

  const signIn = (name: string, email: string) => {
    mkdirSync(join(home, name, 'antigravity-cli'), { recursive: true });
    writeFileSync(join(home, name, 'antigravity-cli', 'antigravity-oauth-token'), JSON.stringify({ token: {}, id_token_email: email }));
  };

  it('lists signed-in profiles in order with their emails and names the next free one', () => {
    home = mkdtempSync(join(tmpdir(), 'liberty-agy-home-'));
    signIn('.liberty-acp', 'one@example.com');
    signIn('.liberty-acp-3', 'three@example.com');
    signIn('.liberty-acp-2', 'two@example.com');
    mkdirSync(join(home, '.gemini'));
    const accounts = listAgyAccounts('.liberty-acp', home);
    expect(accounts.map((a) => a.email)).toEqual(['one@example.com', 'two@example.com', 'three@example.com']);
    expect(listAgyAccounts('.liberty-acp-5', home).at(-1)).toEqual({ geminiDir: '.liberty-acp-5', email: null, signedIn: false });
    // A folder left by a sign-in that never finished still takes its name.
    mkdirSync(join(home, '.liberty-acp-4'));
    expect(nextProfileName(home)).toBe('.liberty-acp-5');
  });
});

const request = {} as ModelRequest;
const noTools: ToolHost = { call: () => Promise.resolve('ok' as never) };

function fake(script: (tools: ToolHost) => AsyncIterable<ModelEvent>, ok = true): ModelBackend & { runs: number } {
  const backend = {
    id: 'pc_agy_acp' as ModelBackend['id'],
    trainingFree: true as const,
    runs: 0,
    available: () => Promise.resolve(ok),
    run: (_req: ModelRequest, tools: ToolHost) => {
      backend.runs++;
      return script(tools);
    },
  };
  return backend;
}

async function* says(text: string): AsyncIterable<ModelEvent> {
  yield { ev: 'thought', delta: 'thinking' };
  yield { ev: 'text', delta: text };
  yield { ev: 'end' };
}

async function collect(backend: ModelBackend, input = request): Promise<string> {
  let out = '';
  for await (const ev of backend.run(input, noTools, new AbortController().signal)) {
    if (ev.ev === 'text') out += ev.delta;
  }
  return out;
}

describe('switching backend', () => {
  const build = (backends: Record<string, ModelBackend>, switches: string[] = []) =>
    createSwitchingBackend({
      order: () => Object.keys(backends),
      backendFor: (dir) => backends[dir]!,
      onSwitch: (from, to) => switches.push(`${from}->${to}`),
    });

  it('does not consume a different profile for a budgeted job', async () => {
    const a = fake(() => says('Quota exceeded'));
    const b = fake(() => says('Second account'));
    const switches: string[] = [];
    expect(await collect(build({ a, b }, switches), { ...request, background: true })).toBe('Quota exceeded');
    expect(b.runs).toBe(0);
    expect(switches).toEqual([]);
  });

  it('answers with the first account when it has quota', async () => {
    const a = fake(() => says('Hello from A, with a reply long enough to stream.'));
    const b = fake(() => says('B'));
    expect(await collect(build({ a, b }))).toBe('Hello from A, with a reply long enough to stream.');
    expect(b.runs).toBe(0);
  });

  it('moves on when an account replies that it is out of quota', async () => {
    const switches: string[] = [];
    const a = fake(() => says('You have exhausted your quota on this model.'));
    const b = fake(() => says('Hello from B'));
    expect(await collect(build({ a, b }, switches))).toBe('Hello from B');
    expect(switches).toEqual(['a->b']);
  });

  it('moves on when agy fails with a quota error, skipping accounts that are not signed in', async () => {
    const switches: string[] = [];
    // eslint-disable-next-line require-yield
    const a = fake(async function* () {
      throw new Error('agy acp error -32000: RESOURCE_EXHAUSTED');
    });
    const off = fake(() => says('never'), false);
    const c = fake(() => says('Hello from C'));
    expect(await collect(build({ a, off, c }, switches))).toBe('Hello from C');
    expect(switches).toEqual(['a->c']);
    expect(off.runs).toBe(0);
  });

  it('keeps other errors as they are', async () => {
    // eslint-disable-next-line require-yield
    const a = fake(async function* () {
      throw new Error('network down');
    });
    const b = fake(() => says('B'));
    await expect(collect(build({ a, b }))).rejects.toThrow('network down');
    expect(b.runs).toBe(0);
  });

  it('does not retry a turn that already used a tool', async () => {
    const a = fake(async function* (tools) {
      await tools.call('record' as never, {}, 't1');
      yield { ev: 'text', delta: 'You have exhausted your quota on this model.' };
      yield { ev: 'end' };
    });
    const b = fake(() => says('B'));
    expect(await collect(build({ a, b }))).toBe('You have exhausted your quota on this model.');
    expect(b.runs).toBe(0);
  });

  it('shows the last account’s message when every account is out', async () => {
    const a = fake(() => says('You have exhausted your quota on this model.'));
    const b = fake(() => says('Usage limit reached for B.'));
    expect(await collect(build({ a, b }))).toBe('Usage limit reached for B.');
  });

  it('shows the out-of-quota reply when the only other account is signed out', async () => {
    const a = fake(() => says('You have exhausted your quota on this model.'));
    const b = fake(() => says('B'), false);
    expect(await collect(build({ a, b }))).toBe('You have exhausted your quota on this model.');
  });
});

describe('background readiness', () => {
  const models = [{ id: 'gemini-4-neon', name: 'Gemini 4 Neon' }, { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon' }];
  const usage = parseAgyUsage(USAGE);
  const base = { enabled: true, agyFirst: true, chatModel: 'gemini-4-neon', backgroundModel: '', reservePercent: 25, models, usage, platform: 'linux' as const };

  it('explains each pause with what the owner can do, and never treats unknown as plenty', () => {
    expect(backgroundReadiness({ ...base, enabled: false })).toMatchObject({ ready: false, why: 'off' });
    expect(backgroundReadiness({ ...base, agyFirst: false })).toMatchObject({ ready: false, why: 'provider', message: expect.stringContaining('Nothing was sent') });
    expect(backgroundReadiness({ ...base, usage: undefined })).toMatchObject({ ready: false, why: 'unread' });
    const none = backgroundReadiness({ ...base, usage: null });
    expect(none).toMatchObject({ ready: false, why: 'unavailable', message: expect.stringContaining('Turn off Background reasoning') });
    expect(backgroundReadiness({ ...base, usage: null, platform: 'win32' }).message).toContain("where Liberty can't read its usage");
    expect(none.message).not.toContain("where Liberty can't read");
    expect(backgroundReadiness({ ...base })).toMatchObject({ ready: false, why: 'reserved', remaining: 0.04, message: expect.stringContaining('4% of Gemini 4 Neon') });
  });

  it('is ready on the background model\'s own, roomier limit', () => {
    expect(backgroundReadiness({ ...base, backgroundModel: 'Claude Sonnet 5.5', models: [...models, { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }] }))
      .toMatchObject({ ready: true, model: 'claude-sonnet-5-5', remaining: 1, why: null, message: '' });
  });

  it('stays on the chat model when the background choice is not offered or can\'t be checked yet', () => {
    expect(pickBackgroundModel('gemini-4-neon', 'gemini-9', models)).toMatchObject({ model: 'gemini-4-neon', label: 'Gemini 4 Neon', note: expect.stringContaining('not offered') });
    expect(pickBackgroundModel('gemini-4-neon', 'gemini-4-carbon', [])).toMatchObject({ model: 'gemini-4-neon', note: expect.stringContaining('once agy lists') });
    expect(pickBackgroundModel('gemini-4-neon', '', models)).toEqual({ model: 'gemini-4-neon', label: 'Gemini 4 Neon', note: null });
    expect(pickBackgroundModel('gemini-4-neon', 'GEMINI 4 CARBON', models)).toEqual({ model: 'gemini-4-carbon', label: 'Gemini 4 Carbon', note: null });
  });
});

it.each(['linux','win32'] as const)('never assumes available quota on %s', platform => {
  for (const usage of [null,undefined]) {
    const status = backgroundReadiness({platform,usage,models:[],chatModel:'fixture',backgroundModel:'',reservePercent:25,enabled:true,agyFirst:true});
    expect(status.ready).toBe(false);
    expect(status.message).toBeTruthy();
  }
});
