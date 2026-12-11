import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AnyItem, AnyOp, BackendId, ChangeSet, Delta, Item, ItemId, ItemVersion, Outcome, StateVersion } from '@liberty/domain';
import { MEMORY_MAX_CHARS } from '@liberty/domain';
import type { UserPort } from '@liberty/engine';
import type { ModelBackend, ModelEvent } from '@liberty/liber';
import {
  createMemoryExtractor,
  fitMemoryBody,
  normalizeMemoryTopic,
  parseMemoryExtractorOutput,
  shouldExtractMemory,
} from '../memory-extractor';
import { createSettingsStore } from '../settings';

function makeMemoryNote(id: string, title: string, body: string, version = 1): Item<'note'> {
  return {
    id: id as ItemId<'note'>,
    kind: 'note',
    spaceId: null,
    lifecycle: 'live',
    version: version as ItemVersion,
    needsReview: false,
    fields: { title },
    body,
  } as unknown as Item<'note'>;
}

function fakeUserPort(initial: Item<'note'>[] = []): {
  readonly user: UserPort;
  readonly submitted: ChangeSet[];
  readonly notes: Item<'note'>[];
} {
  const notes = [...initial];
  const submitted: ChangeSet[] = [];
  const user = {
    async changes(): Promise<Delta> {
      return {
        to: notes.length as StateVersion,
        reset: false,
        upserts: notes.map((v) => ({ e: 'item' as const, v: v as AnyItem })),
        purged: [],
      };
    },
    async submit(cs: ChangeSet): Promise<Outcome> {
      submitted.push(cs);
      for (const op of cs.ops) {
        if (op.op === 'create' && op.kind === 'note') {
          notes.push(makeMemoryNote(op.id, op.fields.title, op.body));
        } else if (op.op === 'patch' && op.kind === 'note') {
          const idx = notes.findIndex((n) => n.id === op.id);
          if (idx !== -1) {
            const cur = notes[idx]!;
            notes[idx] = makeMemoryNote(
              cur.id,
              op.set.title ?? cur.fields.title,
              op.body ?? cur.body,
              cur.version + 1,
            );
          }
        }
      }
      return {
        kind: 'committed',
        receipt: {
          commandId: cs.commandId,
          actor: 'user',
          changes: [{ itemId: cs.ops[0].id, kind: cs.ops[0].kind, op: cs.ops[0].op, changes: [] }],
          at: notes.length as StateVersion,
          undo: 'available',
        },
      };
    },
  } as unknown as UserPort;
  return { user, submitted, notes };
}

function fakeBackend(reply: string | ((signal: AbortSignal, callIndex: number) => Promise<string>)): {
  readonly backend: ModelBackend;
  readonly calls: () => number;
} {
  let count = 0;
  const backend: ModelBackend = {
    id: 'test-llm' as BackendId,
    trainingFree: true,
    async available() {
      return true;
    },
    async *run(_req, _tools, signal): AsyncIterable<ModelEvent> {
      count += 1;
      const idx = count;
      const text = typeof reply === 'function' ? await reply(signal, idx) : reply;
      if (signal.aborted) throw new Error('aborted');
      yield { ev: 'text', delta: text };
      yield { ev: 'end' };
    },
  };
  return { backend, calls: () => count };
}

describe('memory-extractor pure helpers', () => {
  it('filters out short chatter, vents, tainted sessions, and already-saved turns', () => {
    const base = { assistantText: 'Got it.', label: 'user' as const, interrupted: false, liberTouchedMemory: false };

    expect(shouldExtractMemory({ ...base, userText: 'ok' })).toBe(false);
    expect(shouldExtractMemory({ ...base, userText: 'mark that done' })).toBe(false);
    expect(shouldExtractMemory({ ...base, userText: 'Show me all tasks in Zitemaker' })).toBe(false);
    expect(shouldExtractMemory({ ...base, userText: 'I just want to quit everything and burn it all down' })).toBe(false);
    expect(shouldExtractMemory({ ...base, label: 'external', userText: 'Remember my name is Radif and I run Zitemaker' })).toBe(false);
    expect(shouldExtractMemory({ ...base, interrupted: true, userText: 'My name is Radif' })).toBe(false);
    expect(shouldExtractMemory({ ...base, liberTouchedMemory: true, userText: 'My name is Radif' })).toBe(false);

    expect(shouldExtractMemory({ ...base, userText: 'My name is Radif' })).toBe(true);
    expect(shouldExtractMemory({ ...base, userText: 'I live in Dhaka, UTC+6' })).toBe(true);
    expect(shouldExtractMemory({ ...base, userText: 'Remember I hate morning calls before noon' })).toBe(true);
    expect(
      shouldExtractMemory({
        ...base,
        userText: 'I run an AI web dev agency called Zitemaker and our standard site package is $3k to $8k.',
      }),
    ).toBe(true);
  });

  it('normalizes topics without double prefixing and fits bodies within MEMORY_MAX_CHARS', () => {
    expect(normalizeMemoryTopic('Memory · Agency')).toBe('Agency');
    expect(normalizeMemoryTopic('memory:   Sleep   schedule ')).toBe('Sleep schedule');
    expect(normalizeMemoryTopic('Memory - Off-limits')).toBe('Off-limits');
    expect(normalizeMemoryTopic('   ')).toBe('');

    const huge = `${'Builds fast web apps for founders. '.repeat(25)}`;
    const fitted = fitMemoryBody(huge);
    expect(fitted.length).toBeLessThanOrEqual(MEMORY_MAX_CHARS);
    expect(fitted.endsWith('.')).toBe(true);
  });

  it('parses fenced JSON, deduplicates existing topics into updates, and ignores invalid output', () => {
    const existing = [makeMemoryNote('00000000-0000-4000-8000-000000000001', 'Memory · Agency', 'Runs Zitemaker.')];

    const fenced = '```json\n{"ops":[{"action":"create","topic":"Memory · agency","body":"Runs Zitemaker, an AI web dev agency charging $3k-$8k."},{"action":"create","topic":"Schedule","body":"Best focus hours are 9pm to 2am UTC+6."}]}\n```';
    const plan = parseMemoryExtractorOutput(fenced, existing);
    expect(plan.ops).toHaveLength(2);

    const first = plan.ops[0] as Extract<AnyOp, { op: 'patch'; kind: 'note' }>;
    expect(first.op).toBe('patch');
    expect(first.id).toBe(existing[0]!.id);
    expect(first.body).toBe('Runs Zitemaker, an AI web dev agency charging $3k-$8k.');

    const second = plan.ops[1] as Extract<AnyOp, { op: 'create'; kind: 'note' }>;
    expect(second.op).toBe('create');
    expect(second.spaceId).toBeNull();
    expect(second.fields.title).toBe('Memory · Schedule');

    // Identical update produces zero ops.
    expect(
      parseMemoryExtractorOutput(
        JSON.stringify({ ops: [{ action: 'update', id: existing[0]!.id, topic: 'Agency', body: 'Runs Zitemaker.' }] }),
        existing,
      ).ops,
    ).toHaveLength(0);

    // Invalid JSON never throws.
    expect(parseMemoryExtractorOutput('not json at all', existing).ops).toHaveLength(0);
    expect(parseMemoryExtractorOutput('{"ops":[]}', existing).ops).toHaveLength(0);
  });
});

describe('createMemoryExtractor orchestration & settings', () => {
  it('saves extracted memories in the background and notifies onSaved', async () => {
    const { user, notes } = fakeUserPort();
    const onSaved = vi.fn();
    const { backend, calls } = fakeBackend(
      JSON.stringify({
        ops: [{ action: 'create', topic: 'Agency', body: 'Runs Zitemaker, an AI web dev agency.' }],
      }),
    );

    const extractor = createMemoryExtractor({
      backends: () => [backend],
      isEnabled: () => true,
      onSaved,
      delayMs: 0,
    });

    extractor.enqueue({
      user,
      userText: 'I run an AI web dev agency called Zitemaker.',
      assistantText: 'Got it, noted.',
      label: 'user',
      interrupted: false,
      liberTouchedMemory: false,
      changedNoteIds: new Set(),
    });
    await extractor.flush();

    expect(calls()).toBe(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.fields.title).toBe('Memory · Agency');
    expect(notes[0]!.body).toBe('Runs Zitemaker, an AI web dev agency.');
  });

  it('stands down when Liber already patched an existing Memory note or when autoMemory is disabled', async () => {
    const existing = makeMemoryNote('00000000-0000-4000-8000-000000000010', 'Memory · Profile', 'Lives in Dhaka.');
    const { user } = fakeUserPort([existing]);
    const { backend, calls } = fakeBackend(JSON.stringify({ ops: [{ action: 'create', topic: 'Other', body: 'Should not run.' }] }));

    let enabled = true;
    const extractor = createMemoryExtractor({
      backends: () => [backend],
      isEnabled: () => enabled,
      delayMs: 0,
    });

    // Liber already patched the existing memory note's body on this turn.
    extractor.enqueue({
      user,
      userText: 'I moved my sleep time to 1am every night.',
      assistantText: 'Updated your profile memory.',
      label: 'user',
      interrupted: false,
      liberTouchedMemory: false,
      changedNoteIds: new Set([existing.id]),
    });
    await extractor.flush();
    expect(calls()).toBe(0);

    // Disabled toggle skips extraction completely.
    enabled = false;
    extractor.enqueue({
      user,
      userText: 'My name is Radif and I prefer direct replies.',
      assistantText: 'Sure thing.',
      label: 'user',
      interrupted: false,
      liberTouchedMemory: false,
      changedNoteIds: new Set(),
    });
    await extractor.flush();
    expect(calls()).toBe(0);
  });

  it('yields immediately when a live turn starts and retries cleanly afterward', async () => {
    const { user, notes } = fakeUserPort();
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const startedPromise = new Promise<void>((r) => (firstStarted = r));

    const { backend, calls } = fakeBackend(async (signal, callIndex) => {
      if (callIndex === 1) {
        firstStarted();
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return JSON.stringify({ ops: [] });
      }
      return JSON.stringify({
        ops: [{ action: 'create', topic: 'Timezone', body: 'Lives in Dhaka (UTC+6).' }],
      });
    });

    const extractor = createMemoryExtractor({
      backends: () => [backend],
      isEnabled: () => true,
      delayMs: 5,
    });

    extractor.enqueue({
      user,
      userText: 'I live in Dhaka, UTC+6.',
      assistantText: 'Noted.',
      label: 'user',
      interrupted: false,
      liberTouchedMemory: false,
      changedNoteIds: new Set(),
    });

    await startedPromise;
    // User starts a new live turn — extractor aborts immediately instead of blocking the worker.
    extractor.markLiveTurnActive(true);
    releaseFirst();
    await new Promise((r) => setTimeout(r, 20));
    expect(notes).toHaveLength(0);

    // Live turn ends — extractor retries and saves the memory.
    extractor.markLiveTurnActive(false);
    await extractor.flush();
    expect(calls()).toBe(2);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.fields.title).toBe('Memory · Timezone');
  });

  it('persists persona.autoMemory in SettingsStore and defaults legacy settings files to true', () => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-settings-mem-'));
    const filePath = join(dir, 'settings.json');
    // Simulate a pre-upgrade settings.json on disk with no `autoMemory` field.
    writeFileSync(filePath, JSON.stringify({ persona: { preset: 'cofounder', userProfile: 'Founder' } }), 'utf8');

    const store = createSettingsStore({ filePath, env: {} });
    expect(store.get().persona.autoMemory).toBe(true);
    expect(store.publicView().persona.autoMemory).toBe(true);

    const updated = store.updateSettings({ persona: { autoMemory: false } });
    expect(updated.persona.autoMemory).toBe(false);
    expect(store.get().persona.userProfile).toBe('Founder');

    const reloaded = createSettingsStore({ filePath, env: {} });
    expect(reloaded.get().persona.autoMemory).toBe(false);
  });
});
