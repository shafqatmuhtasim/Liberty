import { createHmac } from 'node:crypto';
import type { ForgetReport, ForgetTarget, ItemId, LedgerId, SessionId } from '@liberty/domain';
import type { Tx } from './db/pool';
import { flagForgottenArtifacts } from './artifacts';
import { holdForgottenSources } from './skills';

/** HMAC, not a hash: without the key a suppression row cannot confirm which message was forgotten. */
export const suppressionKey = (tx: Tx, source: string, externalId: string): string =>
  createHmac('sha256', tx.suppressionKey).update(`${source}\u0000${externalId}`).digest('hex');

/** Kinds that exist only to serve their source, so forget() deletes them instead of flagging them. */
const DISPOSABLE_KINDS: readonly string[] = ['roast_kit'];

/** Nulls the receipt payloads that may quote forgotten text. The receipt itself stays, as 'scrubbed'. */
async function scrubReceipts(tx: Tx, itemIds: readonly string[]): Promise<void> {
  if (itemIds.length === 0) return;
  const scrubbed = await tx.rows<{ command_id: string }>(
    `UPDATE command_log SET undo_state = 'scrubbed',
       entries = (SELECT jsonb_agg(e || '{"before": null, "after": null}') FROM jsonb_array_elements(entries) AS e)
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(entries) AS e WHERE e ->> 'itemId' = ANY($1::text[]))
     RETURNING command_id`,
    [itemIds],
  );
  for (const r of scrubbed) tx.feed('receipt', r.command_id, 'upsert');
}

/** Hard delete. Used for disposable children and for "Delete item too". */
export async function purgeItems(tx: Tx, itemIds: readonly string[]): Promise<void> {
  if (itemIds.length === 0) return;
  await scrubReceipts(tx, itemIds);
  await tx.rows("DELETE FROM derives WHERE child_kind = 'item' AND child_id = ANY($1::uuid[])", [itemIds]);
  await tx.rows('DELETE FROM items WHERE id = ANY($1::uuid[])', [itemIds]);
  for (const id of itemIds) tx.feed('item', id, 'purge');
}

const empty = (tx: Tx): ForgetReport => ({ alreadyGone: true, erased: [], needsReview: [], cutSessions: [], at: tx.base });

/**
 * One lock-ordered transaction inside mutate() (READ COMMITTED). Late writers block on the row locks,
 * then fail the ON DELETE RESTRICT foreign keys, so nothing derived from the target can resurrect it.
 */
export async function forgetTx(tx: Tx, target: ForgetTarget): Promise<ForgetReport> {
  let seeds: string[];
  const cards: string[] = [];
  if (target.kind === 'ledger') {
    const [row] = await tx.rows<{ id: string }>('SELECT id FROM ledger_active WHERE id = $1 FOR UPDATE', [target.id]);
    if (!row) return empty(tx);
    seeds = [row.id];
  } else {
    const [card] = await tx.rows<{ id: string; source: string; external_id: string }>('SELECT id, source, external_id FROM mirror_cards WHERE id = $1 FOR UPDATE', [target.id]);
    if (!card) return empty(tx);
    await tx.rows('INSERT INTO mirror_suppressions (opaque_key) VALUES ($1) ON CONFLICT DO NOTHING', [suppressionKey(tx, card.source, card.external_id)]);
    cards.push(card.id);
    seeds = (await tx.rows<{ child_id: string }>("SELECT child_id FROM derives WHERE root_card_id = $1 AND child_kind = 'ledger'", [card.id])).map((r) => r.child_id);
  }

  // 1. closure = seeds ∪ their ledger descendants. Edges are root-flattened, so one hop is complete.
  //    User rows are never children, so forgetting one statement never silently erases another.
  const children = await tx.rows<{ child_id: string }>("SELECT child_id FROM derives WHERE child_kind = 'ledger' AND root_ledger_id = ANY($1::uuid[])", [seeds]);
  const closure = (
    await tx.rows<{ id: LedgerId }>('SELECT id FROM ledger_active WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[...new Set([...seeds, ...children.map((c) => c.child_id)])]])
  ).map((r) => r.id);

  const edges = await tx.rows<{ child_kind: 'item' | 'proposal' | 'ledger' | 'artifact' | 'epoch_handoff'; child_id: string }>(
    'SELECT DISTINCT child_kind, child_id FROM derives WHERE root_ledger_id = ANY($1::uuid[]) OR root_card_id = ANY($2::uuid[])',
    [closure, cards],
  );

  // 2. Disposable children: proposals and disposable item kinds.
  const proposals = edges.filter((e) => e.child_kind === 'proposal').map((e) => e.child_id);
  if (proposals.length > 0) {
    await tx.rows("DELETE FROM derives WHERE child_kind = 'proposal' AND child_id = ANY($1::uuid[])", [proposals]);
    await tx.rows('DELETE FROM proposals WHERE id = ANY($1::uuid[])', [proposals]);
    for (const id of proposals) tx.feed('proposal', id, 'purge');
  }
  const itemIds = edges.filter((e) => e.child_kind === 'item').map((e) => e.child_id);
  const items = await tx.rows<{ id: ItemId; kind: string }>('SELECT id, kind FROM items WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [itemIds]);
  const disposable = items.filter((i) => DISPOSABLE_KINDS.includes(i.kind)).map((i) => i.id);
  await purgeItems(tx, disposable);

  // 3. Cut every session that read the closure, and each session that owns a row of it.
  const cut = (
    await tx.rows<{ id: SessionId }>(
      `UPDATE sessions SET cut_at = COALESCE(cut_at, now())
       WHERE id IN (SELECT session_id FROM session_reads WHERE ledger_id = ANY($1::uuid[])
                    UNION SELECT session_id FROM ledger_active WHERE id = ANY($1::uuid[]))
       RETURNING id`,
      [closure],
    )
  ).map((r) => r.id);

  // 4. Authoritative items survive, flagged for review, with their receipts scrubbed.
  const kept = items.filter((i) => !DISPOSABLE_KINDS.includes(i.kind)).map((i) => i.id);
  if (kept.length > 0) {
    await scrubReceipts(tx, kept);
    await tx.rows('UPDATE items SET needs_review = true, version = version + 1 WHERE id = ANY($1::uuid[])', [kept]);
    for (const id of kept) tx.feed('item', id, 'upsert');
  }
  // Library outputs made from these messages stay too, flagged the same way.
  await flagForgottenArtifacts(tx, closure);

  // 5. Unlink, delete, tombstone. Decisions saved from these messages and the link a split kept back to them go first.
  const moved = await tx.rows<{ stream_key: string }>(
    `SELECT stream_key FROM ledger_active WHERE id = ANY($1::uuid[])
     UNION SELECT stream_key FROM threads WHERE origin_ledger_id = ANY($1::uuid[])`,
    [closure],
  );
  await tx.rows('DELETE FROM thread_decisions WHERE id IN (SELECT decision_id FROM thread_decision_sources WHERE ledger_id = ANY($1::uuid[]))', [closure]);
  // A skill built from an erased message is held out of context for review.
  await holdForgottenSources(tx, closure);
  // Any epoch handoff covering an erased message or cut session is purged atomically so nothing resurrects via compaction.
  const handoffIds = [
    ...new Set([
      ...edges.filter((e) => e.child_kind === 'epoch_handoff').map((e) => e.child_id),
      ...(
        await tx.rows<{ id: string }>(
          'SELECT id FROM epoch_handoffs WHERE up_to_ledger_id = ANY($1::uuid[]) OR session_id = ANY($2::uuid[])',
          [closure, cut],
        )
      ).map((r) => r.id),
    ]),
  ];
  if (handoffIds.length > 0) {
    await tx.rows("DELETE FROM derives WHERE child_kind = 'epoch_handoff' AND child_id = ANY($1::uuid[])", [handoffIds]);
    await tx.rows('DELETE FROM epoch_handoffs WHERE id = ANY($1::uuid[])', [handoffIds]);
  }
  await tx.rows('DELETE FROM session_reads WHERE ledger_id = ANY($1::uuid[])', [closure]);
  await tx.rows(
    "DELETE FROM derives WHERE root_ledger_id = ANY($1::uuid[]) OR root_card_id = ANY($2::uuid[]) OR (child_kind = 'ledger' AND child_id = ANY($1::uuid[]))",
    [closure, cards],
  );
  await tx.rows('DELETE FROM ledger_active WHERE id = ANY($1::uuid[])', [closure]);
  await tx.rows('INSERT INTO ledger_tombstone (id, reason) SELECT unnest($1::uuid[]), $2 ON CONFLICT DO NOTHING', [closure, target.kind === 'card' ? 'card_forget' : 'forget']);
  for (const id of closure) tx.feed('ledger', id, 'purge');
  for (const m of moved) tx.feed('thread', m.stream_key, 'upsert');

  // 6. The card itself.
  if (cards.length > 0) {
    await tx.rows('DELETE FROM mirror_raw WHERE card_id = ANY($1::uuid[])', [cards]);
    await tx.rows('DELETE FROM mirror_cards WHERE id = ANY($1::uuid[])', [cards]);
    for (const id of cards) tx.feed('card', id, 'purge');
  }
  return { alreadyGone: false, erased: closure, needsReview: kept, cutSessions: cut, at: tx.next };
}
