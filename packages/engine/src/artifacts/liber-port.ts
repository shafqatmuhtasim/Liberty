import { randomUUID } from 'node:crypto';
import type { ArtifactKind, Label, ProvenanceSource, SpaceId } from '@liberty/domain';
import { ARTIFACT_LIMITS, isArtifactKind, validateBody, validateTitle } from '@liberty/domain';
import type { Db, Sql, Tx } from '../db/pool';
import { resolveRoots, writeDerives } from '../lineage';
import type { ArtifactHunk, ArtifactResult, ArtifactSummary, LiberArtifactPort, TurnTicket } from '../ports';
import { liveTurn, sessionTaint, taintSession } from '../session';
import { isUuid } from './links';
import { buildList } from './query';
import { normalizeSources } from './sources';
import type { ArtifactRow } from './store';
import {
  appendRevision,
  checksumOf,
  insertArtifact,
  isTombstoned,
  loadRow,
  loadView,
  RevisionLimit,
  revisionWithKey,
  summaryOf,
} from './store';

type Checked =
  | { readonly ok: true; readonly title: string; readonly sources: readonly ProvenanceSource[] }
  | { readonly ok: false; readonly error: string };

function checkWrite(kind: ArtifactKind, title: string, body: string, sources: unknown, note: string | undefined): Checked {
  const cleanTitle = title.trim();
  const titleVerdict = validateTitle(cleanTitle);
  if (!titleVerdict.ok) return { ok: false, error: titleVerdict.error };
  const bodyVerdict = validateBody(kind, body);
  if (!bodyVerdict.ok) return { ok: false, error: bodyVerdict.error };
  if (note !== undefined && note.length > ARTIFACT_LIMITS.noteChars) {
    return { ok: false, error: `A note holds at most ${String(ARTIFACT_LIMITS.noteChars)} characters.` };
  }
  return { ok: true, title: cleanTitle, sources: normalizeSources(sources) };
}

function applyHunks(original: string, hunks: readonly ArtifactHunk[]): { readonly ok: true; readonly body: string } | { readonly ok: false; readonly error: string } {
  let body = original;
  for (const [idx, hunk] of hunks.entries()) {
    if (hunk.find === '') {
      return { ok: false, error: `Patch hunk ${String(idx + 1)} cannot have an empty find string.` };
    }
    const first = body.indexOf(hunk.find);
    if (first === -1) {
      return { ok: false, error: `Patch hunk ${String(idx + 1)} did not match the current artifact body.` };
    }
    const second = body.indexOf(hunk.find, first + 1);
    if (second !== -1) {
      return { ok: false, error: `Patch hunk ${String(idx + 1)} matched multiple places; include more surrounding context.` };
    }
    body = `${body.slice(0, first)}${hunk.replace}${body.slice(first + hunk.find.length)}`;
  }
  return { ok: true, body };
}

async function listArtifacts(sql: Sql, query: Parameters<LiberArtifactPort['list']>[0]): Promise<readonly ArtifactSummary[]> {
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? 20), 1), 50);
  const built = buildList({ ...query, lifecycle: 'live', limit });
  const rows = await sql.rows<ArtifactRow>(
    `SELECT a.id, a.kind, a.title, a.space_id, a.stream, a.head_rev, a.lifecycle, a.needs_review, a.origin, a.job_id, a.label, a.created_at, a.updated_at FROM artifacts a ${built.text}`,
    built.values,
  );
  return rows.slice(0, limit).map(summaryOf);
}

async function spaceExists(tx: Tx, spaceId: SpaceId | null): Promise<boolean> {
  if (!spaceId) return true;
  if (!isUuid(spaceId)) return false;
  return (await tx.rows("SELECT 1 FROM items WHERE id = $1 AND kind = 'space' AND lifecycle = 'live'", [spaceId])).length > 0;
}

async function linkArtifactDerives(tx: Tx, artifactId: string, prompt: Awaited<ReturnType<typeof liveTurn>>, ticket: TurnTicket, body: string): Promise<void> {
  if (!prompt) return;
  const roots = await resolveRoots(
    tx,
    { cites: [], prompt: prompt.userLedgerId, session: ticket.session, writtenText: body.slice(0, 20_000) },
    false,
  );
  if (roots === 'source_forgotten') return;
  await writeDerives(tx, 'artifact', artifactId, roots);
}

export function liberArtifactsPort(db: Db, ticket: TurnTicket, planRefusal: string): LiberArtifactPort {
  return {
    list: (query) => db.read((sql) => listArtifacts(sql, query)),

    read: (id) =>
      isUuid(id)
        ? db.mutate(async (tx) => {
            const view = await loadView(tx, id);
            if (view && view.label === 'external') await taintSession(tx, ticket.session);
            return view;
          })
        : Promise.resolve(null),

    create: (input) =>
      db.mutate(async (tx): Promise<ArtifactResult> => {
        const turn = await liveTurn(tx, ticket);
        if (!turn) return { kind: 'invalid', error: 'session_cut' };
        if (ticket.mode === 'plan') return { kind: 'invalid', error: planRefusal };
        if (!isArtifactKind(input.kind)) return { kind: 'invalid', error: 'Unknown format.' };

        const id = input.id ?? randomUUID();
        if (!isUuid(id)) return { kind: 'invalid', error: 'id must be a uuid' };
        if (await isTombstoned(tx, id)) return { kind: 'gone' };
        const existing = await loadView(tx, id);
        if (existing) return { kind: 'saved', artifact: existing, replay: true };

        const checked = checkWrite(input.kind, input.title, input.body, input.sources, input.note);
        if (!checked.ok) return { kind: 'invalid', error: checked.error };
        if (!(await spaceExists(tx, input.spaceId))) return { kind: 'invalid', error: 'That Space does not exist.' };

        const sessTaint = await sessionTaint(tx, ticket.session);
        const label: Label = input.label === 'external' || sessTaint === 'tainted' ? 'external' : 'assistant';

        await insertArtifact(tx, {
          id,
          kind: input.kind,
          title: checked.title,
          body: input.body,
          spaceId: input.spaceId,
          stream: turn.stream,
          origin: 'liber',
          jobId: null,
          author: 'assistant',
          label,
          sources: checked.sources,
          note: input.note,
        });
        await linkArtifactDerives(tx, id, turn, ticket, input.body);
        return { kind: 'saved', artifact: (await loadView(tx, id))!, replay: false };
      }),

    patch: (id, input) =>
      db.mutate(async (tx): Promise<ArtifactResult> => {
        const turn = await liveTurn(tx, ticket);
        if (!turn) return { kind: 'invalid', error: 'session_cut' };
        if (ticket.mode === 'plan') return { kind: 'invalid', error: planRefusal };
        if (!isUuid(id)) return { kind: 'not_found' };

        const row = await loadRow(tx, id, true);
        if (!row) return (await isTombstoned(tx, id)) ? { kind: 'gone' } : { kind: 'not_found' };
        if (input.revisionKey !== undefined && (await revisionWithKey(tx, id, input.revisionKey))) {
          const view = await loadView(tx, id);
          if (view) return { kind: 'saved', artifact: view, replay: true };
        }
        if (input.expectedRev !== row.head_rev) {
          const head = await loadView(tx, id);
          return head ? { kind: 'conflict', headRev: row.head_rev, head } : { kind: 'not_found' };
        }

        const head = (await loadView(tx, id))!;
        let nextBody = head.body;
        if (input.hunks && input.hunks.length > 0 && input.body === undefined) {
          const patched = applyHunks(head.body, input.hunks);
          if (!patched.ok) return { kind: 'invalid', error: patched.error };
          nextBody = patched.body;
        } else if (typeof input.body === 'string') {
          nextBody = input.body;
        }

        const checked = checkWrite(row.kind, input.title ?? head.title, nextBody, input.sources, input.note);
        if (!checked.ok) return { kind: 'invalid', error: checked.error };

        const nextSources = checked.sources.length > 0 ? checked.sources : head.sources;
        if (head.checksum === checksumOf(checked.title, row.kind, nextBody) && JSON.stringify(head.sources) === JSON.stringify(nextSources)) {
          return { kind: 'saved', artifact: head, replay: true };
        }

        const sessTaint = await sessionTaint(tx, ticket.session);
        const label: Label = input.label === 'external' || sessTaint === 'tainted' ? 'external' : 'assistant';

        try {
          await appendRevision(tx, row, {
            title: checked.title,
            body: nextBody,
            author: 'assistant',
            label,
            sources: nextSources,
            note: input.note,
            revisionKey: input.revisionKey,
            stream: turn.stream,
          });
        } catch (error) {
          if (error instanceof RevisionLimit) return { kind: 'limit', error: error.message };
          throw error;
        }
        await linkArtifactDerives(tx, id, turn, ticket, nextBody);
        return { kind: 'saved', artifact: (await loadView(tx, id))!, replay: false };
      }),
  };
}
