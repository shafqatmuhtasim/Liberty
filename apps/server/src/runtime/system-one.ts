import { randomUUID } from 'node:crypto';
import type {
  SessionId,
  StateVersion,
  SystemOneConfig,
  SystemOnePort,
  SystemOneProvider,
  SystemOneQuestion,
  SystemOneVerdict,
} from '@liberty/domain';
import type { ModelBackend, SystemPrompt } from '@liberty/liber';

export interface CreateSystemOneDeps {
  readonly config: () => SystemOneConfig;
  readonly backends?: () => readonly ModelBackend[];
  readonly fetchFn?: typeof fetch;
}

const NO_TOOLS = {
  call: () => Promise.resolve(JSON.stringify({ error: 'tools disabled inside system-one classifier' }) as never),
};

const SYSTEM_ONE_SYSTEM_PROMPT =
  'You are a fast, deterministic JSON classifier. Never call tools. Reply with ONLY the requested JSON object and nothing else.' as SystemPrompt;

const DEEP_HINT_RE =
  /\b(?:plan|planning|strategy|strategi[sz]e|architect\w*|compar\w*|research|analy[sz]\w*|week|priorit\w*|overwhelm\w*|spiral\w*|stuck|lost|anxious|why|multi[- ]source|trade[- ]?offs?|benchmark)\b/i;

function buildQuestionPrompt(q: SystemOneQuestion): string {
  const ctx = q.context ? `\nContext:\n${q.context.slice(0, 4_000)}` : '';
  switch (q.kind) {
    case 'noul':
      return `Classify yes/no for: ${q.prompt}${ctx}\nRespond with ONLY JSON: {"answer": true|false, "confidence": 0.0..1.0}`;
    case 'choice':
      return `Choose exactly one option from ${JSON.stringify(q.options)} for: ${q.prompt}${ctx}\nRespond with ONLY JSON: {"choice": "<option>", "confidence": 0.0..1.0}`;
    case 'score': {
      const min = q.min ?? 0;
      const max = q.max ?? 1;
      return `Score between ${String(min)} and ${String(max)} for: ${q.prompt}${ctx}\nRespond with ONLY JSON: {"score": <number>}`;
    }
  }
}

function stripFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1]! : trimmed;
}

function parseAnswerText(
  q: SystemOneQuestion,
  raw: string,
  provider: SystemOneProvider,
  latencyMs: number,
  fallbackUsed: boolean,
): SystemOneVerdict | null {
  const cleaned = stripFence(raw);
  let parsed: Record<string, unknown> | null = null;
  try {
    const val: unknown = JSON.parse(cleaned);
    if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
      parsed = val as Record<string, unknown>;
    }
  } catch {
    parsed = null;
  }

  switch (q.kind) {
    case 'noul': {
      if (parsed && typeof parsed['answer'] === 'boolean') {
        const conf = typeof parsed['confidence'] === 'number' && Number.isFinite(parsed['confidence']) ? parsed['confidence'] : 0.85;
        return { kind: 'noul', answer: parsed['answer'], confidence: conf, provider, latencyMs, fallbackUsed };
      }
      if (/^(?:yes|true|y)\b/i.test(cleaned)) {
        return { kind: 'noul', answer: true, confidence: 0.75, provider, latencyMs, fallbackUsed };
      }
      if (/^(?:no|false|n)\b/i.test(cleaned)) {
        return { kind: 'noul', answer: false, confidence: 0.75, provider, latencyMs, fallbackUsed };
      }
      return null;
    }
    case 'choice': {
      const candidate =
        parsed && typeof parsed['choice'] === 'string'
          ? parsed['choice'].trim()
          : cleaned;
      const exact = q.options.find((opt) => opt.toLowerCase() === candidate.toLowerCase());
      if (exact) {
        const conf = parsed && typeof parsed['confidence'] === 'number' && Number.isFinite(parsed['confidence']) ? parsed['confidence'] : 0.85;
        return { kind: 'choice', choice: exact, confidence: conf, provider, latencyMs, fallbackUsed };
      }
      const contained = q.options.find((opt) => candidate.toLowerCase().includes(opt.toLowerCase()));
      if (contained) {
        return { kind: 'choice', choice: contained, confidence: 0.7, provider, latencyMs, fallbackUsed };
      }
      return null;
    }
    case 'score': {
      const min = q.min ?? 0;
      const max = q.max ?? 1;
      const rawScore =
        parsed && typeof parsed['score'] === 'number' && Number.isFinite(parsed['score'])
          ? parsed['score']
          : Number(cleaned);
      if (Number.isFinite(rawScore)) {
        const clamped = Math.min(max, Math.max(min, rawScore));
        return { kind: 'score', score: clamped, provider, latencyMs, fallbackUsed };
      }
      return null;
    }
  }
}

export function evaluateHeuristicSystemOne(
  q: SystemOneQuestion,
  latencyMs: number,
  fallbackUsed: boolean,
): SystemOneVerdict {
  const combined = `${q.prompt}\n${q.context ?? ''}`;
  switch (q.kind) {
    case 'noul': {
      const answer = Boolean(q.context?.trim()) && !/\b(?:unchanged|empty|none|skip)\b/i.test(combined);
      return { kind: 'noul', answer, confidence: 0.75, provider: 'heuristic', latencyMs, fallbackUsed };
    }
    case 'choice': {
      const lowerOpts = new Set(q.options.map((o) => o.toLowerCase()));
      if (lowerOpts.has('fast') && lowerOpts.has('deep')) {
        const text = (q.context ?? q.prompt).trim();
        const isDeep = text.length > 220 || DEEP_HINT_RE.test(text);
        const target = q.options.find((o) => o.toLowerCase() === (isDeep ? 'deep' : 'fast')) ?? q.options[0]!;
        return { kind: 'choice', choice: target, confidence: 0.8, provider: 'heuristic', latencyMs, fallbackUsed };
      }
      const scored = q.options.find((o) => combined.toLowerCase().includes(o.toLowerCase())) ?? q.options[0] ?? '';
      return { kind: 'choice', choice: scored, confidence: 0.65, provider: 'heuristic', latencyMs, fallbackUsed };
    }
    case 'score': {
      const min = q.min ?? 0;
      const max = q.max ?? 1;
      const high = /\b(?:urgent|critical|now|deadline|failed|broken|changed|revenue)\b/i.test(combined);
      const score = high ? min + (max - min) * 0.85 : min + (max - min) * 0.45;
      return { kind: 'score', score, provider: 'heuristic', latencyMs, fallbackUsed };
    }
  }
}

async function askJev(
  cfg: SystemOneConfig,
  q: SystemOneQuestion,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<string> {
  if (!cfg.jevUrl.trim()) {
    throw new Error('Jev endpoint URL is empty');
  }
  const timeoutSignal = AbortSignal.timeout(Math.max(250, cfg.timeoutMs));
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.jevApiKey.trim()) {
    headers['authorization'] = `Bearer ${cfg.jevApiKey.trim()}`;
  }
  const resp = await fetchFn(cfg.jevUrl.trim(), {
    method: 'POST',
    headers,
    signal: combined,
    body: JSON.stringify({
      model: cfg.jevModel || 'typesafe/jev-nano',
      temperature: 0,
      max_tokens: 48,
      messages: [
        { role: 'system', content: 'You are a fast, deterministic classifier. Follow output format strictly.' },
        { role: 'user', content: buildQuestionPrompt(q) },
      ],
    }),
  });
  if (!resp.ok) {
    throw new Error(`Jev HTTP ${String(resp.status)}`);
  }
  const json = (await resp.json()) as Record<string, unknown>;
  const choices = Array.isArray(json['choices']) ? json['choices'] : null;
  if (choices && choices[0] && typeof choices[0] === 'object') {
    const first = choices[0] as Record<string, unknown>;
    const msg = first['message'];
    if (msg && typeof msg === 'object' && typeof (msg as Record<string, unknown>)['content'] === 'string') {
      return (msg as Record<string, unknown>)['content'] as string;
    }
    if (typeof first['text'] === 'string') return first['text'];
  }
  if (typeof json['output'] === 'string') return json['output'];
  if (typeof json['answer'] === 'boolean' || typeof json['choice'] === 'string' || typeof json['score'] === 'number') {
    return JSON.stringify(json);
  }
  throw new Error('Unrecognized Jev response shape');
}

async function askFastLlm(
  backends: readonly ModelBackend[],
  q: SystemOneQuestion,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  let chosen: ModelBackend | null = null;
  for (const b of backends) {
    if (await b.available().catch(() => false)) {
      chosen = b;
      break;
    }
  }
  if (!chosen) throw new Error('No fast LLM backend available');
  const sessionId = randomUUID() as SessionId;
  const timeoutSignal = AbortSignal.timeout(Math.max(12_000, timeoutMs));
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  let out = '';
  for await (const ev of chosen.run(
    {
      isolated: true,
      background: true,
      gear: 'fast',
      session: sessionId,
      system: SYSTEM_ONE_SYSTEM_PROMPT,
      prefix: {
        session: sessionId,
        at: 0 as StateVersion,
        brief: '# System-1 Fast Router\nAnswer the classification query using ONLY the requested JSON.' as never,
        history: [`user: ${buildQuestionPrompt(q)}` as never],
      },
      viewContext: 'system_one: fast_classifier',
    },
    NO_TOOLS,
    combined,
  )) {
    if (ev.ev === 'text') out += ev.delta;
  }
  return out;
}

export function createSystemOne(deps: CreateSystemOneDeps): SystemOnePort {
  const fetchFn = deps.fetchFn ?? fetch;
  return {
    provider: () => deps.config().provider,
    async ask(question, signal) {
      const cfg = deps.config();
      const started = performance.now();

      if (cfg.provider === 'jev') {
        try {
          const raw = await askJev(cfg, question, fetchFn, signal);
          const verdict = parseAnswerText(question, raw, 'jev', Math.round(performance.now() - started), false);
          if (verdict) return verdict;
        } catch {
          // Degrade gracefully to fast_llm or heuristic fallback.
        }
        const backends = deps.backends?.() ?? [];
        if (backends.length > 0) {
          try {
            const raw = await askFastLlm(backends, question, cfg.timeoutMs, signal);
            const verdict = parseAnswerText(question, raw, 'fast_llm', Math.round(performance.now() - started), true);
            if (verdict) return verdict;
          } catch {
            // Fall through to deterministic heuristic.
          }
        }
        return evaluateHeuristicSystemOne(question, Math.round(performance.now() - started), true);
      }

      if (cfg.provider === 'fast_llm') {
        const backends = deps.backends?.() ?? [];
        try {
          const raw = await askFastLlm(backends, question, cfg.timeoutMs, signal);
          const verdict = parseAnswerText(question, raw, 'fast_llm', Math.round(performance.now() - started), false);
          if (verdict) return verdict;
        } catch {
          // Fall through to heuristic fallback.
        }
        return evaluateHeuristicSystemOne(question, Math.round(performance.now() - started), true);
      }

      return evaluateHeuristicSystemOne(question, Math.round(performance.now() - started), false);
    },
  };
}

export async function classifyTurnGear(
  systemOne: SystemOnePort,
  userText: string,
  signal?: AbortSignal,
): Promise<'fast' | 'deep'> {
  try {
    const verdict = await systemOne.ask(
      {
        kind: 'choice',
        prompt: 'Choose reasoning gear for this user turn: "fast" for direct replies/simple edits, "deep" for planning, architecture, comparisons, debugging, or research.',
        options: ['fast', 'deep'],
        context: userText,
      },
      signal,
    );
    if (verdict.kind === 'choice' && verdict.choice === 'deep') return 'deep';
    return 'fast';
  } catch {
    return 'fast';
  }
}
