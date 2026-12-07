import { describe, expect, it } from 'vitest';
import type { AnyOp, IsoDate, Item, ItemId } from '@liberty/domain';
import { create, edit } from '@liberty/domain';
import { cmd, committed, itemOf, proposed, useEngine } from './harness';

const h = useEngine();

const newTask = (title: string, extra: Partial<{ due: IsoDate | null; state: 'todo' | 'doing' | 'done' | 'dropped' }> = {}) =>
  create('task', null, { title, state: 'todo', size: 'normal', due: null, parent: null, ...extra });

async function makeTask(title: string): Promise<Item<'task'>> {
  const op = newTask(title);
  committed(await h.user.submit({ commandId: cmd(), ops: [op] }));
  return (await itemOf(h, op.id)) as Item<'task'>;
}

describe('state_clock serializes every write', () => {
  it('gives concurrent commits distinct, gap-free versions equal to commit order', async () => {
    const [before] = await h.q<{ version: number }>('SELECT version::int FROM state_clock');
    const outcomes = await Promise.all(Array.from({ length: 24 }, (_, i) => h.user.submit({ commandId: cmd(), ops: [newTask(`t${i}`)] })));
    const versions = outcomes.map((o) => committed(o).at as number).sort((a, b) => a - b);
    expect(versions).toEqual(Array.from({ length: 24 }, (_, i) => before!.version + 1 + i));
    const [after] = await h.q<{ version: number }>('SELECT version::int FROM state_clock');
    expect(after!.version).toBe(before!.version + 24);
    const feed = await h.q<{ version: number }>("SELECT DISTINCT version::int FROM change_feed WHERE entity = 'receipt' AND version > $1", [before!.version]);
    expect(feed).toHaveLength(24);
  });

  it('replays a commandId: same receipt, no second row, clock unmoved', async () => {
    const set = { commandId: cmd(), ops: [newTask('idempotent')] as [AnyOp] };
    const first = committed(await h.user.submit(set));
    const [clock] = await h.q<{ version: number }>('SELECT version::int FROM state_clock');
    const again = committed(await h.user.submit(set));
    expect(again).toEqual(first);
    expect(await h.q('SELECT 1 FROM command_log WHERE command_id = $1', [set.commandId])).toHaveLength(1);
    expect(await h.q('SELECT 1 FROM items WHERE id = $1', [set.ops[0].id])).toHaveLength(1);
    expect((await h.q<{ version: number }>('SELECT version::int FROM state_clock'))[0]!.version).toBe(clock!.version);
  });
});

describe('field-level CAS', () => {
  it('merges disjoint offline edits made from the same stale snapshot', async () => {
    const seen = await makeTask('Ship plugin');
    committed(await h.user.submit({ commandId: cmd(), ops: [edit(seen, { state: 'doing' })] }));
    committed(await h.user.submit({ commandId: cmd(), ops: [edit(seen, { due: '2026-12-11' as IsoDate })] }));
    const now = await itemOf(h, seen.id);
    expect(now.fields).toMatchObject({ title: 'Ship plugin', state: 'doing', due: '2026-12-11' });
    expect(now.version).toBe(3);
  });

  it('turns a true collision into a conflict proposal instead of last-write-wins', async () => {
    const seen = await makeTask('Draft');
    committed(await h.user.submit({ commandId: cmd(), ops: [edit(seen, { title: 'Phone title' })] }));
    const p = proposed(await h.user.submit({ commandId: cmd(), ops: [edit(seen, { title: 'Laptop title' })] }));
    expect(p.reason).toBe('conflict');
    expect(p.preview[0].changes).toEqual([expect.objectContaining({ field: 'title', before: 'Phone title', after: 'Laptop title' })]);
    expect((await itemOf(h, seen.id)).fields).toMatchObject({ title: 'Phone title' });

    const accepted = committed(await h.user.decide(p.id, { accept: true }));
    expect(accepted.actor).toBe('user');
    expect((await itemOf(h, seen.id)).fields).toMatchObject({ title: 'Laptop title' });
    expect(await h.user.decide(p.id, { accept: true })).toEqual({ kind: 'committed', receipt: accepted });
  });

  it('treats a stale edit that already matches the target as merged', async () => {
    const seen = await makeTask('Same');
    committed(await h.user.submit({ commandId: cmd(), ops: [edit(seen, { state: 'done' })] }));
    expect((await h.user.submit({ commandId: cmd(), ops: [edit(seen, { state: 'done' })] })).kind).toBe('committed');
  });

  it('validates the merged post-state and rejects patches to append-only kinds', async () => {
    const seen = await makeTask('Valid');
    const bad = await h.user.submit({ commandId: cmd(), ops: [edit(seen, { state: 'flying' as 'done' })] });
    expect(bad).toMatchObject({ kind: 'rejected', rejection: { why: 'invalid' } });

    const log = create('habit_log', null, { habit: seen.id as unknown as ItemId<'habit'>, on: '2026-12-08' as IsoDate, result: 'done' });
    committed(await h.user.submit({ commandId: cmd(), ops: [log] }));
    const patch = { op: 'patch', kind: 'habit_log', id: log.id, set: { result: 'slipped' }, base: { version: 1, preimage: { result: 'done' } } } as unknown as AnyOp;
    expect(await h.user.submit({ commandId: cmd(), ops: [patch] })).toMatchObject({ kind: 'rejected', rejection: { why: 'invalid', issues: [expect.stringContaining('append-only')] } });
  });

  it('is atomic: one invalid op rolls back the whole set', async () => {
    const good = newTask('would-be');
    const bad = create('task', null, { title: 'x', state: 'nope' as 'todo', size: 'normal', due: null, parent: null });
    expect((await h.user.submit({ commandId: cmd(), ops: [good, bad] })).kind).toBe('rejected');
    expect(await h.q('SELECT 1 FROM items WHERE id = $1', [good.id])).toHaveLength(0);
  });
});

describe('CAS undo', () => {
  it('undoes a whole command once; the undo id is idempotent', async () => {
    const a = newTask('undo a');
    const b = newTask('undo b');
    const target = committed(await h.user.submit({ commandId: cmd(), ops: [a, b] }));
    const undoId = cmd();
    const r = committed(await h.user.undo(target.commandId, undoId));
    expect(r.changes.map((c) => c.op)).toEqual(['archive', 'archive']);
    expect((await itemOf(h, a.id)).lifecycle).toBe('archived');
    expect(await h.user.undo(target.commandId, undoId)).toEqual({ kind: 'committed', receipt: r });
    expect(await h.user.undo(target.commandId, cmd())).toEqual({ kind: 'rejected', rejection: { why: 'undo_unavailable' } });
    const [log] = await h.q<{ undo_state: string }>('SELECT undo_state FROM command_log WHERE command_id = $1', [target.commandId]);
    expect(log!.undo_state).toBe('undone');
  });

  it('undoes one item of a command and leaves the rest', async () => {
    const a = await makeTask('per-item a');
    const b = await makeTask('per-item b');
    const target = committed(await h.user.submit({ commandId: cmd(), ops: [edit(a, { state: 'done' }), edit(b, { state: 'done' })] }));
    committed(await h.user.undo(target.commandId, cmd(), a.id));
    expect((await itemOf(h, a.id)).fields).toMatchObject({ state: 'todo' });
    expect((await itemOf(h, b.id)).fields).toMatchObject({ state: 'done' });
    expect((await h.q<{ undo_state: string }>('SELECT undo_state FROM command_log WHERE command_id = $1', [target.commandId]))[0]!.undo_state).toBe('available');
    committed(await h.user.undo(target.commandId, cmd(), b.id));
    expect((await h.q<{ undo_state: string }>('SELECT undo_state FROM command_log WHERE command_id = $1', [target.commandId]))[0]!.undo_state).toBe('undone');
  });

  it('refuses to undo over a newer write to the same field', async () => {
    const a = await makeTask('moved on');
    const target = committed(await h.user.submit({ commandId: cmd(), ops: [edit(a, { state: 'done' })] }));
    committed(await h.user.submit({ commandId: cmd(), ops: [edit((await itemOf(h, a.id)) as Item<'task'>, { state: 'doing' })] }));
    expect(await h.user.undo(target.commandId, cmd())).toEqual({ kind: 'rejected', rejection: { why: 'undo_unavailable' } });
    expect((await itemOf(h, a.id)).fields).toMatchObject({ state: 'doing' });
  });
});
