import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type {
  AnyItem,
  BackendId,
  ChangeSet,
  Delta,
  IsoDate,
  Item,
  ItemId,
  ItemVersion,
  LedgerId,
  MemoryCategory,
  Outcome,
  SessionId,
  StateVersion,
} from '@liberty/domain';
import { MEMORY_MAX_CHARS } from '@liberty/domain';
import type { EpochHandoffRecord, LiberPort, ModelText, SaveEpochHandoffInput, SessionHandoffCandidate, UserPort } from '@liberty/engine';
import type { ModelBackend, ModelEvent } from '@liberty/liber';
import {
  createMemoryConsolidator,
  fitMemoryBody,
  type MemoryConsolidatorHandoffEngine,
  normalizeMemoryTopic,
  parseConsolidationPlan,
  parseEpochHandoffSummary,
  shouldConsolidateMemory,
} from '../memory-consolidator';
import { createTurnBroker } from '../runtime/turn-broker';

function makeMemoryItem(
  id: string,
  topic: string,
  body: string,
  opts: { category?: MemoryCategory; pinned?: boolean; supersededBy?: ItemId<'memory'> | null; version?: number } = {},
): Item<'memory'> {
  return {
    id: id as ItemId<'memory'>,
    kind: 'memory',
    spaceId: null,
    lifecycle: 'live',
    version: (opts.version ?? 1) as ItemVersion,
    needsReview: false,
    fields: {
      topic,
      category: opts.category ?? 'project',
      pinned: opts.pinned ?? false,
      confidence: 'stated',
      validFrom: '2026-12-14' as IsoDate,
      supersededBy: opts.supersededBy ?? null,
    },
    body,
  } as unknown as Item<'memory'>;
}

function fakeUserPort(initial: Item<'memory'>[] = []): {
  readonly user: UserPort;
  readonly submitted: ChangeSet[];
  readonly memories: Item<'memory'>[];
} {
  const memories = [...initial];
  const submitted: ChangeSet[] = [];
  const user = {
    async changes(): Promise<Delta> {
      return {
        to: memories.length as StateVersion,
        reset: false,
        upserts: memories.map((v) => ({ e: 'item' as const, v: v as AnyItem })),
        purged: [],
      };
    },
    async submit(cs: ChangeSet): Promise<Outcome> {
      submitted.push(cs);
      for (const op of cs.ops) {
        if (op.op === 'create' && op.kind === 'memory') {
          memories.push(
            makeMemoryItem(op.id, op.fields.topic, op.body, {
              category: op.fields.category,
              pinned: op.fields.pinned,
              supersededBy: op.fields.supersededBy,
            }),
          );
        } else if (op.op === 'patch' && op.kind === 'memory') {
          const idx = memories.findIndex((m) => m.id === op.id);
          if (idx !== -1) {
            const cur = memories[idx]!;
            memories[idx] = makeMemoryItem(cur.id, op.set.topic ?? cur.fields.topic, op.body ?? cur.body, {
              category: op.set.category ?? cur.fields.category,
              pinned: op.set.pinned ?? cur.fields.pinned,
              supersededBy: 'supersededBy' in op.set ? (op.set.supersededBy ?? null) : cur.fields.supersededBy,
              version: cur.version + 1,
            });
          }
        }
      }
      return {
        kind: 'committed',
        receipt: { commandId: cs.commandId, actor: 'user', changes: [], at: (memories.length + 1) as StateVersion, undo: 'available' },
      } as unknown as Outcome;
    },
  } as unknown as UserPort;

  return { user, submitted, memories };
}

describe('memory-consolidator', () => {
  it('replaces regex keyword gates with structural and safety invariants in shouldConsolidateMemory', () => {
    expect(
      shouldConsolidateMemory({
        userText: 'I moved to Manchester and switched clients to quarterly billing.',
        assistantText: 'Noted.',
        label: 'assistant',
        interrupted: false,
        liberTouchedMemory: false,
      }),
    ).toBe(true);

    expect(
      shouldConsolidateMemory({
        userText: 'ok thanks',
        assistantText: 'Welcome.',
        label: 'assistant',
        interrupted: false,
        liberTouchedMemory: false,
      }),
    ).toBe(false);

    expect(
      shouldConsolidateMemory({
        userText: 'I give up, maybe I should just burn it all down today.',
        assistantText: 'Breathe.',
        label: 'assistant',
        interrupted: false,
        liberTouchedMemory: false,
      }),
    ).toBe(false);

    expect(
      shouldConsolidateMemory({
        userText: 'This came from a fetched external email about quarterly billing.',
        assistantText: 'Summary.',
        label: 'external',
        interrupted: false,
        liberTouchedMemory: false,
      }),
    ).toBe(false);

    expect(
      shouldConsolidateMemory({
        userText: 'My pricing model changed to retainers starting next quarter.',
        assistantText: 'Saved.',
        label: 'assistant',
        interrupted: true,
        liberTouchedMemory: false,
      }),
    ).toBe(false);

    expect(
      shouldConsolidateMemory({
        userText: 'My pricing model changed to retainers starting next quarter.',
        assistantText: 'Saved.',
        label: 'assistant',
        interrupted: false,
        liberTouchedMemory: true,
      }),
    ).toBe(false);
  });

  it('normalizes topics, clamps bodies, deduplicates creates into updates, and plans atomic supersede transitions', () => {
    expect(normalizeMemoryTopic('Memory · Zitemaker Pricing')).toBe('Zitemaker Pricing');
    const longText = `${'Dental clinics in Manchester prefer annual retainers with onboarding. '.repeat(14)}`;
    expect(fitMemoryBody(longText).length).toBeLessThanOrEqual(MEMORY_MAX_CHARS);

    const existingPricing = makeMemoryItem('mem-pricing-1', 'Zitemaker Pricing', 'Charges $49/mo flat.', {
      category: 'project',
      pinned: true,
    });
    const existingRhythm = makeMemoryItem('mem-rhythm-1', 'Daily Rhythm', 'Works late at night.', {
      category: 'pattern',
      pinned: false,
    });

    const json = JSON.stringify({
      ops: [
        { action: 'create', topic: 'Memory · zitemaker pricing', category: 'project', pinned: true, body: 'Charges $79/mo retainer.' },
        { action: 'supersede', id: 'mem-rhythm-1', topic: 'Daily Rhythm', category: 'pattern', body: 'Switched to morning deep work before noon.' },
      ],
    });

    const plan = parseConsolidationPlan(json, [existingPricing, existingRhythm]);
    expect(plan.ops).toHaveLength(3);
    expect(plan.ops[0]).toMatchObject({ op: 'patch', id: 'mem-pricing-1', body: 'Charges $79/mo retainer.' });
    expect(plan.ops[1]).toMatchObject({ op: 'create', kind: 'memory', body: 'Switched to morning deep work before noon.' });
    const replacementId = plan.ops[1]!.id;
    expect(plan.ops[2]).toMatchObject({ op: 'patch', id: 'mem-rhythm-1', set: { supersededBy: replacementId } });
  });

  it('consolidates durable facts via LLM backend and skips if Liber already touched memory on the turn', async () => {
    const port = fakeUserPort();
    const backend: ModelBackend = {
      id: 'fake-consolidator' as BackendId,
      trainingFree: true,
      async available() {
        return true;
      },
      async *run(): AsyncIterable<ModelEvent> {
        yield {
          ev: 'text',
          delta: JSON.stringify({
            ops: [{ action: 'create', topic: 'Billing Model', category: 'project', pinned: true, body: 'Moved clients to quarterly billing.' }],
          }),
        };
        yield { ev: 'end' };
      },
    };

    const consolidator = createMemoryConsolidator({
      backends: () => [backend],
      isEnabled: () => true,
      delayMs: 0,
    });

    consolidator.enqueue({
      user: port.user,
      userText: 'I moved to Manchester and switched clients to quarterly billing.',
      assistantText: 'Got it.',
      label: 'assistant',
      interrupted: false,
      liberTouchedMemory: false,
      changedMemoryIds: new Set(),
    });
    await consolidator.flush();

    expect(port.memories).toHaveLength(1);
    expect(port.memories[0]!.fields).toMatchObject({ topic: 'Billing Model', category: 'project', pinned: true });
    expect(port.memories[0]!.body).toBe('Moved clients to quarterly billing.');

    // If changedMemoryIds already names a live memory, consolidator stands down.
    consolidator.enqueue({
      user: port.user,
      userText: 'Updated the billing note manually too.',
      assistantText: 'Sure.',
      label: 'assistant',
      interrupted: false,
      liberTouchedMemory: false,
      changedMemoryIds: new Set([port.memories[0]!.id]),
    });
    await consolidator.flush();
    expect(port.submitted).toHaveLength(1);
    consolidator.dispose();
  });

  it('validates and writes EpochHandoff summaries in background queue while ignoring null candidates or bad JSON', async () => {
    const sessionId = randomUUID() as SessionId;
    const upToLedgerId = randomUUID() as LedgerId;
    const savedRecords: SaveEpochHandoffInput[] = [];
    let currentCandidate: SessionHandoffCandidate | null = {
      sessionId,
      streamKey: 'companion',
      upToLedgerId,
      coveredCount: 4,
      uncoveredChars: 92_000,
      transcript: ['user: Build Stage 2', 'assistant: Let us plan it'],
    };

    let modelOut = JSON.stringify({
      goal: 'Ship Stage 2 Memory',
      decisions: ['Freeze brief KV prefix', 'Replace regex consolidator'],
      constraints: ['No zod in server'],
      activeIds: ['mem-1'],
      openQuestions: ['Which UI filter defaults apply?'],
    });

    const handoffEngine: MemoryConsolidatorHandoffEngine = {
      async sessionHandoffCandidate() {
        return currentCandidate;
      },
      async saveEpochHandoff(input) {
        savedRecords.push(input);
        return {
          id: randomUUID(),
          streamKey: 'companion',
          sessionId: input.sessionId,
          upToLedgerId: input.upToLedgerId,
          coveredCount: 4,
          summary: input.summary,
          summaryText: `os: [Epoch handoff covering 4 earlier messages] goal: ${input.summary.goal}`,
          label: 'assistant',
          createdAt: '2026-12-14T00:00:00Z' as never,
        } satisfies EpochHandoffRecord;
      },
    };

    const backend: ModelBackend = {
      id: 'fake-handoff' as BackendId,
      trainingFree: true,
      async available() {
        return true;
      },
      async *run(): AsyncIterable<ModelEvent> {
        yield { ev: 'text', delta: modelOut };
        yield { ev: 'end' };
      },
    };

    const consolidator = createMemoryConsolidator({
      backends: () => [backend],
      isEnabled: () => false, // Handoffs run regardless of autoMemory toggle
      engine: handoffEngine,
      delayMs: 0,
    });

    consolidator.enqueueHandoff(sessionId);
    await consolidator.flush();
    expect(savedRecords).toHaveLength(1);
    expect(savedRecords[0]!.summary.goal).toBe('Ship Stage 2 Memory');

    // Malformed JSON is skipped safely.
    modelOut = 'not json at all';
    consolidator.enqueueHandoff(sessionId);
    await consolidator.flush();
    expect(savedRecords).toHaveLength(1);

    // Null candidate skips safely.
    currentCandidate = null;
    modelOut = JSON.stringify({ goal: 'Should not save', decisions: [], constraints: [], activeIds: [], openQuestions: [] });
    consolidator.enqueueHandoff(sessionId);
    await consolidator.flush();
    expect(savedRecords).toHaveLength(1);

    expect(parseEpochHandoffSummary('{"goal":""}')).toBeNull();
    consolidator.dispose();
  });

  it('wires vfs.search in TurnBroker to LiberPort.archiveSearch and marks readPrivateData', async () => {
    const searchCalls: Array<{ query: string; limit?: number }> = [];
    const port = {
      vfs: {
        ls: async () => '' as ModelText,
        cat: async () => '' as ModelText,
        rg: async () => '' as ModelText,
        sql: async () => '' as ModelText,
      },
      archiveSearch: async (query: string, opts?: { readonly limit?: number }) => {
        searchCalls.push({ query, limit: opts?.limit });
        return '## Items & Memories\n- [memory] Retainers (mem-1): Annual retainer plan' as ModelText;
      },
    } as unknown as LiberPort;

    const broker = createTurnBroker({ port });
    const out = await broker.call('vfs.search', { query: 'retainers', limit: 5 });
    expect(String(out)).toContain('Annual retainer plan');
    expect(searchCalls).toEqual([{ query: 'retainers', limit: 5 }]);
    expect(broker.readPrivateData).toBe(true);
    await broker.dispose();
  });
});
