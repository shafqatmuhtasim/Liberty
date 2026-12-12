/** Translates what an adapter reports into what a decision records. Anything not clearly one thing is uncertain. */
import type { EffectOutcome, ReadbackResult, ReceiptInput, RemoteStage } from '@liberty/engine';
import type { EffectResult, ReconcileResult, Receipt } from '../integrations';

const receiptOf = (r: Receipt): ReceiptInput => ({
  remoteId: r.id,
  remoteUrl: r.url ?? null,
  remoteStatus: typeof r.detail['status'] === 'string' ? r.detail['status'] : null,
  summary: `${r.provider} ${r.operation} as ${r.account}`,
});

/** Only the destination's own refusal is a dashboard denial; Liberty-side refusals are authorization failures. */
const denialReason = (code: string): 'dashboard' | 'authorization' => (code === 'forbidden' ? 'dashboard' : 'authorization');

type Mapper<K extends EffectResult['status']> = (result: Extract<EffectResult, { status: K }>) => EffectOutcome;

const OUTCOME: { readonly [K in EffectResult['status']]: Mapper<K> } = {
  done: (r) => ({ kind: 'applied', receipt: receiptOf(r.receipt) }),
  duplicate: (r) => ({ kind: 'existing', receipt: { remoteId: r.existing.id, remoteStatus: r.existing.stage ?? null, summary: r.existing.summary } }),
  pending_approval: (r) => ({ kind: 'pending_approval', approvalId: r.approvalId }),
  denied: (r) => ({ kind: 'denied', message: r.message, reason: denialReason(r.code) }),
  failed: (r) => (r.retryable ? { kind: 'unavailable', message: r.message } : { kind: 'invalid', message: r.message }),
  unknown: (r) => ({ kind: 'uncertain', message: r.message }),
};

export const outcomeOf = (result: EffectResult): EffectOutcome => (OUTCOME[result.status] as (r: EffectResult) => EffectOutcome)(result);

const STAGE: Readonly<Record<string, RemoteStage>> = { pending: 'awaiting_review', approved: 'approved', sent: 'sent', rejected: 'rejected' };

export const stageOf = (status: string): RemoteStage => STAGE[status] ?? 'unknown';

export function readbackOfReconcile(result: ReconcileResult): ReadbackResult {
  switch (result.status) {
    case 'applied':
      return { kind: 'present', receipt: receiptOf(result.receipt), stage: stageOf(String(result.receipt.detail['status'] ?? 'pending')), attributed: true };
    case 'duplicate':
      return { kind: 'present', receipt: { remoteId: result.existing.id, remoteStatus: result.existing.stage ?? null, summary: result.existing.summary }, stage: 'unknown', attributed: false };
    case 'not_applied':
      return { kind: 'absent' };
    case 'unknown':
      return { kind: 'unknown', reason: result.message, retrySafe: result.retrySafe };
  }
}
