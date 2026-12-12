import type { Tx } from '../db/pool';
import type { Origin } from './model';

/** A resumed agreement must first have a complete dashboard read in its new epoch.
 * Check in the same transaction as proposal or dispatch. */
export async function pipelineReady(tx: Tx, origin: Origin, requestId: string): Promise<boolean> {
  if (origin.kind !== 'pipeline' || !origin.ref) return true;
  const rows = await tx.rows(
    `SELECT 1 FROM review_items i
      JOIN responsibilities r ON r.id = i.responsibility_id
      JOIN responsibility_state s ON s.responsibility_id = r.id
      WHERE i.id::text = $1 AND i.follow_up->>'operationKey' = $2
        AND (i.status = 'open' OR i.resolution = 'follow_up_proposed')
        AND r.status = 'active' AND r.terms->'scopes'->'actions' ? 'propose_follow_up'
        AND s.consecutive_failures = 0
        AND EXISTS (SELECT 1 FROM checks c WHERE c.responsibility_id = r.id
          AND c.epoch = r.epoch AND c.outcome IN ('changed', 'unchanged'))`,
    [origin.ref, requestId],
  );
  return rows.length > 0;
}

/** Leave claimed deliveries alone. Their remote outcome still needs reconciliation. */
export async function cancelPipelineDecisions(tx: Tx, id: string, at: string): Promise<void> {
  await tx.rows(
    `WITH cancelled AS (
       UPDATE decisions d SET status = 'cancelled', decided_at = $2, updated_at = $2
       FROM review_items i
       WHERE i.responsibility_id = $1 AND d.origin->>'kind' = 'pipeline'
         AND d.origin->>'ref' = i.id::text AND d.effect = 'none' AND d.status IN ('pending','approved')
       RETURNING d.id
     )
     INSERT INTO decision_events (decision_id, at, kind, actor, detail)
     SELECT id, $2, 'cancelled', 'system', '{"reason":"responsibility_ended"}'::jsonb FROM cancelled`,
    [id, at],
  );
}
