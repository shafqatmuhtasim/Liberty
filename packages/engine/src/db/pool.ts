import pg from 'pg';
import type { StateVersion } from '@liberty/domain';

export type FeedEntity = 'item' | 'card' | 'proposal' | 'receipt' | 'ledger' | 'thread';
export type FeedOp = 'upsert' | 'purge';

export interface Sql {
  rows<R>(text: string, values?: readonly unknown[]): Promise<R[]>;
}

/** Proof that the state_clock row is locked by this transaction. Only `mutate` constructs one. */
export interface Tx extends Sql {
  readonly clockHeld: true;
  /** The version committed before this transaction. */
  readonly base: StateVersion;
  /** The version this transaction commits at if it records any change. */
  readonly next: StateVersion;
  readonly suppressionKey: Uint8Array;
  feed(entity: FeedEntity, id: string, op: FeedOp): void;
}

const INT8 = 20;
const TIMESTAMPTZ = 1184;
const types = {
  getTypeParser(oid: number, format?: 'text' | 'binary') {
    if (oid === INT8) return (v: string) => Number(v);
    if (oid === TIMESTAMPTZ) return (v: string) => new Date(v).toISOString();
    return pg.types.getTypeParser(oid, format);
  },
};

const sqlOf = (client: pg.PoolClient): Sql => ({
  rows: async <R>(text: string, values: readonly unknown[] = []) =>
    (await client.query({ text, values: [...values] })).rows as R[],
});

export class Db {
  readonly #rw: pg.Pool;
  readonly #ro: pg.Pool;

  constructor(url: string, readOnlyUrl: string) {
    this.#rw = new pg.Pool({ connectionString: url, types, max: 8 });
    this.#ro = new pg.Pool({ connectionString: readOnlyUrl, types, max: 2 });
  }

  /**
   * The only write path. Locking state_clock is the FIRST statement, so version order is commit
   * order and writers never deadlock on each other. The clock moves only when something changed.
   */
  async mutate<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.#rw.connect();
    try {
      await client.query('BEGIN');
      const clock = (await client.query('SELECT version, suppression_key FROM state_clock FOR UPDATE')).rows[0] as
        | { version: number; suppression_key: Uint8Array }
        | undefined;
      if (!clock) throw new Error('state_clock is not seeded; run migrate()');
      const base = clock.version as StateVersion;
      const next = (clock.version + 1) as StateVersion;
      const feed = new Map<string, { entity: FeedEntity; id: string; op: FeedOp }>();
      const tx: Tx = {
        ...sqlOf(client),
        clockHeld: true,
        base,
        next,
        suppressionKey: clock.suppression_key,
        feed: (entity, id, op) => {
          const key = `${entity}:${id}`;
          feed.delete(key);
          feed.set(key, { entity, id, op });
        },
      };
      const out = await run(tx);
      if (feed.size > 0) {
        const rows = [...feed.values()];
        await client.query('UPDATE state_clock SET version = $1', [next]);
        await client.query(
          'INSERT INTO change_feed (version, entity, entity_id, op) SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[])',
          [next, rows.map((r) => r.entity), rows.map((r) => r.id), rows.map((r) => r.op)],
        );
        await client.query("SELECT pg_notify('liberty_changes', $1)", [String(next)]);
      }
      await client.query('COMMIT');
      return out;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** One consistent snapshot for readers that record nothing. */
  async read<T>(run: (sql: Sql) => Promise<T>): Promise<T> {
    const client = await this.#rw.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const out = await run(sqlOf(client));
      await client.query('COMMIT');
      return out;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Model-authored SQL, as role liber_ro: views only, read-only, statement_timeout, extended
   * protocol (so exactly one statement), wrapped so only a query expression parses.
   */
  async readOnly(query: string, limit: number): Promise<{ fields: string[]; rows: unknown[][] }> {
    const client = await this.#ro.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SET LOCAL statement_timeout = '2s'");
      // `queryMode` is pg's own switch to the extended protocol; @types/pg does not list it.
      const config: pg.QueryArrayConfig & { readonly queryMode: 'extended' } = {
        text: `SELECT * FROM (${query}\n) AS q LIMIT ${limit}`,
        rowMode: 'array',
        queryMode: 'extended',
      };
      const res = await client.query(config);
      return { fields: res.fields.map((f) => f.name), rows: res.rows as unknown[][] };
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  }

  async close(): Promise<void> {
    await Promise.all([this.#rw.end(), this.#ro.end()]);
  }
}
