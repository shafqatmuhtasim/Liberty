/**
 * The checked delivery loop. It sends only what the engine lets it claim, one attempt at a time, and reports back
 * exactly what the provider said. It never decides, never approves, and never marks anything sent at a destination.
 */
import type { DecisionsExecutorPort, DecisionView, ReadbackResult, ReceiptInput, WorkItem } from '@liberty/engine';
import type { EffectResult, Integrations } from '../integrations';
import type { DecisionAccounts } from './accounts';
import type { Observer } from './observe';
import { outcomeOf, readbackOfReconcile, stageOf } from './outcomes';

const DISPATCH_MS = 60_000;
const READ_MS = 30_000;
const BATCH = 10;

export interface DeliveryDeps {
  readonly executor: DecisionsExecutorPort;
  readonly integrations: Pick<Integrations, 'dispatch' | 'reconcile' | 'read'>;
  readonly accounts: Pick<DecisionAccounts, 'refresh'>;
  readonly observe: Observer;
  readonly log?: (line: string) => void;
  /** How long a destination-side record is left alone between reads. */
  readonly quietMs?: number;
}

export interface TickReport {
  readonly delivered: number;
  readonly refused: number;
  readonly checked: number;
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

const unknown = (reason: string): ReadbackResult => ({ kind: 'unknown', reason });

/** A draft the dashboard still holds is waiting on a person; its absence is a withdrawal, never a send. */
async function reviewState(item: WorkItem, integrations: DeliveryDeps['integrations'], signal: AbortSignal): Promise<ReadbackResult> {
  const draftId = item.receipt?.remoteId;
  if (item.operation !== 'add_draft' || draftId === undefined || draftId === null) return unknown('There is nothing to read back for this record.');
  const lead = await integrations.read('get_lead', { lead_id: item.target.id }, signal);
  const draft = lead.drafts.find((d) => d.id === draftId);
  return draft === undefined ? { kind: 'absent' } : { kind: 'present', receipt: { remoteId: draft.id, remoteStatus: draft.status }, stage: stageOf(draft.status), attributed: true };
}

function receiptOfResult(result: unknown): ReceiptInput | undefined {
  const inner = isRecord(result) && isRecord(result['value']) ? result['value'] : result;
  const id = isRecord(inner) && (typeof inner['id'] === 'string' || typeof inner['id'] === 'number') ? String(inner['id']) : null;
  return id === null ? undefined : { remoteId: id, summary: 'Approved in the dashboard' };
}

async function approvalState(item: WorkItem, integrations: DeliveryDeps['integrations'], signal: AbortSignal): Promise<ReadbackResult> {
  const approvalId = item.receipt?.approvalId;
  if (approvalId === undefined || approvalId === null) return unknown('The dashboard approval is not known.');
  const approval = await integrations.read('get_approval_status', { approval_id: approvalId }, signal);
  const receipt = approval.status === 'approved' ? receiptOfResult(approval.result) : undefined;
  const message = typeof approval.result === 'string' ? approval.result.slice(0, 200) : undefined;
  return { kind: 'approval', status: approval.status, ...(receipt === undefined ? {} : { receipt }), ...(message === undefined ? {} : { message }) };
}

async function readback(item: WorkItem, deps: DeliveryDeps, signal: AbortSignal): Promise<ReadbackResult> {
  try {
    if (item.effect === 'awaiting_review') return await reviewState(item, deps.integrations, signal);
    if (item.effect === 'provider_pending') return await approvalState(item, deps.integrations, signal);
    return readbackOfReconcile(await deps.integrations.reconcile({ provider: item.provider, operation: item.operation, payload: item.payload, operationKey: item.operationKey, account: item.account, signal }));
  } catch (error) {
    return unknown(error instanceof Error ? error.message.slice(0, 200) : 'The destination could not be read.');
  }
}

export interface Delivery {
  tick(): Promise<TickReport>;
  /** Reads the destination now for one decision that is waiting on it. */
  check(id: string): Promise<DecisionView | null>;
}

export function createDelivery(deps: DeliveryDeps): Delivery {
  const { executor } = deps;
  const log = deps.log ?? (() => undefined);

  async function deliver(item: WorkItem): Promise<boolean> {
    const observed = await deps.observe(item, AbortSignal.timeout(READ_MS)).catch(() => undefined);
    const claim = await executor.claim(item.id, item.hash, observed);
    if (claim.kind === 'refused') {
      log(`decision ${item.id} not sent: ${claim.why}`);
      return false;
    }
    const { run } = claim;
    const result = await deps.integrations
      .dispatch({ provider: run.provider, operation: run.operation, payload: run.payload, operationKey: run.operationKey, account: run.account, signal: AbortSignal.timeout(DISPATCH_MS) })
      .catch((): EffectResult => ({ status: 'unknown', code: 'provider_error', message: 'The send ended unexpectedly. It may have gone through.', retrySafe: false }));
    await executor.settle(run.id, run.token, outcomeOf(result));
    return true;
  }

  async function check(id: string): Promise<DecisionView | null> {
    const item = await executor.item(id);
    if (item === null || item.status !== 'approved') return null;
    return executor.readback(id, await readback(item, deps, AbortSignal.timeout(READ_MS)));
  }

  async function tick(): Promise<TickReport> {
    await deps.accounts.refresh(AbortSignal.timeout(READ_MS)).catch((error: unknown) => log(`accounts not refreshed: ${error instanceof Error ? error.message : String(error)}`));
    await executor.sweep();
    let delivered = 0;
    let refused = 0;
    for (const item of await executor.queued(BATCH)) {
      if (await deliver(item)) delivered += 1;
      else refused += 1;
    }
    const watched = await executor.watched(deps.quietMs ?? 30_000, BATCH);
    for (const item of watched) await check(item.id);
    return { delivered, refused, checked: watched.length };
  }

  return { tick, check };
}
