/**
 * Briefings merge routine developments into one summary that links back to each underlying review item.
 * A scheduled briefing with nothing new writes nothing at all: silence is the report.
 */
import type { Tx } from '../db/pool';
import type { Row } from './model';
import { iso, reviewItemOf, termsOf } from './model';
import { enqueueNotice, readPrefs } from './notices';
import { inQuietHours } from './time-rule';
import type { ChangeKind } from './terms';
import { ITEM_COLUMNS } from './views';

const LABELS: Readonly<Record<ChangeKind, string>> = {
  lead_due: 'Follow-ups due',
  draft_waiting: 'Drafts waiting',
  call_booked: 'Calls booked',
  source_stale: 'Source problems',
};

export type BriefingKind = 'first' | 'scheduled' | 'manual';

function groupsOf(items: readonly ReturnType<typeof reviewItemOf>[]): readonly Record<string, unknown>[] {
  const kinds = [...new Set(items.map((i) => i.changeKind))];
  return kinds.map((kind) => {
    const rows = items.filter((i) => i.changeKind === kind);
    return { kind, label: LABELS[kind], count: rows.length, items: rows.map((i) => ({ id: i.id, title: i.title, sources: i.sources })) };
  });
}

/** Writes one briefing for the responsibility, or nothing. Returns its id when it wrote one. */
export async function makeBriefing(tx: Tx, responsibilityId: string, kind: BriefingKind, periodKey: string, nowMs: number): Promise<string | null> {
  const owner = (await tx.rows<Row>('SELECT status, terms FROM responsibilities WHERE id = $1', [responsibilityId]))[0];
  if (!owner || owner['status'] !== 'active') return null;
  const items = (
    await tx.rows<Row>(`SELECT ${ITEM_COLUMNS} FROM review_items WHERE responsibility_id = $1 AND status = 'open' AND notify = 'briefing' AND briefing_id IS NULL ORDER BY created_at, id`, [responsibilityId])
  ).map(reviewItemOf);
  if (items.length === 0 && kind !== 'manual') return null;
  const decisions = (await tx.rows<{ n: number }>("SELECT count(*)::int AS n FROM review_items WHERE responsibility_id = $1 AND status = 'open' AND notify = 'decision'", [responsibilityId]))[0]?.n ?? 0;
  const quietHours = termsOf(owner['terms']).notify.quietHours ?? (await readPrefs(tx)).quietHours;
  const made = await tx.rows<{ id: string }>(
    `INSERT INTO briefings (responsibility_id, period_key, kind, summary, item_ids, quiet, created_at)
     VALUES ($1, $2, $3, $4, $5::uuid[], $6, $7) ON CONFLICT (responsibility_id, period_key) DO NOTHING RETURNING id`,
    [responsibilityId, periodKey, kind, JSON.stringify({ groups: groupsOf(items), decisionsOpen: decisions, total: items.length }), items.map((i) => i.id), inQuietHours(nowMs, quietHours), iso(nowMs)],
  );
  const id = made[0]?.id;
  if (id === undefined) return null;
  await tx.rows('UPDATE review_items SET briefing_id = $2 WHERE id = ANY($1::uuid[])', [items.map((i) => i.id), id]);
  if (items.length > 0) await enqueueNotice(tx, { eventKey: `briefing:${id}`, class: 'routine', responsibilityId, itemIds: items.map((i) => i.id), briefingId: id, earliestMs: nowMs, payload: { kind: 'briefing' }, nowMs });
  return id;
}
