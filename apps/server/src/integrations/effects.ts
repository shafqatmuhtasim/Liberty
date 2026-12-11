import { precheckFailure, writeFailure, type BoundOp, type EffectAdapter } from './effect-kit';
import { IntegrationError, type EffectRequest, type EffectResult, type ReconcileResult } from './types';

/**
 * The only way an external effect leaves Liberty. It is called after authorization and re-checks nothing about the
 * owner's decision; what it does check is everything that can have changed since: that the provider and operation
 * are on this module's allowlist, that the payload is valid, that the credential still belongs to the account the
 * decision named, and that the request was not cancelled. It never throws for a provider problem: an answer is
 * always one of the `EffectResult` cases, and `unknown` means "reconcile before trying again".
 */

const OPERATION_KEY = /^[\x21-\x7e]{8,200}$/;

type Prepared =
  | { readonly ok: true; readonly adapter: EffectAdapter; readonly bound: BoundOp }
  | { readonly ok: false; readonly result: EffectResult };

const refused = (code: IntegrationError['code'], message: string): Prepared => ({ ok: false, result: { status: 'denied', code, message } });

function prepare(adapters: ReadonlyMap<string, EffectAdapter>, request: EffectRequest): Prepared {
  if (!OPERATION_KEY.test(request.operationKey)) return { ok: false, result: { status: 'failed', code: 'invalid_input', message: 'The operation key must be 8 to 200 visible characters.', retryable: false } };
  const adapter = adapters.get(request.provider);
  if (!adapter) return refused('not_allowed', `Liberty has no integration called "${request.provider}".`);
  const factory = adapter.operation(request.operation);
  if (!factory) return refused('not_allowed', `Liberty does not perform "${request.operation}" on ${request.provider}.`);
  try {
    return { ok: true, adapter, bound: factory(request.payload) };
  } catch (error) {
    return { ok: false, result: precheckFailure(error, adapter.secrets()) };
  }
}

async function bind(adapter: EffectAdapter, request: EffectRequest): Promise<{ readonly account: string } | { readonly result: EffectResult }> {
  try {
    const account = await adapter.account(request.signal);
    if (request.account !== undefined && request.account !== account) {
      return { result: { status: 'denied', code: 'account_mismatch', message: 'The connected account is not the one this decision was made for.' } };
    }
    return { account };
  } catch (error) {
    return { result: precheckFailure(error, adapter.secrets()) };
  }
}

export interface EffectDispatcher {
  dispatch(request: EffectRequest): Promise<EffectResult>;
  /** Reads the provider back to learn whether an earlier, ambiguous dispatch took effect. Never writes. */
  reconcile(request: EffectRequest): Promise<ReconcileResult>;
  accountOf(provider: string, signal: AbortSignal): Promise<string>;
}

export function createEffectDispatcher(adapters: ReadonlyMap<string, EffectAdapter>): EffectDispatcher {
  async function dispatch(request: EffectRequest): Promise<EffectResult> {
    const prepared = prepare(adapters, request);
    if (!prepared.ok) return prepared.result;
    const { adapter, bound } = prepared;
    const account = await bind(adapter, request);
    if ('result' in account) return account.result;
    if (request.signal.aborted) return { status: 'failed', code: 'aborted', message: 'The request was cancelled before it was sent.', retryable: true };
    try {
      return await bound.send({ operationKey: request.operationKey, signal: request.signal, account: account.account });
    } catch (error) {
      return writeFailure(error, adapter.retrySafe, adapter.secrets());
    }
  }

  async function reconcile(request: EffectRequest): Promise<ReconcileResult> {
    const prepared = prepare(adapters, request);
    if (!prepared.ok) return { status: 'unknown', message: describe(prepared.result), retrySafe: false };
    const account = await bind(prepared.adapter, request);
    if ('result' in account) return { status: 'unknown', message: describe(account.result), retrySafe: false };
    try {
      return await prepared.bound.reconcile({ operationKey: request.operationKey, signal: request.signal, account: account.account });
    } catch (error) {
      const failed = writeFailure(error, prepared.adapter.retrySafe, prepared.adapter.secrets());
      return { status: 'unknown', message: describe(failed), retrySafe: false };
    }
  }

  async function accountOf(provider: string, signal: AbortSignal): Promise<string> {
    const adapter = adapters.get(provider);
    if (!adapter) throw new IntegrationError('not_allowed', `Liberty has no integration called "${provider}".`);
    return adapter.account(signal);
  }

  return { dispatch, reconcile, accountOf };
}

function describe(result: EffectResult): string {
  return 'message' in result ? result.message : 'The provider could not be checked.';
}
