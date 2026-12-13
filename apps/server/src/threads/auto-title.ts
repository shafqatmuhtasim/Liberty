import { randomUUID } from 'node:crypto';
import { ATTACHED_MARK, threadKey, type SessionId, type StateVersion, type StreamRef } from '@liberty/domain';
import type { UserPort } from '@liberty/engine';
import { buildSystemPrompt, type ModelBackend } from '@liberty/liber';
import type { StoredAiSettings } from '../settings';

const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const GEMINI_CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';
const GEMINI_TITLE_MODEL = 'gemini-2.5-flash';
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TITLE_CHARS = 60;
const MAX_FALLBACK_CHARS = 52;
const MAX_FALLBACK_WORDS = 8;

const GENERIC_TITLES = new Set([
  'new chat',
  'untitled',
  'chat',
  'thread',
  'conversation',
  'assistant',
  'liberty',
  'summary',
  'topic',
]);

export interface ThreadNamerJob {
  readonly user: UserPort;
  readonly stream: StreamRef;
  readonly userText: string;
  readonly assistantText: string;
}

export interface ThreadNamerDeps {
  readonly settings: () => StoredAiSettings;
  readonly backends: () => readonly ModelBackend[];
  readonly mayUseAgyBackground?: () => Promise<boolean>;
  readonly fetchImpl?: typeof fetch;
  readonly onRenamed?: () => void;
  readonly onLog?: (line: string) => void;
  readonly timeoutMs?: number;
}

export interface ThreadNamer {
  enqueue(job: ThreadNamerJob): void;
  flush(): Promise<void>;
  dispose(): void;
}

/** Cleans raw LLM output into a short, human-readable sidebar title, or empty string if unusable. */
export function cleanGeneratedTitle(raw: string): string {
  const firstLine =
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line !== '' && line !== '```') ?? '';
  if (!firstLine) return '';

  let cleaned = firstLine;
  for (let i = 0; i < 4; i++) {
    const next = cleaned
      .replace(/^(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+)/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^(?:title|chat\s*title|topic|subject|name)\s*:\s*/i, '')
      .replace(/^[\s"'“”‘’*`[\]()]+|[\s"'“”‘’*`[\]()]+$/g, '')
      .replace(/[.!?,:;—–-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  if (cleaned.length > MAX_TITLE_CHARS) {
    const slice = cleaned.slice(0, MAX_TITLE_CHARS);
    const space = slice.lastIndexOf(' ');
    cleaned = (space >= 24 ? slice.slice(0, space) : slice).replace(/[.!?,:;—–-]+$/g, '').trim();
  }

  if (cleaned.length < 2 || GENERIC_TITLES.has(cleaned.toLowerCase())) return '';
  return cleaned;
}

/** Deterministic fallback when all remote/local AI namers are unavailable or fail. */
export function fallbackThreadTitle(userText: string): string {
  const withoutAttach = userText.split(ATTACHED_MARK)[0] ?? userText;
  let text = withoutAttach
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, ' $1 ')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:)[^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (let i = 0; i < 2; i++) {
    const strippedOpener = text
      .replace(/^(?:hey\s+liber|hi\s+liber|hello\s+liber|hey|hi|hello|please|can\s+you|could\s+you|would\s+you|help\s+me)\b[,:\s-]*/i, '')
      .trim();
    if (strippedOpener === text || strippedOpener.length < 6) break;
    text = strippedOpener;
  }

  const firstClause = text.split(/[\r\n.!?;]+/).map((s) => s.trim()).find(Boolean) ?? text;
  const words = firstClause.split(/\s+/).filter(Boolean).slice(0, MAX_FALLBACK_WORDS);
  let title = '';
  for (const word of words) {
    const candidate = title ? `${title} ${word}` : word;
    if (candidate.length > MAX_FALLBACK_CHARS) break;
    title = candidate;
  }
  if (!title && words[0]) {
    title = words[0].slice(0, MAX_FALLBACK_CHARS);
  }
  title = title.replace(/^[.,:;!?—–-]+|[.,:;!?—–-]+$/g, '').trim();
  if (!title || title.length < 2) return 'Quick question';
  return `${title.charAt(0).toUpperCase()}${title.slice(1)}`;
}

function buildTitlePrompt(userText: string, assistantText: string): string {
  const cleanUser = (userText.split(ATTACHED_MARK)[0] ?? userText).replace(/\s+/g, ' ').trim().slice(0, 500);
  const cleanReply = assistantText.replace(/\s+/g, ' ').trim().slice(0, 300);
  const lines = [
    'Name this chat in 3 to 6 words.',
    'Capture the specific topic concisely with sentence case. No quotes, markdown, numbering, or trailing punctuation.',
    'Reply with ONLY the title.',
    '',
    `User: ${cleanUser}`,
  ];
  if (cleanReply) lines.push(`Assistant: ${cleanReply}`);
  return lines.join('\n');
}

function readCompletionText(json: unknown): string {
  if (typeof json !== 'object' || json === null) return '';
  const choices = (json as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';
  const msg = (choices[0] as { message?: { content?: unknown } } | undefined)?.message;
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => (typeof part === 'object' && part !== null && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
      .join(' ');
  }
  return '';
}

async function callChatCompletionTitle(
  fetchImpl: typeof fetch,
  options: {
    readonly url: string;
    readonly apiKey: string;
    readonly model: string;
    readonly prompt: string;
    readonly signal: AbortSignal;
    readonly headers?: Readonly<Record<string, string>>;
  },
): Promise<string> {
  try {
    const res = await fetchImpl(options.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
      body: JSON.stringify({
        model: options.model,
        messages: [
          { role: 'system', content: 'You generate concise 3 to 6 word titles for chat conversations. Reply with only the title.' },
          { role: 'user', content: options.prompt },
        ],
        max_tokens: 64,
        temperature: 0.2,
      }),
      signal: options.signal,
    });
    if (!res.ok) return '';
    const data = (await res.json()) as unknown;
    return cleanGeneratedTitle(readCompletionText(data));
  } catch {
    return '';
  }
}

async function generateViaBackend(backend: ModelBackend, prompt: string, signal: AbortSignal): Promise<string> {
  const sessionId = randomUUID() as SessionId;
  const noTools = {
    defs: [],
    call: () => Promise.resolve(JSON.stringify({ error: 'tools disabled during chat naming' }) as never),
  };
  let raw = '';
  try {
    for await (const ev of backend.run(
      {
        isolated: true,
        background: true,
        session: sessionId,
        gear: 'fast',
        system: buildSystemPrompt(),
        prefix: {
          session: sessionId,
          at: 0 as StateVersion,
          brief: '# Background Thread Namer\nNo tools needed. Reply with one concise 3 to 6 word chat title only.' as never,
          history: [`user: ${prompt}` as never],
        },
        viewContext: 'background: thread_namer',
      },
      noTools,
      signal,
    )) {
      if (ev.ev === 'text') raw += ev.delta;
    }
    return cleanGeneratedTitle(raw);
  } catch {
    return '';
  }
}

/**
 * Automatically names untitled `thread:*` chats after their first completed turn.
 * Priority: OpenRouter -> Gemini `gemini-2.5-flash` -> active fast backend -> deterministic fallback.
 * Never overwrites a manually assigned title.
 */
export function createThreadNamer(deps: ThreadNamerDeps): ThreadNamer {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const queued = new Set<string>();
  const attempted = new Set<string>();
  const pendingJobs: ThreadNamerJob[] = [];
  let running: Promise<void> | null = null;
  let activeAbort: AbortController | null = null;
  let disposed = false;

  const isStillUntitled = async (user: UserPort, key: string): Promise<boolean> => {
    const list = await user.threads().catch(() => null);
    const entry = list?.find((t) => t.key === key);
    return entry !== undefined && (entry.title === null || entry.title.trim() === '');
  };

  const resolveTitle = async (job: ThreadNamerJob): Promise<string> => {
    const ai = deps.settings();
    const prompt = buildTitlePrompt(job.userText, job.assistantText);
    const ctrl = new AbortController();
    activeAbort = ctrl;
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    timer.unref?.();

    try {
      const openrouterKey = ai.openrouter.apiKey.trim();
      if (openrouterKey) {
        const model = ai.openrouter.titleModel.trim() || DEFAULT_OPENROUTER_MODEL;
        const titled = await callChatCompletionTitle(fetchImpl, {
          url: OPENROUTER_CHAT_URL,
          apiKey: openrouterKey,
          model,
          prompt,
          signal: ctrl.signal,
          headers: { 'HTTP-Referer': 'https://liberty.local', 'X-Title': 'Liberty' },
        });
        if (titled) return titled;
      }

      const geminiKey = ai.gemini.apiKey.trim();
      if (geminiKey) {
        const titled = await callChatCompletionTitle(fetchImpl, {
          url: GEMINI_CHAT_URL,
          apiKey: geminiKey,
          model: GEMINI_TITLE_MODEL,
          prompt,
          signal: ctrl.signal,
        });
        if (titled) return titled;
      }

      const realBackends = deps.backends().filter((b) => b.id !== 'vps_cloud' && (b.id as string) !== 'local-companion');
      const backend = realBackends.find((b) => b.id !== 'pc_agy_acp') ?? realBackends[0];
      if (backend) {
        const allowed = backend.id === 'pc_agy_acp' && deps.mayUseAgyBackground ? await deps.mayUseAgyBackground().catch(() => false) : true;
        if (allowed && (await backend.available().catch(() => false))) {
          const titled = await generateViaBackend(backend, prompt, ctrl.signal);
          if (titled) return titled;
        }
      }
    } finally {
      clearTimeout(timer);
      if (activeAbort === ctrl) activeAbort = null;
    }

    return fallbackThreadTitle(job.userText);
  };

  const processOne = async (job: ThreadNamerJob): Promise<void> => {
    if (disposed || job.stream.stream !== 'thread') return;
    const key = threadKey(job.stream);
    if (attempted.has(key)) return;
    if (!(await isStillUntitled(job.user, key))) {
      attempted.add(key);
      return;
    }
    attempted.add(key);

    const title = await resolveTitle(job);
    if (disposed || !title) return;
    if (!(await isStillUntitled(job.user, key))) return;

    await job.user.patchThread(key, { title }).catch(() => undefined);
    deps.onRenamed?.();
    deps.onLog?.(`auto-title named ${key}: "${title}"`);
  };

  const drain = async (): Promise<void> => {
    try {
      while (!disposed && pendingJobs.length > 0) {
        const next = pendingJobs.shift()!;
        const key = threadKey(next.stream);
        queued.delete(key);
        await processOne(next).catch(() => undefined);
      }
    } finally {
      running = null;
    }
  };

  return {
    enqueue(job) {
      if (disposed || job.stream.stream !== 'thread') return;
      if (!job.userText.trim()) return;
      const key = threadKey(job.stream);
      if (queued.has(key) || attempted.has(key)) return;
      queued.add(key);
      pendingJobs.push(job);
      if (!running) running = drain();
    },

    async flush() {
      if (running) await running;
    },

    dispose() {
      disposed = true;
      pendingJobs.length = 0;
      queued.clear();
      activeAbort?.abort();
      activeAbort = null;
    },
  };
}
