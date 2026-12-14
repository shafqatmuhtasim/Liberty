/**
 * The three places the rest of the engine touches skills: the model's brief, forget(), and a workspace reset.
 * Each is one call from engine code, so the skills module stays the only thing that knows its tables.
 */
import type { StreamRef } from '@liberty/domain';
import type { Sql } from '../db/pool';
import { renderSkillBrief } from './select';
import { listSkills } from './store';

/** The brief section for this chat, or '' when no skill applies. Skills that are off or under review never appear. */
export async function skillBrief(sql: Sql, stream: StreamRef, recentUserText: string): Promise<string> {
  return renderSkillBrief(await listSkills(sql, 'usable'), { stream, text: recentUserText });
}

/**
 * Called by forget() before it deletes ledger rows. A skill built from a forgotten message stays, as the
 * owner's own writing, but is held out of every context until they re-read it. Returns the held skills.
 */
export async function holdForgottenSources(sql: Sql, ledgerIds: readonly string[]): Promise<string[]> {
  if (ledgerIds.length === 0) return [];
  const held = await sql.rows<{ id: string }>(
    `UPDATE skills SET needs_review = true, approved_program_sha256 = NULL, revision = revision + 1, updated_at = now()
     WHERE id IN (SELECT skill_id FROM skill_sources WHERE ledger_id = ANY($1::uuid[])) RETURNING id`,
    [ledgerIds],
  );
  await sql.rows('DELETE FROM skill_sources WHERE ledger_id = ANY($1::uuid[])', [ledgerIds]);
  return held.map((r) => r.id);
}

/** Part of resetWorkspace(): skills and the answers to suggestions go with the rest of the owner's data. */
export async function wipeSkills(sql: Sql): Promise<void> {
  await sql.rows('TRUNCATE skills, skill_decisions CASCADE');
  await sql.rows('UPDATE skill_settings SET suggestions_paused = false, paused_until = NULL');
}
