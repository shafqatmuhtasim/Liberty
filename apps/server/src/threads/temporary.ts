import { randomUUID } from 'node:crypto';
import type { SessionId, StateVersion, TemporaryEvent, TemporaryLine } from '@liberty/domain';
import type { ModelText } from '@liberty/engine';
import type { ModelBackend, ModelRequest, SystemPrompt, ToolHost } from '@liberty/liber';

const SYSTEM =
  'You are Liber in a temporary chat. Talk like a familiar companion. This conversation is not stored by Liberty: ' +
  'you have no tools, no memory of other chats and nothing to save. Never claim to have saved, scheduled or changed anything.';

const BRIEF = 'Temporary chat. Only the lines below exist. No account data, memories, Spaces or tools are available.';

/** A temporary chat has no tools at all. A backend that reaches for one is refused rather than served. */
const NO_TOOLS: ToolHost = {
  async call(): Promise<never> {
    throw new Error('Temporary chat cannot use tools.');
  },
};

export interface TemporaryDeps {
  readonly backends: () => readonly ModelBackend[];
  readonly persona: () => string | undefined;
  /** Tells the capacity guard that live chat is running, like any other turn. */
  readonly busy: (on: boolean) => void;
}

/**
 * The request for one temporary reply. It carries a fresh provider session that no other chat shares, only the lines the
 * owner's device sent, and no view context, brief, memory or tool. Nothing here is read from or written to the database.
 */
export function temporaryRequest(lines: readonly TemporaryLine[], persona: string | undefined): ModelRequest {
  const session = randomUUID() as SessionId;
  return {
    session,
    gear: 'fast',
    isolated: true,
    system: SYSTEM as SystemPrompt,
    prefix: {
      at: 0 as StateVersion,
      session,
      brief: BRIEF as ModelText,
      history: lines.map((line) => `${line.role}: ${line.text}` as ModelText),
    },
    ...(persona ? { personaContext: persona } : {}),
  };
}

async function firstAvailable(backends: readonly ModelBackend[]): Promise<ModelBackend | null> {
  for (const backend of backends) {
    if (await backend.available().catch(() => false)) return backend;
  }
  return null;
}

/**
 * Streams one reply. Failure never leaves a partial answer behind: the device decides what to keep, and the server keeps
 * nothing, so there is no log line, row or summary to clean up when the chat closes.
 */
export async function* temporaryReply(deps: TemporaryDeps, lines: readonly TemporaryLine[], signal: AbortSignal): AsyncIterable<TemporaryEvent> {
  const backend = await firstAvailable(deps.backends());
  if (!backend) {
    yield { ev: 'interrupted', why: 'backend_lost' };
    return;
  }
  deps.busy(true);
  try {
    for await (const event of backend.run(temporaryRequest(lines, deps.persona()), NO_TOOLS, signal)) {
      if (signal.aborted) break;
      if (event.ev === 'foreign_tool') throw new Error('Temporary chat cannot use tools.');
      if (event.ev === 'text') yield { ev: 'text', delta: event.delta };
      if (event.ev === 'end') break;
    }
    yield signal.aborted ? { ev: 'interrupted', why: 'cancelled' } : { ev: 'done' };
  } catch {
    yield { ev: 'interrupted', why: signal.aborted ? 'cancelled' : 'backend_lost' };
  } finally {
    deps.busy(false);
  }
}
