import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { DeviceId, SpaceId, ThreadId } from '@liberty/domain';
import { createEngine, mintDeviceAuth, migrate } from '../index';

const admin = inject('pgAdminUrl');
const name = `liberty_${randomUUID().replaceAll('-', '')}`;
const url = admin.replace(/\/postgres$/, `/${name}`);
const sqlFile = (file: string) => readFileSync(new URL(`../db/${file}`, import.meta.url), 'utf8');

const SPACE = randomUUID() as SpaceId;
const THREAD = randomUUID() as ThreadId;

let pool: pg.Pool;

/** A database exactly as the release before this one left it: schema 001 and 002 only, with history in all three kinds of stream. */
async function seedOldDatabase() {
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  await c.query(`CREATE DATABASE ${name}`);
  await c.end();
  const old = new pg.Client({ connectionString: url });
  await old.connect();
  await old.query(sqlFile('001_core.sql'));
  await old.query(sqlFile('002_card_facts.sql'));
  await old.query('CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  await old.query("INSERT INTO schema_migrations (name) VALUES ('001_core.sql'), ('002_card_facts.sql')");
  const streams: readonly { readonly key: string; readonly stream: object }[] = [
    { key: 'companion', stream: { stream: 'companion' } },
    { key: `space:${SPACE}`, stream: { stream: 'space', spaceId: SPACE } },
    { key: `thread:${THREAD}`, stream: { stream: 'thread', threadId: THREAD, spaceId: SPACE } },
  ];
  for (const s of streams) {
    const [session] = (await old.query('INSERT INTO sessions (stream_key, stream) VALUES ($1, $2) RETURNING id', [s.key, s.stream])).rows as { id: string }[];
    await old.query(
      `INSERT INTO ledger_active (id, session_id, stream_key, principal, label, parts, content)
       VALUES ($1, $2, $3, 'user', 'user', $4, 'hello from the old release')`,
      [OLD_MESSAGE[s.key.split(':')[0] as keyof typeof OLD_MESSAGE], session!.id, s.key, JSON.stringify([{ part: 'text', text: 'hello from the old release' }])],
    );
  }
  await old.end();
}

const OLD_MESSAGE = { companion: randomUUID(), space: randomUUID(), thread: randomUUID() };

beforeAll(async () => {
  await seedOldDatabase();
  pool = new pg.Pool({ connectionString: url });
});
afterAll(async () => {
  await pool.end();
});

describe('upgrading a database that already has conversations', () => {
  it('registers every existing stream in place, twice over, and no history changes its id', async () => {
    await migrate({ url });
    await migrate({ url });

    const threads = (await pool.query('SELECT stream_key, kind, space_id FROM threads ORDER BY stream_key')).rows;
    expect(threads).toEqual(
      [
        { stream_key: 'companion', kind: 'main', space_id: null },
        { stream_key: `space:${SPACE}`, kind: 'space', space_id: SPACE },
        { stream_key: `thread:${THREAD}`, kind: 'thread', space_id: SPACE },
      ].sort((a, b) => a.stream_key.localeCompare(b.stream_key)),
    );
    const ids = (await pool.query('SELECT id FROM ledger_active ORDER BY id')).rows.map((r: { id: string }) => r.id);
    expect(ids).toEqual(Object.values(OLD_MESSAGE).sort());
    expect((await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE name = '003_threads.sql'")).rows[0].n).toBe(1);
  });

  it('shows the old histories as read on a device that has just appeared, with titles left for the owner to choose', async () => {
    const engine = createEngine({ url }, []);
    try {
      const user = engine.user(mintDeviceAuth('phone' as DeviceId));
      const list = await user.threads();
      expect(list.map((t) => t.key).sort()).toEqual(['companion', `space:${SPACE}`, `thread:${THREAD}`].sort());
      expect(list.every((t) => t.title === null && t.unread === 0 && !t.archived && !t.pinned)).toBe(true);
      expect(list.find((t) => t.key === `thread:${THREAD}`)).toMatchObject({ kind: 'thread', spaceId: SPACE, stream: { stream: 'thread', threadId: THREAD, spaceId: SPACE } });
      const history = await user.history({ stream: 'thread', threadId: THREAD, spaceId: SPACE }, null);
      expect(history.map((m) => m.id)).toEqual([OLD_MESSAGE.thread]);
    } finally {
      await engine.close();
    }
  });
});
