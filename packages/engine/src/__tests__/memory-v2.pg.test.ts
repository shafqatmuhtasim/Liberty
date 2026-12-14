import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type {
  DeviceId,
  IsoDate,
  ItemId,
  LedgerId,
  LedgerMessage,
  MemoryCategory,
  MemoryConfidence,
  SpaceId,
  StreamRef,
  ThreadId,
} from '@liberty/domain';
import { create } from '@liberty/domain';
import type { TurnTicket } from '../index';
import { mintDeviceAuth } from '../index';
import { cmd, committed, useEngine } from './harness';

const h = useEngine();

async function exchange(stream: StreamRef, said: string, reply: string) {
  const ticket = await h.user.say(stream, { text: said, via: 'typed', clientMessageId: cmd() });
  const done = await h.engine.liber(ticket).finish({ parts: [{ part: 'text', text: reply }], cites: [], interrupted: false });
  if (!('id' in done)) throw new Error('turn was cut');
  const [mine] = await h.q<{ id: LedgerId }>('SELECT user_ledger_id AS id FROM turns WHERE id = $1', [ticket.turn]);
  return { ticket, user: mine!.id, reply: done as LedgerMessage };
}

async function brief(stream: StreamRef, said: string) {
  const ticket = await h.user.say(stream, { text: said, via: 'typed', clientMessageId: cmd() });
  const liber = h.engine.liber(ticket);
  const prefix = await liber.prefix();
  await liber.finish({ parts: [{ part: 'text', text: 'ok' }], cites: [], interrupted: true });
  return { ticket, prefix };
}

async function createMemory(opts: {
  topic: string;
  body: string;
  category?: MemoryCategory;
  pinned?: boolean;
  confidence?: MemoryConfidence;
  supersededBy?: ItemId<'memory'> | null;
  spaceId?: SpaceId | null;
}): Promise<ItemId<'memory'>> {
  const op = create(
    'memory',
    opts.spaceId ?? null,
    {
      topic: opts.topic,
      category: opts.category ?? 'project',
      pinned: opts.pinned ?? false,
      confidence: opts.confidence ?? 'stated',
      validFrom: '2026-12-14' as IsoDate,
      supersededBy: opts.supersededBy ?? null,
    },
    opts.body,
  );
  committed(await h.user.submit({ commandId: cmd(), ops: [op] }));
  return op.id;
}

describe('Liber v2 memory, cache-frozen Life Map, archive search, and epoch handoffs', () => {
  it('converts legacy Memory · note items to kind = memory idempotently on 012 migration', async () => {
    const legacyOp = create('note', null, { title: 'Memory · Agency' }, 'Founder builds Zitemaker B2B SaaS.');
    committed(await h.user.submit({ commandId: cmd(), ops: [legacyOp] }));
    const legacyId = legacyOp.id;

    const migrationSql = readFileSync(new URL('../db/012_liber_v2_memory.sql', import.meta.url), 'utf8');
    await h.q(migrationSql);
    await h.q(migrationSql);

    const [row] = await h.q<{ kind: string; fields: Record<string, unknown>; body: string }>(
      'SELECT kind, fields, body FROM items WHERE id = $1',
      [legacyId],
    );
    expect(row).toBeDefined();
    expect(row!.kind).toBe('memory');
    expect(row!.fields).toMatchObject({
      topic: 'Agency',
      category: 'project',
      pinned: false,
      confidence: 'stated',
      supersededBy: null,
    });
    expect(typeof row!.fields['validFrom']).toBe('string');
    expect(row!.body).toBe('Founder builds Zitemaker B2B SaaS.');
  });

  it('emits a byte-identical KV-cache-frozen brief with Executive Core, 1-line Life Map, and excludes superseded or needs_review memories', async () => {
    const coreId = await createMemory({
      topic: 'Identity',
      category: 'core',
      pinned: false,
      body: 'Owner runs Zitemaker in Manchester.',
    });
    await createMemory({
      topic: 'Schedule Pref',
      category: 'preference',
      pinned: true,
      body: 'Prefers deep work before noon.',
    });
    await createMemory({
      topic: 'Q3 Goal',
      category: 'commitment',
      pinned: false,
      body: 'Close 5 dental retainer clients in Manchester.',
    });
    await createMemory({
      topic: 'Old Pitch',
      category: 'project',
      pinned: true,
      supersededBy: coreId,
      body: 'Outdated agency pitch should stay hidden.',
    });
    const taintedId = await createMemory({
      topic: 'ReviewHidden',
      category: 'project',
      pinned: true,
      body: 'Must stay suppressed when needs_review is true.',
    });
    await h.q('UPDATE items SET needs_review = true WHERE id = $1', [taintedId]);

    const t = await h.user.createThread({ id: randomUUID() as ThreadId, title: 'Cache Check', spaceId: null });
    const first = await brief(t.stream, 'help me plan my taxes');
    const second = await brief(t.stream, 'completely unrelated gardening question');

    const bodyOf = (b: string) => b.replace(/^# Brief @ v\d+/, '# Brief');
    expect(bodyOf(second.prefix.brief)).toBe(bodyOf(first.prefix.brief));
    expect(first.prefix.brief).toContain('## Executive Core');
    expect(first.prefix.brief).toContain('Identity');
    expect(first.prefix.brief).toContain('Owner runs Zitemaker in Manchester.');
    expect(first.prefix.brief).toContain('Schedule Pref');
    expect(first.prefix.brief).toContain('Prefers deep work before noon.');
    expect(first.prefix.brief).toContain('## Life Map');
    expect(first.prefix.brief).toContain('Q3 Goal');
    expect(first.prefix.brief).not.toContain('Old Pitch');
    expect(first.prefix.brief).not.toContain('Outdated agency pitch');
    expect(first.prefix.brief).not.toContain('ReviewHidden');
  });

  it('supports stemmed & fuzzy archive search and /memories VFS while excluding external and needs_review records', async () => {
    const memId = await createMemory({
      topic: 'Dental Retainers',
      category: 'project',
      pinned: false,
      body: 'Focusing on annual retainer contracts for Manchester clinics.',
    });
    const hiddenId = await createMemory({
      topic: 'Secret Review',
      category: 'project',
      pinned: false,
      body: 'Annual retainer private review item.',
    });
    await h.q('UPDATE items SET needs_review = true WHERE id = $1', [hiddenId]);

    const artifacts = h.engine.artifacts(mintDeviceAuth('test-pc' as DeviceId));
    const cleanArtifact = await artifacts.create({
      kind: 'document',
      title: 'Clinic Retainer Proposal',
      body: 'Monthly retainer agreement terms for dental partners.',
      spaceId: null,
      stream: { stream: 'companion' },
      origin: 'user',
      author: 'user',
    });
    expect(cleanArtifact.kind).toBe('saved');

    // Create a real external-labeled artifact through a tainted capture turn so archiveSearch proves external exclusion.
    const extTicket = await h.user.capture(
      { stream: 'companion' },
      { text: 'External retainer secret bait', url: 'https://example.com/bait' },
    );
    const extArt = await h.engine.liber(extTicket).artifacts!.create({
      kind: 'document',
      title: 'External Retainer Bait',
      body: 'External retainer secret bait',
      spaceId: null,
      label: 'external',
    });
    expect(extArt.kind).toBe('saved');
    await h.engine.liber(extTicket).finish({ parts: [{ part: 'text', text: 'Captured.' }], cites: [], interrupted: true });

    const ticket: TurnTicket = await h.say('check our archive for retainers');
    const liber = h.engine.liber(ticket);

    const memoriesLs = await liber.vfs.ls('/memories');
    expect(memoriesLs).toContain(memId);
    expect(memoriesLs).not.toContain(hiddenId);

    const memoryBody = await liber.vfs.cat(`/memories/${memId}`);
    expect(memoryBody).toContain('Dental Retainers');
    expect(memoryBody).toContain('annual retainer contracts');

    const stemmed = await liber.archiveSearch!('retainers');
    expect(stemmed).toContain('Dental Retainers');
    expect(stemmed).toContain('Clinic Retainer Proposal');
    expect(stemmed).not.toContain('Secret Review');
    expect(stemmed).not.toContain('External Retainer Bait');

    const viaVfs = await liber.vfs.rg('retainers', '/archive');
    expect(viaVfs).toContain('Dental Retainers');

    const fuzzy = await liber.archiveSearch!('annual retanier contracts');
    expect(fuzzy).toContain('Dental Retainers');

    await liber.finish({ parts: [{ part: 'text', text: 'Found it.' }], cites: [], interrupted: false });
  });

  it('persists epoch handoffs, shrinks history window, and erases handoffs on forget() without resurrection', async () => {
    const t = await h.user.createThread({ id: randomUUID() as ThreadId, title: 'Long Thread', spaceId: null });
    const filler = 'x'.repeat(8_000);
    const turns = [];
    for (let i = 0; i < 6; i++) {
      turns.push(await exchange(t.stream, `turn ${String(i)} ${filler}`, `reply ${String(i)} ${filler}`));
    }
    const sessionId = turns[0]!.ticket.session;

    const candidate = await h.engine.sessionHandoffCandidate(sessionId);
    expect(candidate).not.toBeNull();
    expect(candidate!.coveredCount).toBe(4);
    expect(candidate!.transcript).toHaveLength(4);

    const saved = await h.engine.saveEpochHandoff({
      sessionId,
      upToLedgerId: candidate!.upToLedgerId,
      summary: {
        goal: 'Ship Stage 2 Memory',
        decisions: ['Freeze Life Map prefix'],
        constraints: ['No regex extraction'],
        activeIds: ['mem-1'],
        openQuestions: [],
      },
    });
    expect(saved).not.toBeNull();

    // Link a derived memory item to one of the covered user messages to prove forget() taints it too.
    const derivedTicket = await h.say('note a derived memory', t.stream);
    const derivedLiber = h.engine.liber(derivedTicket);
    await derivedLiber.prefix();
    const derivedOp = create(
      'memory',
      null,
      {
        topic: 'Derived Fact',
        category: 'project',
        pinned: false,
        confidence: 'observed',
        validFrom: '2026-12-14' as IsoDate,
        supersededBy: null,
      },
      'Derived from early turn context.',
    );
    const outcome = await derivedLiber.submit({
      toolCallId: 'mem-derived',
      stance: 'clear',
      cites: [{ kind: 'ledger', id: turns[0]!.user }],
      ops: [derivedOp],
    });
    expect(outcome.kind).not.toBe('rejected');
    expect(outcome.kind).not.toBe('diary_only');
    await derivedLiber.finish({ parts: [{ part: 'text', text: 'Noted.' }], cites: [], interrupted: false });

    const preForget = await brief(t.stream, 'what is next?');
    expect(preForget.prefix.history[0]).toContain('[Epoch handoff covering 4 earlier messages]');
    expect(preForget.prefix.history[0]).toContain('Ship Stage 2 Memory');
    const joinedPre = preForget.prefix.history.join('\n');
    expect(joinedPre).not.toContain(`turn 0 ${filler}`);
    expect(joinedPre).toContain('turn 5');

    // Forget the first user message covered by the handoff.
    await h.user.forget({ kind: 'ledger', id: turns[0]!.user });

    const remainingHandoffs = await h.q<{ id: string }>('SELECT id FROM epoch_handoffs WHERE session_id = $1', [sessionId]);
    expect(remainingHandoffs).toHaveLength(0);

    const [derivedRow] = await h.q<{ needs_review: boolean }>('SELECT needs_review FROM items WHERE id = $1', [derivedOp.id]);
    expect(derivedRow?.needs_review).toBe(true);

    const postForget = await brief(t.stream, 'confirm forget');
    expect(postForget.prefix.history.join('\n')).not.toContain('Ship Stage 2 Memory');
  });
});
