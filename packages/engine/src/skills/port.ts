/** The owner's skills port. Reached only through `engine.skills(auth)`, which needs a minted device auth. */
import type { Instant } from '@liberty/domain';
import { downgradeByHedgeLexicon } from '@liberty/domain';
import type { Db, Sql } from '../db/pool';
import { selectSkills } from './select';
import { approveSkillProgram, clearSkillProgram, deleteSkill, getSkill, getSkillByCatalogId, insertSkill, linkSources, listSkills, ownerMessages, patchSkill, replaceSkill, setSkillProgram } from './store';
import { computeSkillProgramSha256, parseProgramDraft } from './program';
import type { Decision, RequestRow } from './suggest';
import { findSuggestions } from './suggest';
import type { Skill, SkillCatalogId, SkillDraft, SkillFailure, SkillOrigin, SkillResult, SkillsPort, Suggestion, SuggestionReport } from './types';
import { parseBundle, parseCatalogId, parseDraft, toBundle } from './validate';

const LOOKBACK = "interval '60 days'";
const MAX_REQUESTS = 600;

const notFound: SkillFailure = { ok: false, why: 'not_found' };
const ok = <T>(value: T): SkillResult<T> => ({ ok: true, value });
const invalid = (issues: readonly string[]): SkillFailure => ({ ok: false, why: 'invalid', issues });

/** The owner's own typed requests, oldest first. A vented message is not a request, and nothing external is read. */
async function loadRequests(sql: Sql): Promise<RequestRow[]> {
  const rows = await sql.rows<{ id: string; at: string; content: string }>(
    `SELECT id, at, content FROM (
       SELECT id, at, content FROM ledger_active
       WHERE principal = 'user' AND label = 'user' AND at > now() - ${LOOKBACK}
       ORDER BY at DESC, id DESC LIMIT ${String(MAX_REQUESTS)}) recent
     ORDER BY at, id`,
  );
  return rows.filter((r) => downgradeByHedgeLexicon('clear', r.content) !== 'vent').map((r) => ({ id: r.id, at: r.at, text: r.content }));
}

async function loadDecisions(sql: Sql): Promise<Decision[]> {
  const rows = await sql.rows<{ decision: Decision['decision']; member_ids: string[]; decided_at: string }>('SELECT decision, member_ids, decided_at FROM skill_decisions ORDER BY decided_at, id');
  return rows.map((r) => ({ decision: r.decision, memberIds: r.member_ids, decidedAt: r.decided_at }));
}

interface Pause {
  readonly paused: boolean;
  readonly until: Instant | null;
}

async function loadPause(sql: Sql): Promise<Pause> {
  const [row] = await sql.rows<{ paused: boolean; until: string | null }>(
    'SELECT suggestions_paused AND (paused_until IS NULL OR paused_until > now()) AS paused, paused_until AS until FROM skill_settings',
  );
  return { paused: row?.paused ?? false, until: (row?.until ?? null) as Instant | null };
}

async function report(sql: Sql, autoMemory: boolean): Promise<SuggestionReport> {
  if (!autoMemory) return { state: 'off', pausedUntil: null, suggestions: [] };
  const pause = await loadPause(sql);
  if (pause.paused) return { state: 'paused', pausedUntil: pause.until, suggestions: [] };
  return { state: 'ready', pausedUntil: null, suggestions: findSuggestions(await loadRequests(sql), await loadDecisions(sql)) };
}

async function create(
  sql: Sql,
  draft: SkillDraft,
  origin: SkillOrigin,
  enabled: boolean,
  sources: readonly string[],
  catalogId: SkillCatalogId | null = null,
): Promise<SkillResult<Skill>> {
  const owned = await ownerMessages(sql, sources);
  if (owned.length !== new Set(sources).size) return invalid(['a source message is gone or was not written by you']);
  const skill = await insertSkill(sql, draft, origin, enabled, catalogId);
  if (!skill) {
    const existing = catalogId ? await getSkillByCatalogId(sql, catalogId) : null;
    if (existing) return { ok: false, why: 'conflict', current: existing };
    return invalid(['catalog skill could not be created']);
  }
  await linkSources(sql, skill.id, owned);
  return ok(skill);
}

async function replace(sql: Sql, id: string, raw: unknown, expected: number): Promise<SkillResult<Skill>> {
  const parsed = parseDraft(raw);
  if (!parsed.ok) return invalid(parsed.issues);
  const next = await replaceSkill(sql, id, parsed.value, expected);
  if (next) return ok(next);
  const current = await getSkill(sql, id);
  return current ? { ok: false, why: 'conflict', current } : notFound;
}

async function assignProgram(sql: Sql, id: string, raw: unknown, expected: number): Promise<SkillResult<Skill>> {
  const parsed = parseProgramDraft(raw);
  if (!parsed.ok) return invalid(parsed.issues);
  const sha256 = computeSkillProgramSha256(parsed.value.runtime, parsed.value.script, parsed.value.capabilities);
  const next = await setSkillProgram(sql, id, { ...parsed.value, sha256 }, expected);
  if (next) return ok(next);
  const current = await getSkill(sql, id);
  return current ? { ok: false, why: 'conflict', current } : notFound;
}

async function approve(sql: Sql, id: string, expectedSha256: string): Promise<SkillResult<Skill>> {
  const current = await getSkill(sql, id);
  if (!current) return notFound;
  if (current.needsReview) return invalid(['skill needs review before approving compiled program']);
  if (!current.program) return invalid(['skill does not have a compiled program']);
  const actualSha = computeSkillProgramSha256(current.program.runtime, current.program.script, current.program.capabilities);
  if (current.program.sha256 !== expectedSha256 || actualSha !== expectedSha256) {
    return invalid(['compiled program sha256 does not match the current script']);
  }
  const approved = await approveSkillProgram(sql, id, expectedSha256);
  if (approved) return ok(approved);
  const refreshed = await getSkill(sql, id);
  return refreshed ? { ok: false, why: 'conflict', current: refreshed } : notFound;
}

async function clearProg(sql: Sql, id: string, expected: number): Promise<SkillResult<Skill>> {
  const next = await clearSkillProgram(sql, id, expected);
  if (next) return ok(next);
  const current = await getSkill(sql, id);
  return current ? { ok: false, why: 'conflict', current } : notFound;
}

async function toggle(sql: Sql, id: string, set: 'enabled' | 'needs_review', value: boolean): Promise<SkillResult<Skill>> {
  const skill = await getSkill(sql, id);
  if (!skill) return notFound;
  const next = await patchSkill(sql, id, set, value);
  return next ? ok(next) : notFound;
}

async function answer(sql: Sql, id: string, choice: 'accept' | 'decline', autoMemory: boolean): Promise<SkillResult<Suggestion>> {
  if (!autoMemory) return { ok: false, why: 'auto_memory_off' };
  const found = (await report(sql, true)).suggestions.find((s) => s.id === id);
  if (!found) return notFound;
  await sql.rows('INSERT INTO skill_decisions (decision, member_ids) VALUES ($1, $2::uuid[])', [choice === 'accept' ? 'accepted' : 'declined', found.memberIds]);
  return ok(found);
}

export function skillsPort(db: Db): SkillsPort {
  return {
    list: () => db.read((sql) => listSkills(sql)),
    get: (id) => db.read((sql) => getSkill(sql, id)),

    create: async (raw, sources = [], rawCatalogId) => {
      const parsedCatalog = parseCatalogId(rawCatalogId);
      if (!parsedCatalog.ok) return invalid(parsedCatalog.issues);
      const parsed = parseDraft(raw);
      if (!parsed.ok) return invalid(parsed.issues);
      return db.mutate((tx) => create(tx, parsed.value, 'owner', true, sources, parsedCatalog.value));
    },

    update: (id, raw, expected) => db.mutate((tx) => replace(tx, id, raw, expected)),
    setProgram: (id, raw, expected) => db.mutate((tx) => assignProgram(tx, id, raw, expected)),
    approveProgram: (id, expectedSha256) => db.mutate((tx) => approve(tx, id, expectedSha256)),
    clearProgram: (id, expected) => db.mutate((tx) => clearProg(tx, id, expected)),
    setEnabled: (id, enabled) => db.mutate((tx) => toggle(tx, id, 'enabled', enabled)),
    remove: (id) => db.mutate((tx) => deleteSkill(tx, id)),

    resolveReview: (id, choice) =>
      db.mutate(async (tx) => {
        if (choice === 'delete') return (await deleteSkill(tx, id)) ? ok(null) : notFound;
        const kept = await toggle(tx, id, 'needs_review', false);
        return kept.ok ? ok(kept.value) : kept;
      }),

    exportBundle: async (id) => {
      const skill = await db.read((sql) => getSkill(sql, id));
      return skill ? ok(toBundle(skill)) : notFound;
    },

    importBundle: async (raw) => {
      const parsed = parseBundle(raw);
      if (!parsed.ok) return invalid(parsed.issues);
      return db.mutate((tx) => create(tx, parsed.value, 'imported', false, []));
    },

    select: async (context) => selectSkills(await db.read((sql) => listSkills(sql)), context),
    suggestions: (autoMemory) => db.read((sql) => report(sql, autoMemory)),
    answer: (id, choice, autoMemory) => db.mutate((tx) => answer(tx, id, choice, autoMemory)),

    pauseSuggestions: (until) =>
      db.mutate(async (tx) => {
        await tx.rows('UPDATE skill_settings SET suggestions_paused = true, paused_until = $1', [until]);
      }),
    resumeSuggestions: () =>
      db.mutate(async (tx) => {
        await tx.rows('UPDATE skill_settings SET suggestions_paused = false, paused_until = NULL');
      }),
  };
}
