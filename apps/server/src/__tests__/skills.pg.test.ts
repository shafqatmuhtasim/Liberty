import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, migrate } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend } from '@liberty/liber';
import { createServerApp } from '../app';
import { ensureDatabase } from '../pg-local';
import { createSettingsStore } from '../settings';

/** Its own database: the main server suite resets its workspace, which would wipe these skills mid-test. */
async function ownDatabase(): Promise<string> {
  const shared = new URL(inject('databaseUrl'));
  return ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_skills_test');
}

let engine: LibertyEngine;
let app: ReturnType<typeof createServerApp>;
let guarded: ReturnType<typeof createServerApp>;
const settings = createSettingsStore();

beforeAll(async () => {
  const url = await ownDatabase();
  await migrate({ url });
  engine = createEngine({ url }, []);
  const deps = {
    engine,
    settings,
    liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
    backendNames: ['local companion'],
  };
  app = createServerApp(deps);
  guarded = createServerApp({ ...deps, authToken: 'secret-token' });
});
afterAll(async () => {
  await engine?.close();
});

const json = (body: unknown): RequestInit => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const call = (path: string, init?: RequestInit) => app.request(path, init);
const post = (path: string, body: unknown) => call(path, { method: 'POST', ...json(body) });
const put = (path: string, body: unknown) => call(path, { method: 'PUT', ...json(body) });
const read = async <T>(res: Response): Promise<T> => (await res.json()) as T;

interface SkillWire {
  id: string;
  catalogId: string | null;
  title: string;
  enabled: boolean;
  origin: string;
  revision: number;
  needsReview: boolean;
}

const AGENCY = randomUUID();
const draft = {
  kind: 'correction',
  title: 'Outreach length',
  instructions: 'Keep outreach under 100 words.',
  scope: { spaceIds: [AGENCY], topics: ['outreach'] },
};

async function created(): Promise<SkillWire> {
  const res = await post('/api/v1/skills', { skill: draft });
  expect(res.status).toBe(200);
  return (await read<{ skill: SkillWire }>(res)).skill;
}

describe('skills API', () => {
  it('creates, lists, edits against a revision, switches off and deletes', async () => {
    const skill = await created();
    expect(skill).toMatchObject({ enabled: true, origin: 'owner', revision: 1 });

    const listed = await read<{ skills: SkillWire[]; autoMemory: boolean }>(await call('/api/v1/skills'));
    expect(listed.skills.map((s) => s.id)).toContain(skill.id);

    const edited = await read<{ skill: SkillWire }>(await put(`/api/v1/skills/${skill.id}`, { skill: { ...draft, title: 'Outreach limit' }, revision: 1 }));
    expect(edited.skill).toMatchObject({ title: 'Outreach limit', revision: 2 });

    const stale = await put(`/api/v1/skills/${skill.id}`, { skill: draft, revision: 1 });
    expect(stale.status).toBe(409);
    expect((await read<{ current: SkillWire }>(stale)).current.revision).toBe(2);

    const off = await read<{ skill: SkillWire }>(await post(`/api/v1/skills/${skill.id}/enabled`, { enabled: false }));
    expect(off.skill.enabled).toBe(false);

    expect((await post(`/api/v1/skills/${skill.id}/delete`, {})).status).toBe(200);
    expect((await post(`/api/v1/skills/${skill.id}/delete`, {})).status).toBe(404);
  });

  it('refuses fields that could carry access, malformed ids and non-boolean switches', async () => {
    const widened = await post('/api/v1/skills', { skill: { ...draft, grants: ['send_email'] } });
    expect(widened.status).toBe(400);
    expect((await read<{ issues: string[] }>(widened)).issues.length).toBeGreaterThan(0);

    expect((await post('/api/v1/skills/not-a-uuid/enabled', { enabled: true })).status).toBe(400);
    const skill = await created();
    expect((await post(`/api/v1/skills/${skill.id}/enabled`, { enabled: 'yes' })).status).toBe(400);
    expect((await put(`/api/v1/skills/${skill.id}`, { skill: draft })).status).toBe(400);
    expect((await post(`/api/v1/skills/${skill.id}/review`, { choice: 'maybe' })).status).toBe(400);
  });

  it('caps the request body before parsing it', async () => {
    const huge = await post('/api/v1/skills', { skill: { ...draft, instructions: 'x'.repeat(90_000) } });
    expect(huge.status).toBe(400);
    expect((await read<{ error: string }>(huge)).error).toMatch(/too large/);
  });

  it('exports a bundle and imports it switched off, with no access carried over', async () => {
    const skill = await created();
    const { bundle } = await read<{ bundle: { format: string; skill: Record<string, unknown> } }>(await call(`/api/v1/skills/${skill.id}/export`));
    expect(bundle.format).toBe('liberty.skill');
    expect(Object.keys(bundle.skill)).not.toContain('enabled');

    const imported = await read<{ skill: SkillWire }>(await post('/api/v1/skills/import', { bundle }));
    expect(imported.skill).toMatchObject({ enabled: false, origin: 'imported', revision: 1 });
    expect((await post('/api/v1/skills/import', { bundle: { ...bundle, skill: { ...bundle.skill, tools: ['shell'] } } })).status).toBe(400);
  });

  it('applies a scoped correction to its own chat and not to a personal thread', async () => {
    const skill = await created();
    const stream = { stream: 'space', spaceId: AGENCY };
    const own = await read<{ selection: { applied: { id: string }[]; skipped: { id: string }[] } }>(await post('/api/v1/skills/preview', { stream, text: 'draft outreach for the dentist' }));
    expect(own.selection.applied.map((s) => s.id)).toContain(skill.id);

    const personal = { stream: 'thread', threadId: randomUUID(), spaceId: null };
    const other = await read<{ selection: { applied: { id: string }[]; skipped: { id: string; why: string }[] } }>(await post('/api/v1/skills/preview', { stream: personal, text: 'draft outreach for my cousin' }));
    expect(other.selection.applied.map((s) => s.id)).not.toContain(skill.id);
    expect(other.selection.skipped.find((s) => s.id === skill.id)?.why).toBeTruthy();
  });

  it('keeps suggestions off with automatic memory off, and pauses and resumes them with it on', async () => {
    settings.updateSettings({ persona: { autoMemory: false } });
    const off = await read<{ report: { state: string; suggestions: unknown[] } }>(await call('/api/v1/skills/suggestions'));
    expect(off.report).toMatchObject({ state: 'off', suggestions: [] });
    expect((await post(`/api/v1/skills/suggestions/${randomUUID()}/answer`, { answer: 'accept' })).status).toBe(403);

    settings.updateSettings({ persona: { autoMemory: true } });
    const paused = await read<{ report: { state: string; pausedUntil: string | null } }>(await post('/api/v1/skills/suggestions/pause', { days: 7 }));
    expect(paused.report.state).toBe('paused');
    expect(paused.report.pausedUntil).not.toBeNull();
    expect((await post('/api/v1/skills/suggestions/pause', { days: 400 })).status).toBe(400);

    const resumed = await read<{ report: { state: string } }>(await post('/api/v1/skills/suggestions/resume', {}));
    expect(resumed.report.state).toBe('ready');
    expect((await post(`/api/v1/skills/suggestions/${randomUUID()}/answer`, { answer: 'accept' })).status).toBe(404);
    expect((await post(`/api/v1/skills/suggestions/${randomUUID()}/answer`, { answer: 'later' })).status).toBe(400);
  });

  it('validates ready-made catalogId, enforces 409 uniqueness across renames, omits it from bundles, and allows re-install after delete', async () => {
    const unknown = await post('/api/v1/skills', { skill: { ...draft, catalogId: 'not-in-catalog' } });
    expect(unknown.status).toBe(400);

    const installedRes = await post('/api/v1/skills', { skill: { ...draft, title: 'Weekly Review', catalogId: 'weekly-review' } });
    expect(installedRes.status).toBe(200);
    const installed = (await read<{ skill: SkillWire }>(installedRes)).skill;
    expect(installed.catalogId).toBe('weekly-review');

    // Also supports top-level `catalogId` beside `skill`.
    const topLevelRes = await post('/api/v1/skills', { skill: { ...draft, title: 'Teach Me' }, catalogId: 'teach-me' });
    expect(topLevelRes.status).toBe(200);
    const topLevel = (await read<{ skill: SkillWire }>(topLevelRes)).skill;
    expect(topLevel.catalogId).toBe('teach-me');
    expect((await post(`/api/v1/skills/${topLevel.id}/delete`, {})).status).toBe(200);

    const renamed = await read<{ skill: SkillWire }>(
      await put(`/api/v1/skills/${installed.id}`, { skill: { ...draft, title: 'Custom Weekly Review' }, revision: installed.revision }),
    );
    expect(renamed.skill.catalogId).toBe('weekly-review');

    const dup = await post('/api/v1/skills', { skill: { ...draft, title: 'Weekly Review 2', catalogId: 'weekly-review' } });
    expect(dup.status).toBe(409);
    const dupBody = await read<{ error: string; current: SkillWire }>(dup);
    expect(dupBody.error).toBe('conflict');
    expect(dupBody.current.id).toBe(installed.id);

    const exported = await read<{ bundle: { skill: Record<string, unknown> } }>(await call(`/api/v1/skills/${installed.id}/export`));
    expect(Object.keys(exported.bundle.skill)).not.toContain('catalogId');

    expect((await post(`/api/v1/skills/${installed.id}/delete`, {})).status).toBe(200);
    const reinstalled = await post('/api/v1/skills', { skill: { ...draft, title: 'Weekly Review Reinstalled', catalogId: 'weekly-review' } });
    expect(reinstalled.status).toBe(200);
    const reinstalledBody = await read<{ skill: SkillWire }>(reinstalled);
    expect(reinstalledBody.skill.catalogId).toBe('weekly-review');
    expect((await post(`/api/v1/skills/${reinstalledBody.skill.id}/delete`, {})).status).toBe(200);
  });

  it('requires the shared token when one is configured', async () => {
    expect((await guarded.request('/api/v1/skills')).status).toBe(401);
    const ok = await guarded.request('/api/v1/skills', { headers: { authorization: 'Bearer secret-token' } });
    expect(ok.status).toBe(200);
  });
});
