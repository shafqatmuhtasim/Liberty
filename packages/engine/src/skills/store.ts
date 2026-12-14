/** SQL for skills. Callers pass the Sql of a mutate() transaction to write and of a read() snapshot to read. */
import type { Instant } from '@liberty/domain';
import type { Sql } from '../db/pool';
import { buildSkillProgramView } from './program';
import type { Skill, SkillCatalogId, SkillDraft, SkillOrigin, SkillProgramCapability, SkillProgramRuntime } from './types';

interface SkillRow {
  id: string;
  catalog_id: SkillCatalogId | null;
  kind: Skill['kind'];
  title: string;
  summary: string;
  instructions: string;
  templates: Skill['templates'];
  examples: Skill['examples'];
  scope: Skill['scope'];
  enabled: boolean;
  origin: SkillOrigin;
  revision: number;
  needs_review: boolean;
  program_runtime: SkillProgramRuntime | null;
  program_script: string | null;
  program_sha256: string | null;
  approved_program_sha256: string | null;
  program_capabilities: readonly SkillProgramCapability[] | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  'id, catalog_id, kind, title, summary, instructions, templates, examples, scope, enabled, origin, revision, needs_review, program_runtime, program_script, program_sha256, approved_program_sha256, program_capabilities, created_at, updated_at';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (id: string): boolean => UUID.test(id);

export const toSkill = (r: SkillRow): Skill => ({
  id: r.id,
  catalogId: r.catalog_id ?? null,
  kind: r.kind,
  title: r.title,
  summary: r.summary,
  instructions: r.instructions,
  templates: r.templates,
  examples: r.examples,
  scope: r.scope,
  enabled: r.enabled,
  origin: r.origin,
  revision: r.revision,
  needsReview: r.needs_review,
  program: buildSkillProgramView({
    runtime: r.program_runtime ?? null,
    script: r.program_script ?? null,
    sha256: r.program_sha256 ?? null,
    approvedSha256: r.approved_program_sha256 ?? null,
    capabilities: r.program_capabilities ?? [],
  }),
  createdAt: r.created_at as Instant,
  updatedAt: r.updated_at as Instant,
});

export async function listSkills(sql: Sql, only: 'all' | 'usable' = 'all'): Promise<Skill[]> {
  const where = only === 'usable' ? 'WHERE enabled AND NOT needs_review' : '';
  return (await sql.rows<SkillRow>(`SELECT ${COLUMNS} FROM skills ${where} ORDER BY created_at, id`)).map(toSkill);
}

export async function getSkill(sql: Sql, id: string): Promise<Skill | null> {
  if (!isId(id)) return null;
  const [row] = await sql.rows<SkillRow>(`SELECT ${COLUMNS} FROM skills WHERE id = $1`, [id]);
  return row ? toSkill(row) : null;
}

export async function getSkillByCatalogId(sql: Sql, catalogId: SkillCatalogId): Promise<Skill | null> {
  const [row] = await sql.rows<SkillRow>(`SELECT ${COLUMNS} FROM skills WHERE catalog_id = $1`, [catalogId]);
  return row ? toSkill(row) : null;
}

export async function insertSkill(
  sql: Sql,
  draft: SkillDraft,
  origin: SkillOrigin,
  enabled: boolean,
  catalogId: SkillCatalogId | null = null,
): Promise<Skill | null> {
  const [row] = await sql.rows<SkillRow>(
    `INSERT INTO skills (catalog_id, kind, title, summary, instructions, templates, examples, scope, enabled, origin)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (catalog_id) WHERE catalog_id IS NOT NULL DO NOTHING
     RETURNING ${COLUMNS}`,
    [catalogId, draft.kind, draft.title, draft.summary, draft.instructions, JSON.stringify(draft.templates), JSON.stringify(draft.examples), JSON.stringify(draft.scope), enabled, origin],
  );
  return row ? toSkill(row) : null;
}

/** Replaces the owner's writing, revoking compiled execution approval, only if `expected` matches current revision. */
export async function replaceSkill(sql: Sql, id: string, draft: SkillDraft, expected: number): Promise<Skill | null> {
  const [row] = await sql.rows<SkillRow>(
    `UPDATE skills SET kind = $3, title = $4, summary = $5, instructions = $6, templates = $7, examples = $8, scope = $9,
       approved_program_sha256 = NULL,
       revision = revision + 1, updated_at = now()
     WHERE id = $1 AND revision = $2 RETURNING ${COLUMNS}`,
    [id, expected, draft.kind, draft.title, draft.summary, draft.instructions, JSON.stringify(draft.templates), JSON.stringify(draft.examples), JSON.stringify(draft.scope)],
  );
  return row ? toSkill(row) : null;
}

export async function setSkillProgram(
  sql: Sql,
  id: string,
  program: {
    readonly runtime: SkillProgramRuntime;
    readonly script: string;
    readonly capabilities: readonly SkillProgramCapability[];
    readonly sha256: string;
  },
  expected: number,
): Promise<Skill | null> {
  const [row] = await sql.rows<SkillRow>(
    `UPDATE skills
     SET program_runtime = $3,
         program_script = $4,
         program_sha256 = $5,
         approved_program_sha256 = NULL,
         program_capabilities = $6,
         revision = revision + 1,
         updated_at = now()
     WHERE id = $1 AND revision = $2
     RETURNING ${COLUMNS}`,
    [id, expected, program.runtime, program.script, program.sha256, JSON.stringify(program.capabilities)],
  );
  return row ? toSkill(row) : null;
}

export async function approveSkillProgram(sql: Sql, id: string, expectedSha256: string): Promise<Skill | null> {
  const [row] = await sql.rows<SkillRow>(
    `UPDATE skills
     SET approved_program_sha256 = $2,
         revision = revision + 1,
         updated_at = now()
     WHERE id = $1 AND program_sha256 = $2 AND NOT needs_review
     RETURNING ${COLUMNS}`,
    [id, expectedSha256],
  );
  return row ? toSkill(row) : null;
}

export async function clearSkillProgram(sql: Sql, id: string, expected: number): Promise<Skill | null> {
  const [row] = await sql.rows<SkillRow>(
    `UPDATE skills
     SET program_runtime = NULL,
         program_script = NULL,
         program_sha256 = NULL,
         approved_program_sha256 = NULL,
         program_capabilities = '[]',
         revision = revision + 1,
         updated_at = now()
     WHERE id = $1 AND revision = $2
     RETURNING ${COLUMNS}`,
    [id, expected],
  );
  return row ? toSkill(row) : null;
}

export async function patchSkill(sql: Sql, id: string, set: 'enabled' | 'needs_review', value: boolean): Promise<Skill | null> {
  const [row] = await sql.rows<SkillRow>(`UPDATE skills SET ${set} = $2, revision = revision + 1, updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`, [id, value]);
  return row ? toSkill(row) : null;
}

export async function deleteSkill(sql: Sql, id: string): Promise<boolean> {
  if (!isId(id)) return false;
  return (await sql.rows('DELETE FROM skills WHERE id = $1 RETURNING 1', [id])).length > 0;
}

/** The subset of `ids` that are the owner's own typed messages. Nothing external can seed a skill. */
export async function ownerMessages(sql: Sql, ids: readonly string[]): Promise<string[]> {
  const valid = ids.filter(isId);
  if (valid.length === 0) return [];
  const rows = await sql.rows<{ id: string }>("SELECT id FROM ledger_active WHERE id = ANY($1::uuid[]) AND principal = 'user' AND label = 'user'", [valid]);
  return rows.map((r) => r.id);
}

export async function linkSources(sql: Sql, skill: string, ledgerIds: readonly string[]): Promise<void> {
  if (ledgerIds.length === 0) return;
  await sql.rows('INSERT INTO skill_sources (skill_id, ledger_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING', [skill, ledgerIds]);
}
