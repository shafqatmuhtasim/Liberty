import { randomUUID } from 'node:crypto';

export type BrowserApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired';

export interface BrowserApprovalRecord {
  readonly approvalId: string;
  readonly sessionId: string;
  readonly action: string;
  readonly reason: string;
  readonly url: string;
  readonly targetLabel: string;
  readonly createdAt: string;
  readonly status: BrowserApprovalStatus;
}

export type BrowserApprovalOutcome = 'approved' | 'denied' | 'timeout' | 'aborted';

export type BrowserApprovalResolveResult =
  | { readonly ok: true; readonly record: BrowserApprovalRecord }
  | { readonly ok: false; readonly code: 'not_found' | 'already_resolved'; readonly record?: BrowserApprovalRecord };

export interface BrowserApprovalGate {
  request(
    meta: {
      readonly sessionId: string;
      readonly action: string;
      readonly reason: string;
      readonly url: string;
      readonly targetLabel: string;
    },
    signal?: AbortSignal,
    timeoutMs?: number,
  ): {
    readonly approvalId: string;
    readonly record: BrowserApprovalRecord;
    readonly wait: Promise<BrowserApprovalOutcome>;
  };
  resolve(approvalId: string, decision: 'approved' | 'denied'): BrowserApprovalResolveResult;
  get(approvalId: string): BrowserApprovalRecord | undefined;
  listPending(): readonly BrowserApprovalRecord[];
  dispose(): void;
}

interface PendingEntry {
  record: BrowserApprovalRecord;
  readonly finish: (outcome: BrowserApprovalOutcome, nextStatus: BrowserApprovalStatus) => void;
}

const DEFAULT_APPROVAL_TIMEOUT_MS = 120_000;

/** Ephemeral single-use gate that pauses sensitive Playwright actions until the owner taps Allow or Deny. */
export function createBrowserApprovalGate(options?: { readonly defaultTimeoutMs?: number }): BrowserApprovalGate {
  const defaultTimeoutMs = options?.defaultTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS;
  const entries = new Map<string, PendingEntry>();

  const request: BrowserApprovalGate['request'] = (meta, signal, timeoutMs) => {
    const approvalId = randomUUID();
    const record: BrowserApprovalRecord = {
      approvalId,
      sessionId: meta.sessionId,
      action: meta.action,
      reason: meta.reason,
      url: meta.url,
      targetLabel: meta.targetLabel,
      createdAt: new Date().toISOString(),
      status: 'pending',
    };

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let abortHandler: (() => void) | null = null;
    let resolveWait!: (outcome: BrowserApprovalOutcome) => void;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (signal && abortHandler) {
        signal.removeEventListener('abort', abortHandler);
        abortHandler = null;
      }
    };

    const finish = (outcome: BrowserApprovalOutcome, nextStatus: BrowserApprovalStatus) => {
      if (settled) return;
      settled = true;
      cleanup();
      const entry = entries.get(approvalId);
      if (entry) {
        entry.record = { ...entry.record, status: nextStatus };
      }
      resolveWait(outcome);
    };

    entries.set(approvalId, { record, finish });

    const wait = new Promise<BrowserApprovalOutcome>((resolvePromise) => {
      resolveWait = resolvePromise;
      if (signal?.aborted) {
        finish('aborted', 'expired');
        return;
      }
      if (signal) {
        abortHandler = () => finish('aborted', 'expired');
        signal.addEventListener('abort', abortHandler, { once: true });
      }
      const effectiveMs = Math.max(10, timeoutMs ?? defaultTimeoutMs);
      timer = setTimeout(() => {
        finish('timeout', 'expired');
      }, effectiveMs);
      timer.unref?.();
    });

    return { approvalId, record, wait };
  };

  const resolve: BrowserApprovalGate['resolve'] = (approvalId, decision) => {
    const entry = entries.get(approvalId);
    if (!entry) return { ok: false, code: 'not_found' };
    if (entry.record.status !== 'pending') {
      return { ok: false, code: 'already_resolved', record: entry.record };
    }
    entry.finish(decision, decision);
    return { ok: true, record: entry.record };
  };

  return {
    request,
    resolve,
    get: (approvalId) => entries.get(approvalId)?.record,
    listPending: () => [...entries.values()].map((e) => e.record).filter((r) => r.status === 'pending'),
    dispose: () => {
      for (const entry of entries.values()) {
        if (entry.record.status === 'pending') {
          entry.finish('denied', 'expired');
        }
      }
    },
  };
}
