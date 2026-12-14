import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const sqlFile = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

const MIGRATIONS: readonly string[] = [
  '001_core.sql', '002_card_facts.sql', '003_threads.sql', '004_jobs.sql', '005_responsibilities.sql',
  '006_decisions.sql', '007_artifacts.sql', '008_skills.sql', '009_liber_v4.sql', '010_operator_completion.sql',
  '011_workspace_files.sql', '012_liber_v2_memory.sql', '013_liber_v2_runtime.sql',
  '014_liber_v2_stage6.sql',
];

/** Role creation is cluster-wide, so concurrent migrations of sibling databases may race on it. */
const CREATE_READ_ONLY_ROLE = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'liber_ro') THEN
    CREATE ROLE liber_ro LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
  END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$`;

/**
 * Brings a database to the current schema, re-applies views.sql (the liber_ro allowlist), and
 * seeds the single state_clock row with a fresh suppression key. Idempotent.
 */
export async function migrate(db: { readonly url: string }): Promise<void> {
  const client = new pg.Client({ connectionString: db.url });
  await client.connect();
  try {
    await client.query(CREATE_READ_ONLY_ROLE);
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('liberty.migrate'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const applied = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const name of MIGRATIONS) {
      if (applied.has(name)) continue;
      await client.query(sqlFile(name));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    await client.query('INSERT INTO state_clock (suppression_key) VALUES ($1) ON CONFLICT DO NOTHING', [randomBytes(32)]);
    await client.query(sqlFile('views.sql'));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}
