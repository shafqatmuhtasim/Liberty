import { describe, expect, it, vi } from 'vitest';
import { ATTACHED_MARK, type ThreadId, type ThreadSummary } from '@liberty/domain';
import type { UserPort } from '@liberty/engine';
import type { ModelBackend } from '@liberty/liber';
import type { StoredAiSettings } from '../settings';
import { cleanGeneratedTitle, createThreadNamer, fallbackThreadTitle } from '../threads';

function baseAi(overrides: Partial<StoredAiSettings> = {}): StoredAiSettings {
  return {
    provider: 'auto',
    agyAcp: {
      enabled: true,
      geminiDir: '.liberty-acp',
      model: 'gemini-4-neon',
      thoughtLevel: 'high',
      autoSwitch: true,
      reservePercent: 25,
      background: true,
      backgroundModel: '',
    },
    anthropic: { model: 'claude-sonnet-4-20250514', apiKey: '' },
    gemini: { model: 'gemini-2.5-pro', apiKey: '' },
    openaiCompatible: { url: 'https://api.openai.com/v1', model: 'gpt-4.1', apiKey: '' },
    openrouter: { titleModel: 'openrouter/free', apiKey: '' },
    ...overrides,
  };
}

function fakeThreadUser(initial: readonly ThreadSummary[]) {
  let rows = [...initial];
  const patched: { key: string; title: string | null }[] = [];
  const user = {
    threads: async () => rows,
    patchThread: async (key: string, patch: { title?: string | null }) => {
      patched.push({ key, title: patch.title ?? null });
      rows = rows.map((t) => (t.key === key ? { ...t, title: patch.title ?? t.title } : t));
      return rows.find((t) => t.key === key)!;
    },
  } as unknown as UserPort;
  return { user, patched, setRows: (next: ThreadSummary[]) => { rows = next; } };
}

function untitledThread(id: string, title: string | null = null): ThreadSummary {
  return {
    key: `thread:${id}`,
    stream: { stream: 'thread', threadId: id as ThreadId, spaceId: null },
    kind: 'thread',
    spaceId: null,
    origin: 'new',
    parentKey: null,
    originLedgerId: null,
    title,
    pinned: false,
    archived: false,
    createdAt: '2026-12-14T00:00:00Z' as ThreadSummary['createdAt'],
    lastAt: '2026-12-14T00:00:00Z' as ThreadSummary['lastAt'],
    unread: 0,
    firstUnread: null,
  };
}

describe('cleanGeneratedTitle & fallbackThreadTitle', () => {
  it('strips quotes, markdown, label prefixes, trailing punctuation, and generic filler', () => {
    expect(cleanGeneratedTitle('  **Title:** "Q3 Dental Pricing Tiers."  ')).toBe('Q3 Dental Pricing Tiers');
    expect(cleanGeneratedTitle('### Postgres Index Tuning\nMore explanation below')).toBe('Postgres Index Tuning');
    expect(cleanGeneratedTitle('`New Chat`')).toBe('');
    expect(cleanGeneratedTitle('untitled')).toBe('');
  });

  it('builds a clean fallback title without attached payloads or filler openers', () => {
    expect(fallbackThreadTitle(`Hey Liber, help me fix the staging deploy\n\n${ATTACHED_MARK}\nhuge file`)).toBe('Fix the staging deploy');
    expect(fallbackThreadTitle('...')).toBe('Quick question');
  });
});

describe('createThreadNamer', () => {
  it('prefers OpenRouter with configured model and key when present', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '"Tailscale Reverse Proxy Fix."' } }] }), { status: 200 }),
    ) as unknown as typeof fetch;
    const onRenamed = vi.fn();
    const { user, patched } = fakeThreadUser([untitledThread('t1')]);
    const namer = createThreadNamer({
      settings: () => baseAi({ openrouter: { titleModel: 'openrouter/free', apiKey: 'sk-or-test' } }),
      backends: () => [],
      fetchImpl: fetchMock,
      onRenamed,
    });

    namer.enqueue({
      user,
      stream: { stream: 'thread', threadId: 't1' as ThreadId, spaceId: null },
      userText: 'how do I configure tailscale reverse proxy on ubuntu',
      assistantText: 'Use tailscale serve or caddy...',
    });
    await namer.flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchMock as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer sk-or-test');
    expect(JSON.parse(String(init.body)).model).toBe('openrouter/free');
    expect(patched).toEqual([{ key: 'thread:t1', title: 'Tailscale Reverse Proxy Fix' }]);
    expect(onRenamed).toHaveBeenCalledTimes(1);
  });

  it('falls back from OpenRouter failure to Gemini flash, then fast backend, then deterministic title', async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      urls.push(target);
      if (target.includes('openrouter.ai')) return new Response('rate limit', { status: 429 });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Gemini Flash Naming' } }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const fakeBackend: ModelBackend = {
      id: 'pc_openai' as ModelBackend['id'],
      trainingFree: true,
      available: async () => true,
      async *run() {
        yield { ev: 'text', delta: 'Backend Fallback Title' };
      },
    };

    // 1. OpenRouter fails -> Gemini succeeds
    const u1 = fakeThreadUser([untitledThread('t-gem')]);
    const n1 = createThreadNamer({
      settings: () => baseAi({ openrouter: { titleModel: 'openrouter/free', apiKey: 'or' }, gemini: { model: 'gemini-2.5-pro', apiKey: 'gem' } }),
      backends: () => [fakeBackend],
      fetchImpl: fetchMock,
    });
    n1.enqueue({ user: u1.user, stream: { stream: 'thread', threadId: 't-gem' as ThreadId, spaceId: null }, userText: 'hello', assistantText: 'hi' });
    await n1.flush();
    expect(urls).toEqual([
      'https://openrouter.ai/api/v1/chat/completions',
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    ]);
    expect(u1.patched).toEqual([{ key: 'thread:t-gem', title: 'Gemini Flash Naming' }]);

    // 2. Neither OpenRouter nor Gemini configured -> fast backend
    const u2 = fakeThreadUser([untitledThread('t-back')]);
    const n2 = createThreadNamer({ settings: () => baseAi(), backends: () => [fakeBackend] });
    n2.enqueue({ user: u2.user, stream: { stream: 'thread', threadId: 't-back' as ThreadId, spaceId: null }, userText: 'plan deploy', assistantText: 'sure' });
    await n2.flush();
    expect(u2.patched).toEqual([{ key: 'thread:t-back', title: 'Backend Fallback Title' }]);

    // 3. Offline / no AI backend -> deterministic fallback
    const u3 = fakeThreadUser([untitledThread('t-off')]);
    const n3 = createThreadNamer({ settings: () => baseAi(), backends: () => [] });
    n3.enqueue({ user: u3.user, stream: { stream: 'thread', threadId: 't-off' as ThreadId, spaceId: null }, userText: 'Can you debug the redis socket timeout', assistantText: '' });
    await n3.flush();
    expect(u3.patched).toEqual([{ key: 'thread:t-off', title: 'Debug the redis socket timeout' }]);
  });

  it('never overwrites an already named thread or manual rename made mid-flight, and ignores companion/space streams', async () => {
    const store = fakeThreadUser([untitledThread('t-race'), untitledThread('t-fixed', 'My Custom Name')]);
    const fetchMock = vi.fn(async () => {
      // Simulate user renaming t-race while OpenRouter is in-flight
      store.setRows([untitledThread('t-race', 'User Renamed'), untitledThread('t-fixed', 'My Custom Name')]);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'AI Overwrite Title' } }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const namer = createThreadNamer({
      settings: () => baseAi({ openrouter: { titleModel: 'openrouter/free', apiKey: 'or-key' } }),
      backends: () => [],
      fetchImpl: fetchMock,
    });

    namer.enqueue({ user: store.user, stream: { stream: 'companion' }, userText: 'ignored', assistantText: '' });
    namer.enqueue({ user: store.user, stream: { stream: 'thread', threadId: 't-fixed' as ThreadId, spaceId: null }, userText: 'ignored', assistantText: '' });
    namer.enqueue({ user: store.user, stream: { stream: 'thread', threadId: 't-race' as ThreadId, spaceId: null }, userText: 'question', assistantText: 'answer' });
    await namer.flush();

    expect(store.patched).toEqual([]);
  });
});
