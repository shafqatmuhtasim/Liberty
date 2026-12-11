import { createHash } from 'node:crypto';
import { isRecord } from './http';
import { IntegrationError, type EffectProvider, type EffectResult, type IntegrationSettings, type ReconcileResult } from './types';

/** What an adapter hands the dispatcher for one call, after the dispatcher has bound the account. */
export interface AdapterContext {
  readonly operationKey: string;
  readonly signal: AbortSignal;
  readonly account: string;
}

/** One validated operation, ready to send or to read back. */
export interface BoundOp {
  send(ctx: AdapterContext): Promise<EffectResult>;
  reconcile(ctx: AdapterContext): Promise<ReconcileResult>;
}

export interface OpSpec<T> {
  /** Validates and normalises the payload. Throws `invalid_input` or `not_allowed`; never touches the network. */
  prepare(payload: unknown): T;
  send(prepared: T, ctx: AdapterContext): Promise<EffectResult>;
  reconcile(prepared: T, ctx: AdapterContext): Promise<ReconcileResult>;
}

export type OpFactory = (payload: unknown) => BoundOp;

export function defineOp<T>(spec: OpSpec<T>): OpFactory {
  return (payload) => {
    const prepared = spec.prepare(payload);
    return { send: (ctx) => spec.send(prepared, ctx), reconcile: (ctx) => spec.reconcile(prepared, ctx) };
  };
}

export interface EffectAdapter {
  readonly provider: EffectProvider;
  /** The only operations this provider can be asked to perform right now. Everything else is refused. */
  operations(): readonly string[];
  operation(name: string): OpFactory | undefined;
  /** Whether repeating a send with the same operation key is harmless after an ambiguous outcome. */
  readonly retrySafe: boolean;
  configured(): boolean;
  /** Checks the credential against the provider right now and returns the account it acts as. */
  account(signal: AbortSignal): Promise<string>;
  /** Every credential this adapter holds, so nothing echoed back can carry one. */
  secrets(): readonly string[];
}

/** The two lookups an adapter with a fixed set of operations needs. */
export function fixedOps(table: Readonly<Record<string, OpFactory>>): Pick<EffectAdapter, 'operations' | 'operation'> {
  return { operations: () => Object.keys(table), operation: (name) => (Object.hasOwn(table, name) ? table[name] : undefined) };
}

export const sha = (text: string, length = 32): string => createHash('sha256').update(text).digest('hex').slice(0, length);

export function secretOf(settings: IntegrationSettings, name: string): string {
  return settings.getConnectorSecret(name).trim();
}

export function listOf(settings: IntegrationSettings, name: string): string[] {
  return secretOf(settings, name)
    .split(/[\s,;]+/)
    .filter((each) => each !== '');
}

export function done(receipt: Parameters<typeof receiptOf>[0]): EffectResult {
  return { status: 'done', receipt: receiptOf(receipt) };
}

export function receiptOf(input: {
  readonly provider: EffectProvider;
  readonly operation: string;
  readonly id: string;
  readonly account: string;
  readonly url?: string | undefined;
  readonly detail?: Readonly<Record<string, string | number | boolean | null>>;
}) {
  return { provider: input.provider, operation: input.operation, id: input.id, account: input.account, ...(input.url ? { url: input.url } : {}), detail: input.detail ?? {} };
}

/** A required text field with a size cap. */
export function requireText(source: Readonly<Record<string, unknown>>, key: string, max: number): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim() === '') throw new IntegrationError('invalid_input', `"${key}" is required.`);
  if (value.length > max) throw new IntegrationError('invalid_input', `"${key}" is longer than ${String(max)} characters.`);
  return value;
}

export function asPayload(payload: unknown, allowed: readonly string[]): Readonly<Record<string, unknown>> {
  if (!isRecord(payload)) throw new IntegrationError('invalid_input', 'The payload must be an object.');
  const stray = Object.keys(payload).find((key) => !allowed.includes(key));
  if (stray) throw new IntegrationError('invalid_input', `The payload has an unsupported field "${stray}".`);
  return payload;
}

/** Whether `value` is on an operator's allowlist: an exact entry, or an `@domain` / bare-domain entry for addresses. */
export function listed(value: string, allowed: readonly string[]): boolean {
  const lower = value.toLowerCase();
  const domain = lower.split('@')[1] ?? '';
  return allowed.some((entry) => {
    const each = entry.toLowerCase().replace(/^@/, '');
    return each === lower || (domain !== '' && each === domain);
  });
}

/** Maps an error thrown while writing to what the owner should be told. */
export function writeFailure(error: unknown, retrySafe: boolean, secrets: readonly string[]): EffectResult {
  if (!(error instanceof IntegrationError)) return { status: 'unknown', code: 'provider_error', message: 'The call ended unexpectedly. Check the destination before trying again.', retrySafe };
  const message = secrets.reduce((text, secret) => (secret.length >= 4 ? text.split(secret).join('[redacted]') : text), error.message);
  if (REFUSED.has(error.code)) return { status: 'denied', code: error.code, message };
  if (error.code === 'rejected') return { status: 'failed', code: error.code, message, retryable: false };
  if (error.retryable) return { status: 'failed', code: error.code, message, retryable: true };
  return { status: 'unknown', code: error.code, message: `${message} It may have been applied.`, retrySafe };
}

/** Failures that mean the provider or this module refused, so nothing took effect. */
const REFUSED: ReadonlySet<string> = new Set(['not_configured', 'not_allowed', 'unauthorized', 'forbidden', 'account_mismatch', 'invalid_input']);

/** Failures that happen before anything is sent: the owner can retry. */
export function precheckFailure(error: unknown, secrets: readonly string[]): EffectResult {
  if (!(error instanceof IntegrationError)) return { status: 'failed', code: 'provider_error', message: 'The check before sending ended unexpectedly.', retryable: true };
  const message = secrets.reduce((text, secret) => (secret.length >= 4 ? text.split(secret).join('[redacted]') : text), error.message);
  if (error.code === 'invalid_input' || error.code === 'rejected') return { status: 'failed', code: error.code, message, retryable: false };
  if (REFUSED.has(error.code)) return { status: 'denied', code: error.code, message };
  return { status: 'failed', code: error.code, message, retryable: true };
}
