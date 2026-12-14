import type { EpochHandoffSummary, Instant, Label, LedgerId, SessionId } from '@liberty/domain';
import type { Sql, Tx } from './db/pool';
import { formatEpochHandoff } from './history-window';
import type { RootSources } from './lineage';
import { writeDerives } from './lineage';

export interface EpochHandoffRecord {
  readonly id: string;
  readonly streamKey: string;
  readonly sessionId: SessionId;
  readonly upToLedgerId: LedgerId;
  readonly coveredCount: number;
  readonly summary: EpochHandoffSummary;
  readonly summaryText: string;
  readonly label: Label;
  readonly createdAt: Instant;
}

interface HandoffRow {
  id: string;
  stream_key: string;
  session_id: SessionId;
  up_to_ledger_id: LedgerId;
  covered_count: number;
  summary: EpochHandoffSummary;
  summary_text: string;
  label: Label;
  created_at: Instant;
}

const toRecord = (r: HandoffRow): EpochHandoffRecord => ({
  id: r.id,
  streamKey: r.stream_key,
  sessionId: r.session_id,
  upToLedgerId: r.up_to_ledger_id,
  coveredCount: r.covered_count,
  summary: r.summary,
  summaryText: r.summary_text,
  label: r.label,
  createdAt: r.created_at,
});

export async function latestEpochHandoff(sql: Sql, sessionId: SessionId): Promise<EpochHandoffRecord | null> {
  const [row] = await sql.rows<HandoffRow>(
    `SELECT id, stream_key, session_id, up_to_ledger_id, covered_count, summary, summary_text, label, created_at
     FROM epoch_handoffs
     WHERE session_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [sessionId],
  );
  return row ? toRecord(row) : null;
}

export interface SaveEpochHandoffInput {
  readonly sessionId: SessionId;
  readonly upToLedgerId: LedgerId;
  readonly summary: EpochHandoffSummary;
}

/**
 * Records a cache-safe epoch checkpoint covering messages up to `upToLedgerId` and links
 * flattened `derives` lineage so `forget()` atomically erases it if any source row is deleted.
 */
export async function writeEpochHandoff(tx: Tx, input: SaveEpochHandoffInput): Promise<EpochHandoffRecord | null> {
  const [sess] = await tx.rows<{ stream_key: string; cut_at: string | null }>(
    'SELECT stream_key, cut_at FROM sessions WHERE id = $1 FOR SHARE',
    [input.sessionId],
  );
  if (!sess || sess.cut_at !== null) return null;

  const rows = await tx.rows<{ id: LedgerId; label: Label }>(
    'SELECT id, label FROM ledger_active WHERE session_id = $1 ORDER BY at, id',
    [input.sessionId],
  );
  const cutoffIdx = rows.findIndex((r) => r.id === input.upToLedgerId);
  if (cutoffIdx === -1) return null;

  const covered = rows.slice(0, cutoffIdx + 1);
  const coveredCount = covered.length;
  const label: Label = covered.some((r) => r.label === 'external') ? 'external' : 'assistant';
  const summaryText = formatEpochHandoff(input.summary, coveredCount, label);

  const [saved] = await tx.rows<HandoffRow>(
    `INSERT INTO epoch_handoffs (stream_key, session_id, up_to_ledger_id, covered_count, summary, summary_text, label)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, stream_key, session_id, up_to_ledger_id, covered_count, summary, summary_text, label, created_at`,
    [sess.stream_key, input.sessionId, input.upToLedgerId, coveredCount, JSON.stringify(input.summary), summaryText, label],
  );

  const coveredIds = covered.map((r) => r.id);
  const cardRows = await tx.rows<{ root_card_id: string }>(
    "SELECT DISTINCT root_card_id FROM derives WHERE child_kind = 'ledger' AND child_id = ANY($1::uuid[]) AND root_card_id IS NOT NULL",
    [coveredIds],
  );
  const roots = {
    ledger: [...new Set(coveredIds)].sort(),
    cards: [...new Set(cardRows.map((c) => c.root_card_id))].sort(),
  } as unknown as RootSources;

  await writeDerives(tx, 'epoch_handoff', saved!.id, roots);
  return toRecord(saved!);
}
