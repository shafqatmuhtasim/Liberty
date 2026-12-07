import { describe, expect, it } from 'vitest';
import type { IsoDate, LedgerId, StateVersion } from '@liberty/domain';
import { create } from '@liberty/domain';
import { cmd, committed, delta, gmail, ingestCard, itemOf, proposed, useEngine } from './harness';
import type { Harness } from './harness';

const h = useEngine();

/** Every text-bearing table, scanned whole: proof that a forgotten word survives nowhere. */
async function occurrences(h: Harness, needle: string): Promise<string[]> {
  const tables = await h.q<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'");
  const hits: string[] = [];
  for (const { table_name } of tables) {
    const [row] = await h.q<{ n: number }>(`SELECT count(*)::int AS n FROM ${table_name} t WHERE t::text ILIKE $1`, [`%${needle}%`]);
    if (row!.n > 0) hits.push(table_name);
  }
  return hits;
}

describe('forget(ledger) is atomic and anti-resurrection', () => {
  it('erases the row and its echoes, keeps co-mentioned items for review, and leaks nothing', async () => {
    const [{ version: since }] = (await h.q<{ version: number }>('SELECT version::int FROM state_clock')) as [{ version: number }];
    const said = await h.say('Launch deadline is 2026-12-11. Also roast me about Valorant when I slack.');
    const [{ id: saidId }] = (await h.q<{ id: LedgerId }>('SELECT user_ledger_id AS id FROM turns WHERE id = $1', [said.turn])) as [{ id: LedgerId }];
    const port = h.engine.liber(said);

    const launch = create('task', null, { title: 'Launch', state: 'todo', size: 'normal', due: '2026-12-11' as IsoDate, parent: null });
    const launchReceipt = committed(await port.submit({ toolCallId: 'task', stance: 'clear', cites: [], ops: [launch] }));
    const roast = create('roast_kit', null, { lines: ['Valorant again? Really?'] });
    committed(await port.submit({ toolCallId: 'roast', stance: 'clear', cites: [], ops: [roast] }));
    const remember = proposed(await port.submit({ toolCallId: 'rem', stance: 'implied', cites: [], ops: [create('note', null, { title: 'Valorant is the slack signal' })] }));
    const echo = await port.finish({ parts: [{ part: 'text', text: 'Noted: Valorant is your tell.' }], cites: [{ kind: 'ledger', id: saidId }], interrupted: false });
    if (!('id' in echo)) throw new Error('finish failed');

    // A second, clean session reads the row; an in-flight turn on the owning session is still open.
    const readerStream = { stream: 'thread', threadId: crypto.randomUUID(), spaceId: null } as never;
    const reader = h.engine.liber(await h.say('what did I say today?', readerStream));
    expect(await reader.vfs.rg('Valorant', '/diary')).toContain('Valorant');
    const inflight = h.engine.liber(await h.say('anything else?'));

    const report = await h.user.forget({ kind: 'ledger', id: saidId });
    expect(report.alreadyGone).toBe(false);
    expect(new Set(report.erased)).toEqual(new Set([saidId, echo.id]));
    expect(report.needsReview).toEqual([launch.id]);
    const readerSession = (await h.q<{ session_id: string }>('SELECT session_id FROM turns WHERE id = $1', [reader.turn]))[0]!.session_id;
    expect(report.cutSessions).toEqual(expect.arrayContaining([said.session, readerSession]));

    // Co-mentioned deadline survives, flagged, with its receipt scrubbed and undo gone.
    expect(await itemOf(h, launch.id)).toMatchObject({ needsReview: true, fields: { title: 'Launch', due: '2026-12-11' } });
    const [log] = await h.q<{ undo_state: string; entries: { before: unknown; after: unknown }[] }>('SELECT undo_state, entries FROM command_log WHERE command_id = $1', [launchReceipt.commandId]);
    expect(log).toMatchObject({ undo_state: 'scrubbed', entries: [{ before: null, after: null }] });
    expect(await h.user.undo(launchReceipt.commandId, cmd())).toEqual({ kind: 'rejected', rejection: { why: 'undo_unavailable' } });

    // Disposable children are gone; tombstones are contentless.
    expect(await h.q('SELECT 1 FROM items WHERE id = $1', [roast.id])).toHaveLength(0);
    expect(await h.q('SELECT 1 FROM proposals WHERE id = $1', [remember.id])).toHaveLength(0);
    expect(await h.q('SELECT 1 FROM ledger_active WHERE id = ANY($1::uuid[])', [report.erased])).toHaveLength(0);
    const tombs = await h.q<Record<string, unknown>>('SELECT * FROM ledger_tombstone WHERE id = ANY($1::uuid[])', [report.erased]);
    expect(tombs).toHaveLength(2);
    expect(Object.keys(tombs[0]!).sort()).toEqual(['id', 'reason', 'tombstoned_at']);
    expect(await occurrences(h, 'valorant')).toEqual([]);

    // Cut sessions: the in-flight turn cannot land, and a model cannot cite the forgotten row.
    expect(await inflight.finish({ parts: [{ part: 'text', text: 'late reply' }], cites: [], interrupted: false })).toEqual({ why: 'session_cut' });
    const next = h.engine.liber(await h.say('new session'));
    expect(await next.submit({ toolCallId: 'x', stance: 'clear', cites: [{ kind: 'ledger', id: saidId }], ops: [create('note', null, { title: 'resurrected' })] })).toEqual({
      kind: 'rejected',
      rejection: { why: 'source_forgotten' },
    });

    // Sync carries ids only: purges for the rows, an upsert for the flagged item, zero forgotten text.
    const d = await h.user.changes(since as StateVersion);
    expect(d.reset).toBe(false);
    expect(d.purged).toEqual(expect.arrayContaining([{ e: 'ledger', id: saidId }, { e: 'ledger', id: echo.id }, { e: 'item', id: roast.id }, { e: 'proposal', id: remember.id }]));
    expect(d.upserts).toEqual(expect.arrayContaining([expect.objectContaining({ e: 'item', v: expect.objectContaining({ id: launch.id, needsReview: true }) })]));
    expect(JSON.stringify(d).toLowerCase()).not.toContain('valorant');

    expect(await h.user.forget({ kind: 'ledger', id: saidId })).toMatchObject({ alreadyGone: true, erased: [] });
    await h.user.resolveReview(launch.id, 'keep');
    expect((await itemOf(h, launch.id)).needsReview).toBe(false);
  });

  it('blocks a writer that bypasses forget() with ON DELETE RESTRICT', async () => {
    const t = await h.say('a row with a child');
    const [{ id }] = (await h.q<{ id: string }>('SELECT user_ledger_id AS id FROM turns WHERE id = $1', [t.turn])) as [{ id: string }];
    await h.q("INSERT INTO derives (child_kind, child_id, root_ledger_id) VALUES ('item', gen_random_uuid(), $1)", [id]);
    await expect(h.q('DELETE FROM ledger_active WHERE id = $1', [id])).rejects.toThrow(/foreign key/);
  });
});

describe('forget(card) suppresses re-import', () => {
  it('deletes raw + card + every row derived from it, and the card never comes back', async () => {
    const card = await ingestCard(h, 'zebra-1', 'the zebra password is 1234');
    const stream = { stream: 'thread', threadId: crypto.randomUUID(), spaceId: null } as never;
    await h.user.pullCard(stream, card);
    const port = h.engine.liber(await h.say('summarize it', stream));
    const echo = await port.finish({ parts: [{ part: 'text', text: 'It says the zebra password is 1234.' }], cites: [], interrupted: false });
    expect(echo).toMatchObject({ label: 'external' });

    const report = await h.user.forget({ kind: 'card', id: card });
    expect(report.erased).toHaveLength(2);
    expect(await h.q('SELECT 1 FROM mirror_cards WHERE id = $1', [card])).toHaveLength(0);
    expect(await h.q('SELECT 1 FROM mirror_raw WHERE card_id = $1', [card])).toHaveLength(0);
    expect(await h.q('SELECT 1 FROM mirror_suppressions')).toHaveLength(1);
    const [{ opaque_key }] = (await h.q<{ opaque_key: string }>('SELECT opaque_key FROM mirror_suppressions')) as [{ opaque_key: string }];
    expect(opaque_key).not.toContain('zebra');
    expect(await occurrences(h, 'zebra')).toEqual([]);

    const resynced = await h.engine.connector(gmail).ingest([delta('zebra-1', 'the zebra password is 1234', { revision: '2' })], 'c-2');
    expect(resynced.size).toBe(0);
    expect(await h.q("SELECT 1 FROM mirror_cards WHERE external_id = 'zebra-1'")).toHaveLength(0);
    expect(await h.engine.connector(gmail).cursor()).toBe('c-2');
    expect(await h.user.forget({ kind: 'card', id: card })).toMatchObject({ alreadyGone: true });
  });
});
