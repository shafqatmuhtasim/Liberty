import { createHash, randomBytes } from 'node:crypto';
import type { FetchLike } from './types';

export type ConnectorOAuthFlow = 'github_device' | 'google_pkce' | 'discord_bot' | 'manual';

export interface PublicConnectorOAuth {
  readonly flow: ConnectorOAuthFlow;
  readonly ready: boolean;
  readonly clientId: string;
  readonly hasClientSecret: boolean;
  readonly hasRefreshToken: boolean;
  readonly expiresAt: string | null;
  readonly account: string | null;
  readonly callbackPath?: string;
}

export type OAuthStartResult =
  | {
      readonly kind: 'device';
      readonly flowId: string;
      readonly userCode: string;
      readonly verificationUri: string;
      readonly expiresIn: number;
      readonly interval: number;
    }
  | {
      readonly kind: 'pkce';
      readonly flowId: string;
      readonly authorizeUrl: string;
      readonly redirectUri: string;
      readonly expiresIn: number;
    }
  | {
      readonly kind: 'discord_bot';
      readonly inviteUrl: string;
    };

export type OAuthPollResult =
  | { readonly status: 'pending'; readonly interval?: number }
  | { readonly status: 'connected'; readonly account: string | null }
  | { readonly status: 'error'; readonly error: string };

export interface OAuthCallbackOutcome {
  readonly ok: boolean;
  readonly connectorId: string | null;
  readonly account?: string | null;
  readonly message: string;
}

export interface OAuthStartInput {
  readonly clientId?: string;
  readonly clientSecret?: string;
  readonly origin?: string;
}

export interface OAuthSettingsStore {
  getConnectorSecret(name: string): string;
  updateConnectorSecrets(patch: unknown): unknown;
}

export interface ConnectorOAuthDeps {
  readonly settings: OAuthSettingsStore;
  readonly fetch?: FetchLike;
  readonly now?: () => number;
  readonly onConnected?: (connectorId: string) => void;
}

export interface ConnectorOAuthManager {
  start(connectorId: string, input?: OAuthStartInput): Promise<OAuthStartResult>;
  poll(connectorId: string, flowId: string): Promise<OAuthPollResult>;
  completeManual(connectorId: string, flowId: string, codeOrUrl: string): Promise<{ readonly ok: true; readonly account: string | null }>;
  handleCallback(query: {
    readonly state?: string;
    readonly code?: string;
    readonly error?: string;
    readonly errorDescription?: string;
  }): Promise<OAuthCallbackOutcome>;
  ensureFreshGoogleToken(provider: 'gmail' | 'gcal', signal?: AbortSignal): Promise<void>;
  disconnect(connectorId: string): void;
  renderCallbackHtml(result: OAuthCallbackOutcome): string;
}

const DEVICE_TTL_MS = 15 * 60_000;
const PKCE_TTL_MS = 10 * 60_000;
const COMPLETED_GRACE_MS = 2 * 60_000;
const REFRESH_SKEW_MS = 5 * 60_000;

const KNOWN_CONNECTORS = new Set(['github', 'gmail', 'gcal', 'discord', 'zitemaker-crm', 'zitemaker', 'mcp']);
const DISCORD_SNOWFLAKE = /^\d{15,25}$/;

const GOOGLE_SCOPES: Readonly<Record<'gmail' | 'gcal', string>> = {
  gmail: [
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.compose',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/userinfo.email',
  ].join(' '),
  gcal: [
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/userinfo.email',
  ].join(' '),
};

const GOOGLE_KEYS: Readonly<
  Record<
    'gmail' | 'gcal',
    { readonly access: string; readonly refresh: string; readonly expiresAt: string; readonly account: string }
  >
> = {
  gmail: {
    access: 'GMAIL_ACCESS_TOKEN',
    refresh: 'GMAIL_REFRESH_TOKEN',
    expiresAt: 'GMAIL_TOKEN_EXPIRES_AT',
    account: 'GMAIL_ACCOUNT',
  },
  gcal: {
    access: 'GCAL_ACCESS_TOKEN',
    refresh: 'GCAL_REFRESH_TOKEN',
    expiresAt: 'GCAL_TOKEN_EXPIRES_AT',
    account: 'GCAL_ACCOUNT',
  },
};

type PendingFlow =
  | {
      readonly kind: 'device';
      readonly connectorId: 'github';
      readonly flowId: string;
      readonly clientId: string;
      readonly deviceCode: string;
      interval: number;
      readonly expiresAt: number;
    }
  | {
      readonly kind: 'pkce';
      readonly connectorId: 'gmail' | 'gcal';
      readonly flowId: string;
      readonly clientId: string;
      readonly clientSecret: string;
      readonly codeVerifier: string;
      readonly redirectUri: string;
      readonly expiresAt: number;
      consuming?: boolean;
      result?: OAuthPollResult;
      completedAt?: number;
    };

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validateOrigin(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new TypeError('Origin URL is invalid.');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username !== '' ||
    url.password !== '' ||
    (url.pathname !== '' && url.pathname !== '/') ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new TypeError('Origin URL must be an http/https origin with no path, query, or credentials.');
  }
  return url.origin;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sha256Base64Url(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('base64url');
}

function parseCodeInput(rawInput: string, expectedFlowId: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) throw new TypeError('Paste the callback URL or authorization code from Google.');

  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('code=')) {
    let params: URLSearchParams;
    if (/^https?:\/\//i.test(trimmed)) {
      let url: URL;
      try {
        url = new URL(trimmed);
      } catch {
        throw new TypeError('The pasted redirect URL could not be parsed.');
      }
      params = url.searchParams;
    } else {
      params = new URLSearchParams(trimmed.replace(/^\?/, ''));
    }

    const err = params.get('error');
    if (err) {
      const desc = params.get('error_description');
      throw new TypeError(desc ? `${err}: ${desc}` : `Google sign-in refused: ${err}`);
    }
    const state = params.get('state')?.trim();
    if (state && state !== expectedFlowId) {
      throw new TypeError('That callback belongs to a different sign-in attempt. Start a new flow and try again.');
    }
    const code = params.get('code')?.trim() ?? '';
    if (!code) throw new TypeError('No authorization code was found in that redirect URL.');
    return code;
  }

  return trimmed;
}

function awaitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('Aborted'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('Aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Manages interactive OAuth / Device Flows and offline token auto-refresh for external connectors.
 */
export function createConnectorOAuthManager(deps: ConnectorOAuthDeps): ConnectorOAuthManager {
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const flows = new Map<string, PendingFlow>();
  const refreshInFlight = new Map<'gmail' | 'gcal', Promise<void>>();

  const pruneFlows = () => {
    const t = now();
    for (const [id, flow] of flows) {
      if (flow.kind === 'pkce' && flow.completedAt !== undefined) {
        if (t - flow.completedAt > COMPLETED_GRACE_MS) flows.delete(id);
      } else if (flow.expiresAt <= t) {
        flows.delete(id);
      }
    }
  };

  async function exchangeGoogleCode(
    connectorId: 'gmail' | 'gcal',
    code: string,
    codeVerifier: string,
    redirectUri: string,
    clientId: string,
    clientSecret: string,
  ): Promise<string | null> {
    const body = new URLSearchParams({
      client_id: clientId,
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    if (clientSecret) body.set('client_secret', clientSecret);

    const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(12_000),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!tokenRes.ok || typeof tokenJson['access_token'] !== 'string' || tokenJson['access_token'] === '') {
      const desc = typeof tokenJson['error_description'] === 'string' ? tokenJson['error_description'] : typeof tokenJson['error'] === 'string' ? tokenJson['error'] : `HTTP ${String(tokenRes.status)}`;
      throw new Error(`Google token exchange failed: ${desc}`);
    }

    const accessToken = tokenJson['access_token'];
    const refreshToken = typeof tokenJson['refresh_token'] === 'string' ? tokenJson['refresh_token'].trim() : '';
    const expiresIn = typeof tokenJson['expires_in'] === 'number' && Number.isFinite(tokenJson['expires_in']) && tokenJson['expires_in'] > 0 ? tokenJson['expires_in'] : 3600;
    const expiresAt = new Date(now() + expiresIn * 1000).toISOString();

    let account: string | null = null;
    try {
      const userRes = await fetchImpl('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
        signal: AbortSignal.timeout(5_000),
      });
      if (userRes.ok) {
        const info = (await userRes.json().catch(() => ({}))) as Record<string, unknown>;
        if (typeof info['email'] === 'string' && info['email'].trim() !== '') {
          account = info['email'].trim().toLowerCase();
        }
      }
    } catch {
      // Userinfo email is best-effort metadata only.
    }

    const keys = GOOGLE_KEYS[connectorId];
    const patch: Record<string, string> = {
      [keys.access]: accessToken,
      [keys.expiresAt]: expiresAt,
      ...(refreshToken ? { [keys.refresh]: refreshToken } : {}),
      ...(account ? { [keys.account]: account } : {}),
    };
    deps.settings.updateConnectorSecrets(patch);
    return account;
  }

  return {
    async start(connectorId, input = {}) {
      pruneFlows();
      if (!KNOWN_CONNECTORS.has(connectorId)) throw new Error(`no such connector ${connectorId}`);

      if (connectorId === 'github') {
        if (typeof input.clientId === 'string' && input.clientId.trim() !== '') {
          deps.settings.updateConnectorSecrets({ GITHUB_OAUTH_CLIENT_ID: input.clientId.trim() });
        }
        const clientId = deps.settings.getConnectorSecret('GITHUB_OAUTH_CLIENT_ID');
        if (!clientId) throw new TypeError('Enter your GitHub OAuth App Client ID first.');

        const res = await fetchImpl('https://github.com/login/device/code', {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            accept: 'application/json',
          },
          body: new URLSearchParams({
            client_id: clientId,
            scope: 'repo read:user notifications',
          }).toString(),
          signal: AbortSignal.timeout(10_000),
        });
        const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok || typeof json['device_code'] !== 'string' || typeof json['user_code'] !== 'string' || typeof json['verification_uri'] !== 'string') {
          const desc = typeof json['error_description'] === 'string' ? json['error_description'] : typeof json['error'] === 'string' ? json['error'] : `GitHub returned HTTP ${String(res.status)}`;
          throw new Error(desc);
        }

        const expiresIn = typeof json['expires_in'] === 'number' && json['expires_in'] > 0 ? json['expires_in'] : DEVICE_TTL_MS / 1000;
        const interval = typeof json['interval'] === 'number' && json['interval'] >= 1 ? json['interval'] : 5;
        const flowId = randomBytes(16).toString('hex');
        flows.set(flowId, {
          kind: 'device',
          connectorId: 'github',
          flowId,
          clientId,
          deviceCode: json['device_code'],
          interval,
          expiresAt: now() + expiresIn * 1000,
        });

        return {
          kind: 'device',
          flowId,
          userCode: json['user_code'],
          verificationUri: json['verification_uri'],
          expiresIn,
          interval,
        };
      }

      if (connectorId === 'gmail' || connectorId === 'gcal') {
        if (typeof input.clientId === 'string' && input.clientId.trim() !== '') {
          deps.settings.updateConnectorSecrets({ GOOGLE_OAUTH_CLIENT_ID: input.clientId.trim() });
        }
        if (typeof input.clientSecret === 'string' && !input.clientSecret.startsWith('••••')) {
          deps.settings.updateConnectorSecrets({ GOOGLE_OAUTH_CLIENT_SECRET: input.clientSecret.trim() });
        }
        const clientId = deps.settings.getConnectorSecret('GOOGLE_OAUTH_CLIENT_ID');
        if (!clientId) throw new TypeError('Enter your Google OAuth Client ID first.');
        const clientSecret = deps.settings.getConnectorSecret('GOOGLE_OAUTH_CLIENT_SECRET');
        const origin = validateOrigin(input.origin?.trim() || 'http://127.0.0.1:4180');
        const redirectUri = `${origin}/api/v1/connectors/oauth/callback`;
        const flowId = randomBytes(24).toString('hex');
        const codeVerifier = randomBytes(32).toString('base64url');
        const codeChallenge = sha256Base64Url(codeVerifier);

        flows.set(flowId, {
          kind: 'pkce',
          connectorId,
          flowId,
          clientId,
          clientSecret,
          codeVerifier,
          redirectUri,
          expiresAt: now() + PKCE_TTL_MS,
        });

        const params = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: GOOGLE_SCOPES[connectorId],
          access_type: 'offline',
          prompt: 'consent',
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          state: flowId,
        });

        return {
          kind: 'pkce',
          flowId,
          authorizeUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
          redirectUri,
          expiresIn: PKCE_TTL_MS / 1000,
        };
      }

      if (connectorId === 'discord') {
        const candidate = typeof input.clientId === 'string' && input.clientId.trim() !== '' ? input.clientId.trim() : deps.settings.getConnectorSecret('DISCORD_CLIENT_ID');
        if (!DISCORD_SNOWFLAKE.test(candidate)) {
          throw new TypeError('Enter your Discord Application Client ID (15–25 digits).');
        }
        deps.settings.updateConnectorSecrets({ DISCORD_CLIENT_ID: candidate });
        return {
          kind: 'discord_bot',
          inviteUrl: `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(candidate)}&scope=bot&permissions=68608`,
        };
      }

      throw new TypeError('This connector uses manual API credentials rather than OAuth.');
    },

    async poll(connectorId, flowId) {
      pruneFlows();
      if (!KNOWN_CONNECTORS.has(connectorId)) throw new Error(`no such connector ${connectorId}`);
      const flow = flows.get(flowId);
      if (!flow || flow.connectorId !== connectorId) {
        return { status: 'error', error: 'Sign-in session expired or not found. Start again.' };
      }

      if (flow.kind === 'pkce') {
        if (flow.result) return flow.result;
        if (flow.expiresAt <= now()) {
          flows.delete(flowId);
          return { status: 'error', error: 'Google sign-in timed out. Start again.' };
        }
        return { status: 'pending', interval: 2 };
      }

      if (flow.expiresAt <= now()) {
        flows.delete(flowId);
        return { status: 'error', error: 'GitHub sign-in timed out. Start again.' };
      }

      const res = await fetchImpl('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: new URLSearchParams({
          client_id: flow.clientId,
          device_code: flow.deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const token = typeof json['access_token'] === 'string' ? json['access_token'] : '';

      if (token) {
        let account: string | null = null;
        try {
          const userRes = await fetchImpl('https://api.github.com/user', {
            headers: {
              authorization: `Bearer ${token}`,
              accept: 'application/vnd.github+json',
              'user-agent': 'liberty',
            },
            signal: AbortSignal.timeout(5_000),
          });
          if (userRes.ok) {
            const profile = (await userRes.json().catch(() => ({}))) as Record<string, unknown>;
            if (typeof profile['login'] === 'string' && profile['login'].trim() !== '') {
              account = `@${profile['login'].trim()}`;
            }
          }
        } catch {
          // Account label is best effort; token itself is already verified.
        }

        deps.settings.updateConnectorSecrets({
          GITHUB_TOKEN: token,
          GITHUB_ACCOUNT: account ?? '',
        });
        flows.delete(flowId);
        deps.onConnected?.('github');
        return { status: 'connected', account };
      }

      const err = typeof json['error'] === 'string' ? json['error'] : '';
      if (err === 'authorization_pending') {
        return { status: 'pending' };
      }
      if (err === 'slow_down') {
        flow.interval += 5;
        return { status: 'pending', interval: flow.interval };
      }

      flows.delete(flowId);
      const message =
        typeof json['error_description'] === 'string'
          ? json['error_description']
          : err === 'expired_token'
            ? 'GitHub device code expired. Start again.'
            : err === 'access_denied'
              ? 'GitHub authorization was cancelled.'
              : err || `GitHub returned HTTP ${String(res.status)}.`;
      return { status: 'error', error: message };
    },

    async completeManual(connectorId, flowId, codeOrUrl) {
      pruneFlows();
      if (!KNOWN_CONNECTORS.has(connectorId)) throw new Error(`no such connector ${connectorId}`);
      const flow = flows.get(flowId);
      if (!flow || flow.kind !== 'pkce' || flow.connectorId !== connectorId || flow.expiresAt <= now()) {
        throw new TypeError('Sign-in session expired. Start Google sign-in again.');
      }
      if (flow.consuming || flow.result) {
        throw new TypeError('This sign-in session was already completed.');
      }

      const code = parseCodeInput(codeOrUrl, flow.flowId);
      flow.consuming = true;
      try {
        const account = await exchangeGoogleCode(
          flow.connectorId,
          code,
          flow.codeVerifier,
          flow.redirectUri,
          flow.clientId,
          flow.clientSecret,
        );
        flows.delete(flowId);
        deps.onConnected?.(flow.connectorId);
        return { ok: true, account };
      } catch (err) {
        flow.consuming = false;
        throw err;
      }
    },

    async handleCallback(query) {
      pruneFlows();
      const state = query.state?.trim() ?? '';
      const flow = state ? flows.get(state) : undefined;
      if (!flow || flow.kind !== 'pkce' || flow.expiresAt <= now() || flow.consuming || flow.result) {
        return {
          ok: false,
          connectorId: null,
          message: 'This Google sign-in session expired or was already completed.',
        };
      }

      flow.consuming = true;
      if (query.error) {
        const msg = query.errorDescription?.trim() || `Google denied authorization (${query.error}).`;
        flow.result = { status: 'error', error: msg };
        flow.completedAt = now();
        return { ok: false, connectorId: flow.connectorId, message: msg };
      }

      const code = query.code?.trim() ?? '';
      if (!code) {
        const msg = 'Google did not return an authorization code.';
        flow.result = { status: 'error', error: msg };
        flow.completedAt = now();
        return { ok: false, connectorId: flow.connectorId, message: msg };
      }

      try {
        const account = await exchangeGoogleCode(
          flow.connectorId,
          code,
          flow.codeVerifier,
          flow.redirectUri,
          flow.clientId,
          flow.clientSecret,
        );
        flow.result = { status: 'connected', account };
        flow.completedAt = now();
        deps.onConnected?.(flow.connectorId);
        return {
          ok: true,
          connectorId: flow.connectorId,
          account,
          message: account ? `Connected ${account}.` : 'Google connector authorized.',
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google token exchange failed.';
        flow.result = { status: 'error', error: msg };
        flow.completedAt = now();
        return { ok: false, connectorId: flow.connectorId, message: msg };
      }
    },

    async ensureFreshGoogleToken(provider, signal) {
      const keys = GOOGLE_KEYS[provider];
      const refreshToken = deps.settings.getConnectorSecret(keys.refresh);
      const clientId = deps.settings.getConnectorSecret('GOOGLE_OAUTH_CLIENT_ID');
      if (!refreshToken || !clientId) return;

      const accessToken = deps.settings.getConnectorSecret(keys.access);
      const expiresAtRaw = deps.settings.getConnectorSecret(keys.expiresAt);
      const expiresMs = expiresAtRaw ? Date.parse(expiresAtRaw) : Number.NaN;
      if (accessToken && Number.isFinite(expiresMs) && expiresMs > now() + REFRESH_SKEW_MS) {
        return;
      }

      let active = refreshInFlight.get(provider);
      if (!active) {
        const clientSecret = deps.settings.getConnectorSecret('GOOGLE_OAUTH_CLIENT_SECRET');
        active = (async () => {
          try {
            const body = new URLSearchParams({
              client_id: clientId,
              refresh_token: refreshToken,
              grant_type: 'refresh_token',
            });
            if (clientSecret) body.set('client_secret', clientSecret);

            const res = await fetchImpl('https://oauth2.googleapis.com/token', {
              method: 'POST',
              headers: {
                'content-type': 'application/x-www-form-urlencoded',
                accept: 'application/json',
              },
              body: body.toString(),
              signal: AbortSignal.timeout(10_000),
            });
            if (!res.ok) return;
            const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
            if (typeof json['access_token'] !== 'string' || json['access_token'] === '') return;

            const expiresIn = typeof json['expires_in'] === 'number' && Number.isFinite(json['expires_in']) && json['expires_in'] > 0 ? json['expires_in'] : 3600;
            const nextExpiresAt = new Date(now() + expiresIn * 1000).toISOString();
            const rotatedRefresh = typeof json['refresh_token'] === 'string' ? json['refresh_token'].trim() : '';

            deps.settings.updateConnectorSecrets({
              [keys.access]: json['access_token'],
              [keys.expiresAt]: nextExpiresAt,
              ...(rotatedRefresh ? { [keys.refresh]: rotatedRefresh } : {}),
            });
          } catch {
            // Swallow refresh failures so adapters fall through to standard auth failure errors.
          } finally {
            refreshInFlight.delete(provider);
          }
        })();
        refreshInFlight.set(provider, active);
      }

      await awaitWithAbort(active, signal).catch(() => undefined);
    },

    disconnect(connectorId) {
      if (!KNOWN_CONNECTORS.has(connectorId)) throw new Error(`no such connector ${connectorId}`);
      for (const [id, flow] of flows) {
        if (flow.connectorId === connectorId) flows.delete(id);
      }
      switch (connectorId) {
        case 'github':
          deps.settings.updateConnectorSecrets({ GITHUB_TOKEN: '', GITHUB_ACCOUNT: '' });
          return;
        case 'gmail':
          deps.settings.updateConnectorSecrets({
            GMAIL_ACCESS_TOKEN: '',
            GMAIL_REFRESH_TOKEN: '',
            GMAIL_TOKEN_EXPIRES_AT: '',
            GMAIL_ACCOUNT: '',
          });
          return;
        case 'gcal':
          deps.settings.updateConnectorSecrets({
            GCAL_ACCESS_TOKEN: '',
            GCAL_REFRESH_TOKEN: '',
            GCAL_TOKEN_EXPIRES_AT: '',
            GCAL_ACCOUNT: '',
          });
          return;
        case 'discord':
          deps.settings.updateConnectorSecrets({ DISCORD_BOT_TOKEN: '' });
          return;
        case 'zitemaker-crm':
          deps.settings.updateConnectorSecrets({ ZITEMAKER_AGENT_KEY: '' });
          return;
        case 'zitemaker':
          deps.settings.updateConnectorSecrets({ ZITEMAKER_API_KEY: '', ZITEMAKER_WEBHOOK_SECRET: '' });
          return;
        case 'mcp':
          deps.settings.updateConnectorSecrets({ MCP_SERVER_TOKEN: '' });
          return;
        default:
          return;
      }
    },

    renderCallbackHtml(result) {
      const heading = result.ok ? 'Connected to Liberty' : 'Authorization didn’t complete';
      const detail = escapeHtml(result.message);
      const accountLine = result.account ? `<p style="margin:6px 0 0;color:#666;font-size:13px">${escapeHtml(result.account)}</p>` : '';
      const payload = JSON.stringify({
        type: 'liberty-oauth-done',
        connectorId: result.connectorId,
        ok: result.ok,
        account: result.account ?? null,
        message: result.message,
      }).replaceAll('<', '\\u003c');

      return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(heading)}</title>
  <style>
    body{font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;background:#fafafa;color:#111;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}
    .card{max-width:380px;width:100%;background:#fff;border-radius:14px;padding:24px;box-shadow:0 4px 20px rgba(0,0,0,.06)}
    h1{margin:0;font-size:18px;font-weight:500}
    p{margin:8px 0 0;font-size:14px;line-height:1.5;color:#555}
    .hint{margin-top:16px;font-size:12px;color:#888}
  </style>
</head>
<body>
  <main class="card">
    <h1>${escapeHtml(heading)}</h1>
    <p>${detail}</p>
    ${accountLine}
    <p class="hint">You can close this window and return to Liberty.</p>
  </main>
  <script>
    (function(){
      var data = ${payload};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, window.location.origin);
        }
      } catch (e) {}
      if (data.ok) {
        setTimeout(function(){ window.close(); }, 600);
      }
    })();
  </script>
</body>
</html>`;
    },
  };
}

export function isRecordValue(v: unknown): v is Readonly<Record<string, unknown>> {
  return isRecord(v);
}
