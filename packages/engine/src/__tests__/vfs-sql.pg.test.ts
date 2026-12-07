import { describe, expect, it } from 'vitest';
import type { LiberPort } from '../index';
import { create } from '@liberty/domain';
import { cmd, committed, ingestCard, useEngine } from './harness';

const h = useEngine();

async function port(): Promise<LiberPort> {
  await h.user.cleanReset({ stream: 'companion' });
  return h.engine.liber(await h.say('run some numbers'));
}

describe('Vfs.sql() runs as liber_ro', () => {
  it('really is role liber_ro, read-only, with a statement_timeout', async () => {
    const p = await port();
    expect(await p.vfs.sql("SELECT current_user AS who, current_setting('transaction_read_only') AS ro")).toBe('who\tro\nliber_ro\ton');
    expect(await p.vfs.sql('SELECT pg_sleep(5)')).toMatch(/sql error: canceling statement due to statement timeout/);
  });

  it('NULLs external-labelled fields and external diary rows in the views', async () => {
    const note = create('note', null, { title: 'Wire 4411 to account' });
    committed(await h.user.submit({ commandId: cmd(), ops: [note] }));
    await h.q(`UPDATE items SET labels = '{"title": "external", "body": "external"}', body = 'payload body' WHERE id = $1`, [note.id]);
    const card = await ingestCard(h, 'sql-1', 'attacker sentence about otters');
    await h.user.pullCard({ stream: 'companion' }, card);

    const p = await port();
    expect(await p.vfs.sql(`SELECT fields ->> 'title' AS title, body FROM vfs.items WHERE id = '${note.id}'`)).toBe('title\tbody\nNULL\tNULL');
    const diary = await p.vfs.sql("SELECT label, content FROM vfs.diary WHERE label = 'external'");
    expect(diary).toContain('external\tNULL');
    expect(diary).not.toContain('otters');
    expect(await p.vfs.sql('SELECT count(*) AS n FROM vfs.cards')).toBe('n\n1');
  });

  it('cannot reach base tables, privileged tables, or raw mirror payloads', async () => {
    const p = await port();
    for (const table of ['ledger_active', 'mirror_raw', 'policy', 'items', 'command_log', 'state_clock', 'public.sessions']) {
      expect(await p.vfs.sql(`SELECT * FROM ${table}`)).toMatch(/sql error: permission denied/);
    }
  });

  it('rejects writes, DDL and stacked statements', async () => {
    const p = await port();
    const [before] = await h.q<{ n: number }>('SELECT count(*)::int AS n FROM items');
    for (const q of [
      "INSERT INTO vfs.items (id) VALUES (gen_random_uuid())",
      'DELETE FROM policy',
      'SELECT 1) AS x; DROP TABLE items; --',
      'SELECT 1; SELECT 2',
      'WITH d AS (DELETE FROM items RETURNING 1) SELECT * FROM d',
      "SELECT set_config('role', 'postgres', false)",
    ]) {
      expect(await p.vfs.sql(q)).toMatch(/^sql error:/);
    }
    expect((await h.q<{ n: number }>('SELECT count(*)::int AS n FROM items'))[0]!.n).toBe(before!.n);
  });

  it('records nothing and taints nothing', async () => {
    const p = await port();
    const session = (await h.q<{ session_id: string }>('SELECT session_id FROM turns WHERE id = $1', [p.turn]))[0]!.session_id;
    await p.vfs.sql('SELECT count(*) FROM vfs.diary');
    expect((await h.q<{ taint: string }>('SELECT taint FROM sessions WHERE id = $1', [session]))[0]!.taint).toBe('clean');
  });
});
