import { IntegrationError, type FetchLike } from './types';

export interface HttpLimits {
  readonly timeoutMs: number;
  readonly maxBytes: number;
}

export const DEFAULT_LIMITS: HttpLimits = { timeoutMs: 15_000, maxBytes: 2_000_000 };

export interface HttpResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
}

export interface HttpRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|(?:[^.]+\.)+ts\.net)$/i;

/** An operator-supplied endpoint: https anywhere, plain http only on loopback, a private range or a tailnet. No credentials in the URL. */
export function checkEndpoint(raw: string, label: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new IntegrationError('not_configured', `${label} is not a valid URL.`);
  }
  if (url.username !== '' || url.password !== '') throw new IntegrationError('not_configured', `${label} must not contain credentials.`);
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:' && PRIVATE_HOST.test(url.hostname)) return url;
  throw new IntegrationError('not_configured', `${label} must use https (http is only accepted on a private network).`);
}

/** Replaces every occurrence of a known credential, so provider text echoed back cannot leak one. */
export function scrub(text: string, secrets: readonly string[]): string {
  return secrets.reduce((out, secret) => (secret.length >= 4 ? out.split(secret).join('[redacted]') : out), text);
}

function failureOf(error: unknown, caller: AbortSignal, timeout: AbortSignal, host: string): IntegrationError {
  if (error instanceof IntegrationError) return error;
  if (caller.aborted) return new IntegrationError('aborted', 'The request was cancelled while in flight.');
  if (timeout.aborted) return new IntegrationError('timeout', `${host} did not answer in time.`);
  return new IntegrationError('unavailable', `Could not reach ${host}.`);
}

async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new IntegrationError('invalid_response', 'The response was larger than this connector accepts.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * One bounded round trip. Redirects are refused, so a bearer token is never forwarded to another origin; the body is capped;
 * and every failure carries a fixed message naming only the host. Whether the peer saw the request is unknowable here, so a
 * caller that writes must treat a thrown error as ambiguous unless it is marked retryable (cancelled before send, or rate limited).
 */
export async function sendHttp(fetchImpl: FetchLike, request: HttpRequest, signal: AbortSignal, limits: HttpLimits): Promise<HttpResponse> {
  const timeout = AbortSignal.timeout(limits.timeoutMs);
  const host = new URL(request.url).host;
  if (signal.aborted) throw new IntegrationError('aborted', 'The request was cancelled.', true);
  try {
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body === undefined ? {} : { body: request.body }),
      redirect: 'error',
      signal: AbortSignal.any([signal, timeout]),
    });
    return { status: response.status, headers: response.headers, text: await readCapped(response, limits.maxBytes) };
  } catch (error) {
    throw failureOf(error, signal, timeout, host);
  }
}

export function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new IntegrationError('invalid_response', `${what} did not return JSON.`);
  }
}

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A short, credential-free reason for a non-2xx answer. */
export function statusFailure(status: number, host: string, secrets: readonly string[], body: string): IntegrationError {
  const detail = scrub(body.replace(/\s+/g, ' ').slice(0, 160), secrets);
  if (status === 401) return new IntegrationError('unauthorized', `${host} rejected the credential.`);
  if (status === 403) return new IntegrationError('forbidden', `${host} refused this credential access to the request.`);
  if (status === 429) return new IntegrationError('rate_limited', `${host} is rate limiting requests.`, true);
  const text = `${host} answered ${String(status)}${detail ? `: ${detail}` : ''}.`;
  return status >= 400 && status < 500 && status !== 408 ? new IntegrationError('rejected', text) : new IntegrationError('provider_error', text);
}
