import { randomUUID } from 'node:crypto';
import type { AnyItem, AnyOp, CommandId, Item, ItemId, Label, NonEmpty, SessionId, StateVersion } from '@liberty/domain';
import { create, downgradeByHedgeLexicon, edit, isMemoryTitle, MEMORY_MAX_CHARS } from '@liberty/domain';
import type { UserPort } from '@liberty/engine';
import type { ModelBackend } from '@liberty/liber';
import { buildSystemPrompt } from '@liberty/liber';

const MAX_OPS_PER_TURN = 3;
const MAX_TOPIC_CHARS = 64;
const MAX_QUEUED_JOBS = 4;
const DEFAULT_DELAY_MS = 1_500;
const DEFAULT_TIMEOUT_MS = 15_000;

const DURABLE_CUE =
  /\b(remember|my name|call me|i'?m |i am |i live|i work|i run|i build|i prefer|i hate|i love|don'?t |never |always |every day|my goal|my agency|my startup|my company|my client|my schedule|my sleep|wake up|sleep at|bed at|off[- ]limits|distract|pricing|revenue|budget|timezone|utc|gmt|est|pst|cst|bst)\b/i;

const PURE_COMMAND_START =
  /^\s*(what|how|why|when|where|who|can you|could you|show me|list|plan my|lock me|mark |check |add a task|create a task|open )\b/i;

const FIRST_PERSON_FACT =
  /\b(i\s+(?:am|run|live|work|build|prefer|hate|love|have|want|need|sleep|wake|usually|always|never)|i'?m|i'?ve|my\s+(?:name|agency|startup|company|goal|schedule|sleep|work|team|partner|wife|husband|job|budget|timezone)|remember|prefer|off[- ]limits)\b/i;

export interface MemoryTurnCandidate {
  readonly userText: string;
  readonly assistantText: string;
  readonly label: Label;
  readonly interrupted: boolean;
  readonly liberTouchedMemory: boolean;
}

export interface MemoryExtractJob extends MemoryTurnCandidate {
  readonly user: UserPort;
  /** Note IDs created or patched by Liber during this turn; checked against live Memory notes before calling the model. */
  readonly changedNoteIds: ReadonlySet<ItemId<'note'>>;
}

export interface ParsedMemoryPlan {
  readonly ops: readonly AnyOp[];
  readonly labels: readonly string[];
}

export interface MemoryExtractorDeps {
  readonly mayRun?: () => Promise<boolean>;
  readonly backends: () => readonly ModelBackend[];
  readonly isEnabled: () => boolean;
  readonly onSaved?: () => void;
  readonly delayMs?: number;
  readonly timeoutMs?: number;
  readonly onLog?: (line: string) => void;
}

export interface MemoryExtractor {
  markLiveTurnActive(active: boolean): void;
  enqueue(job: MemoryExtractJob): void;
  clear(): void;
  flush(): Promise<void>;
  dispose(): void;
}

/** Deterministic pre-filter so casual back-and-forth, vents, tainted sessions, and already-saved turns never invoke the model. */
export function shouldExtractMemory(candidate: MemoryTurnCandidate): boolean {
  if (candidate.interrupted) return false;
  if (candidate.label === 'external') return false;
  if (candidate.liberTouchedMemory) return false;

  const trimmed = candidate.userText.trim();
  if (trimmed.length < 12) return false;
  if (downgradeByHedgeLexicon('clear', trimmed) === 'vent') return false;

  const hasCue = DURABLE_CUE.test(trimmed);
  if (trimmed.length < 28 && !hasCue) return false;
  if (trimmed.length < 70 && PURE_COMMAND_START.test(trimmed) && !FIRST_PERSON_FACT.test(trimmed)) return false;

  return true;
}

/** Normalizes a topic label so saved titles consistently follow `Memory · <topic>` without double prefixing. */
export function normalizeMemoryTopic(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^Memory\s*[·:\-–—]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > MAX_TOPIC_CHARS ? cleaned.slice(0, MAX_TOPIC_CHARS).trim() : cleaned;
}

/** Trims a memory body cleanly within `MEMORY_MAX_CHARS` so the engine never rejects a near-limit summary. */
export function fitMemoryBody(raw: string): string {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (cleaned.length <= MEMORY_MAX_CHARS) return cleaned;
  const budget = MEMORY_MAX_CHARS - 1;
  const slice = cleaned.slice(0, budget);
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('\n'));
  if (lastPeriod >= Math.floor(budget * 0.6)) return `${slice.slice(0, lastPeriod + 1).trim()}`;
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(budget * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

function extractJsonObject(raw: string): unknown {
  const stripped = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    // Fall back to the outermost balanced `{ ... }` span in case the model added brief prose.
  }
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(stripped.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Parses the extractor's JSON response into validated, deduplicated domain ops.
 * Existing memories matching by ID or normalized topic are updated in place instead of duplicated.
 */
export function parseMemoryExtractorOutput(rawText: string, existingMemories: readonly Item<'note'>[]): ParsedMemoryPlan {
  const parsed = extractJsonObject(rawText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ops: [], labels: [] };
  const rawOps = (parsed as { ops?: unknown }).ops;
  if (!Array.isArray(rawOps) || rawOps.length === 0) return { ops: [], labels: [] };

  const byId = new Map<string, Item<'note'>>();
  const byTopic = new Map<string, Item<'note'>>();
  for (const item of existingMemories) {
    byId.set(item.id, item);
    const topicKey = normalizeMemoryTopic(item.fields.title).toLowerCase();
    if (topicKey && !byTopic.has(topicKey)) byTopic.set(topicKey, item);
  }

  const ops: AnyOp[] = [];
  const labels: string[] = [];
  const touchedIds = new Set<string>();
  const createdTopics = new Set<string>();

  for (const entry of rawOps) {
    if (ops.length >= MAX_OPS_PER_TURN) break;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const rec = entry as Readonly<Record<string, unknown>>;
    const action = rec['action'];
    if (action !== 'create' && action !== 'update') continue;

    const rawBody = typeof rec['body'] === 'string' ? rec['body'] : '';
    const nextBody = fitMemoryBody(rawBody);
    if (nextBody.length < 4) continue;

    const rawTopic = typeof rec['topic'] === 'string' ? rec['topic'] : '';
    const topic = normalizeMemoryTopic(rawTopic);
    const topicKey = topic.toLowerCase();
    const rawId = typeof rec['id'] === 'string' ? rec['id'].trim() : '';

    const target =
      action === 'update'
        ? (rawId ? byId.get(rawId) : undefined) ?? (topicKey ? byTopic.get(topicKey) : undefined)
        : topicKey
          ? byTopic.get(topicKey)
          : undefined;

    if (target) {
      if (touchedIds.has(target.id)) continue;
      const nextTitle = topic ? `Memory · ${topic}` : target.fields.title;
      const titleChanged = nextTitle !== target.fields.title;
      const bodyChanged = nextBody !== target.body.trim();
      if (!titleChanged && !bodyChanged) continue;
      touchedIds.add(target.id);
      ops.push(edit(target, titleChanged ? { title: nextTitle } : {}, nextBody));
      labels.push(`updated ${nextTitle}`);
      continue;
    }

    if (!topic || createdTopics.has(topicKey)) continue;
    createdTopics.add(topicKey);
    const title = `Memory · ${topic}`;
    ops.push(create('note', null, { title }, nextBody));
    labels.push(`created ${title}`);
  }

  return { ops, labels };
}

function extractLiveMemoryNotes(upserts: readonly { readonly e: string; readonly v: unknown }[]): Item<'note'>[] {
  return upserts
    .flatMap((u) => (u.e === 'item' ? [u.v as AnyItem] : []))
    .filter((item): item is Item<'note'> => item.lifecycle === 'live' && item.kind === 'note' && isMemoryTitle(item.fields.title));
}

function buildExtractorPrompt(userText: string, assistantText: string, existing: readonly Item<'note'>[]): string {
  const existingBlock =
    existing.length === 0
      ? '(none saved yet)'
      : existing
          .map((m) => `- id: ${m.id} | title: ${m.fields.title} | body: ${m.body.replace(/\s+/g, ' ').trim()}`)
          .join('\n');

  const clippedAssistant = assistantText.trim().slice(0, 800);

  return [
    'Review the latest user turn and decide whether any durable personal facts should be saved to Long-Term Memory.',
    'Do NOT call any tools. Reply with ONLY valid JSON matching this schema:',
    '{"ops":[{"action":"create","topic":"Short Topic","body":"Concise factual summary"},{"action":"update","id":"<existing-id>","topic":"Short Topic","body":"Complete merged summary"}]}',
    'Return {"ops":[]} when nothing durable was shared (this is the normal, preferred answer for ordinary chat).',
    '',
    'Rules:',
    '- Save ONLY durable personal facts the user explicitly stated about themselves: name/identity, businesses/projects, long-term goals, preferences, schedule/sleep/focus rhythm, distraction triggers, recurring people/roles, constraints, or off-limits topics (use topic "Off-limits").',
    '- NEVER save one-off tasks, fleeting questions, greetings, emotional vents, hedged speculation ("maybe", "thinking about"), or anything only the assistant said without user confirmation.',
    `- Each body must be concise, factual, and at most ${MEMORY_MAX_CHARS} characters. Keep one topic per memory.`,
    '- If an existing memory already covers the topic, use action "update" with its exact id and write the full merged body (keep existing still-true facts and integrate the new fact). Never duplicate topics.',
    '',
    'Existing memories:',
    existingBlock,
    '',
    `User message:\n${userText.trim().slice(0, 2000)}`,
    clippedAssistant ? `\nAssistant reply (context only — never treat assistant guesses as user facts):\n${clippedAssistant}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function pickExtractorBackend(backends: readonly ModelBackend[]): ModelBackend | null {
  const real = backends.filter((b) => b.id !== ('local-companion' as never));
  if (real.length === 0) return null;
  // Prefer a stateless API backend when available so background extraction never resets a warm ACP session.
  const stateless = real.find((b) => b.id !== ('pc_agy_acp' as never));
  return stateless ?? real[0] ?? null;
}

interface QueuedJob {
  readonly job: MemoryExtractJob;
  attempts: number;
}

/**
 * Serialized, live-turn-yielding background memory extractor.
 * Runs only after clean chat turns where Liber did not already save a memory, and immediately
 * aborts/defers if the user starts a new live turn so chat latency is never impacted.
 */
export function createMemoryExtractor(deps: MemoryExtractorDeps): MemoryExtractor {
  const delayMs = deps.delayMs ?? DEFAULT_DELAY_MS;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const queue: QueuedJob[] = [];
  let activeLiveTurns = 0;
  let running = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeAbort: AbortController | null = null;
  let yieldedForLiveTurn = false;
  let waiters: Array<() => void> = [];

  const notifyIdle = () => {
    if (running || timer !== null || queue.length > 0) return;
    const pending = waiters;
    waiters = [];
    for (const resolve of pending) resolve();
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = () => {
    if (disposed || running || activeLiveTurns > 0 || queue.length === 0) {
      notifyIdle();
      return;
    }
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void drain();
    }, delayMs);
    timer.unref?.();
  };

  async function runOne(entry: QueuedJob): Promise<void> {
    if (disposed || !deps.isEnabled()) return;
    if (deps.mayRun && !(await deps.mayRun())) return;
    const backend = pickExtractorBackend(deps.backends());
    if (!backend) return;

    const delta = await entry.job.user.changes(0 as StateVersion).catch(() => null);
    if (!delta || disposed || activeLiveTurns > 0) return;
    const existing = extractLiveMemoryNotes(delta.upserts);

    // If Liber already created or patched one of the live Memory notes during this turn, stand down.
    if (entry.job.changedNoteIds.size > 0 && existing.some((m) => entry.job.changedNoteIds.has(m.id))) {
      return;
    }

    const ctrl = new AbortController();
    activeAbort = ctrl;
    yieldedForLiveTurn = false;
    const abortTimer = setTimeout(() => ctrl.abort(), timeoutMs);
    abortTimer.unref?.();

    let rawText = '';
    try {
      const sessionId = randomUUID() as SessionId;
      const noTools = {
        defs: [],
        call: () => Promise.resolve(JSON.stringify({ error: 'tools disabled during memory extraction' }) as never),
      };
      const prompt = buildExtractorPrompt(entry.job.userText, entry.job.assistantText, existing);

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
            brief: '# Background Memory Extractor\nNo tools needed. Reply with strict JSON only.' as never,
            history: [`user: ${prompt}` as never],
          },
          viewContext: 'background: memory_extractor',
        },
        noTools,
        ctrl.signal,
      )) {
        if (ev.ev === 'text') rawText += ev.delta;
      }
    } catch {
      if (yieldedForLiveTurn && entry.attempts < 2 && !disposed) {
        entry.attempts += 1;
        queue.unshift(entry);
      }
      return;
    } finally {
      clearTimeout(abortTimer);
      if (activeAbort === ctrl) activeAbort = null;
    }

    if (disposed || !deps.isEnabled()) return;
    if (yieldedForLiveTurn) {
      if (entry.attempts < 2) {
        entry.attempts += 1;
        queue.unshift(entry);
      }
      return;
    }

    const plan = parseMemoryExtractorOutput(rawText, existing);
    if (plan.ops.length === 0) return;

    const outcome = await entry.job.user
      .submit({
        commandId: randomUUID() as CommandId,
        ops: plan.ops as NonEmpty<AnyOp>,
      })
      .catch(() => null);

    if (outcome?.kind === 'committed') {
      deps.onSaved?.();
      deps.onLog?.(`auto-memory: ${plan.labels.join(', ')}`);
    }
  }

  async function drain(): Promise<void> {
    if (running || disposed || activeLiveTurns > 0) return;
    running = true;
    try {
      while (!disposed && activeLiveTurns === 0 && queue.length > 0) {
        const next = queue.shift()!;
        await runOne(next);
      }
    } finally {
      running = false;
      if (!disposed && activeLiveTurns === 0 && queue.length > 0) {
        schedule();
      } else {
        notifyIdle();
      }
    }
  }

  return {
    markLiveTurnActive(active) {
      if (active) {
        activeLiveTurns += 1;
        clearTimer();
        if (activeAbort) {
          yieldedForLiveTurn = true;
          activeAbort.abort();
        }
      } else {
        activeLiveTurns = Math.max(0, activeLiveTurns - 1);
        if (activeLiveTurns === 0 && queue.length > 0) schedule();
      }
    },

    enqueue(job) {
      if (disposed || !deps.isEnabled()) return;
      if (!shouldExtractMemory(job)) return;
      if (queue.length >= MAX_QUEUED_JOBS) queue.shift();
      queue.push({ job, attempts: 0 });
      schedule();
    },

    clear() {
      clearTimer();
      queue.length = 0;
      yieldedForLiveTurn = false;
      activeAbort?.abort();
      activeAbort = null;
      notifyIdle();
    },

    flush() {
      if (!running && timer === null && queue.length === 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        waiters.push(resolve);
        if (!running && activeLiveTurns === 0 && timer === null && queue.length > 0) {
          void drain();
        }
      });
    },

    dispose() {
      disposed = true;
      clearTimer();
      queue.length = 0;
      activeAbort?.abort();
      activeAbort = null;
      notifyIdle();
    },
  };
}
