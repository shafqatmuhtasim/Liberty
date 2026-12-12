import { describe, expect, it } from 'vitest';
import type { TemporaryEvent } from '@liberty/domain';
import type { ModelBackend, ModelEvent, ModelRequest, ToolHost } from '@liberty/liber';
import { temporaryReply, temporaryRequest } from '../threads/temporary';

const LINES = [
  { role: 'user', text: 'hello' },
  { role: 'assistant', text: 'hi there' },
  { role: 'user', text: 'what now?' },
] as const;

function scripted(events: readonly ModelEvent[]): { backend: ModelBackend; seen: { request?: ModelRequest; tools?: ToolHost } } {
  const seen: { request?: ModelRequest; tools?: ToolHost } = {};
  const backend: ModelBackend = {
    id: 'vps_cloud',
    trainingFree: true,
    available: async () => true,
    async *run(request, tools) {
      seen.request = request;
      seen.tools = tools;
      yield* events;
    },
  };
  return { backend, seen };
}

async function collect(iter: AsyncIterable<TemporaryEvent>): Promise<TemporaryEvent[]> {
  const out: TemporaryEvent[] = [];
  for await (const event of iter) out.push(event);
  return out;
}

const deps = (backend: ModelBackend, busy: boolean[] = []) => ({ backends: () => [backend], persona: () => undefined, busy: (on: boolean) => busy.push(on) });

describe('temporary requests', () => {
  it('carry an isolated, fresh session with only the lines sent and no brief, view or tools', () => {
    const a = temporaryRequest(LINES, undefined);
    const b = temporaryRequest(LINES, undefined);
    expect(a.isolated).toBe(true);
    expect(a.session).not.toBe(b.session);
    expect(a.prefix.history).toEqual(['user: hello', 'assistant: hi there', 'user: what now?']);
    expect(a.viewContext).toBeUndefined();
    expect(a.prefix.at).toBe(0);
  });

  it('stream text, finish once, and tell the capacity guard live chat is running', async () => {
    const { backend, seen } = scripted([{ ev: 'text', delta: 'one ' }, { ev: 'text', delta: 'two' }, { ev: 'end' }]);
    const busy: boolean[] = [];
    const events = await collect(temporaryReply(deps(backend, busy), LINES, new AbortController().signal));
    expect(events).toEqual([{ ev: 'text', delta: 'one ' }, { ev: 'text', delta: 'two' }, { ev: 'done' }]);
    expect(busy).toEqual([true, false]);
    await expect(seen.tools?.call('rg', {}, 'x')).rejects.toThrow(/cannot use tools/);
  });

  it('refuse a backend that reaches for a tool', async () => {
    const { backend } = scripted([{ ev: 'text', delta: 'x' }, { ev: 'foreign_tool', name: 'bash' }]);
    const events = await collect(temporaryReply(deps(backend), LINES, new AbortController().signal));
    expect(events.at(-1)).toEqual({ ev: 'interrupted', why: 'backend_lost' });
  });

  it('report no backend instead of throwing', async () => {
    const { backend } = scripted([]);
    const down = { ...backend, available: async () => false };
    expect(await collect(temporaryReply(deps(down), LINES, new AbortController().signal))).toEqual([{ ev: 'interrupted', why: 'backend_lost' }]);
  });
});
