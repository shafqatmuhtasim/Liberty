import { describe, expect, it } from 'vitest';
import type { Engine } from '@liberty/engine';
import type { Liber } from '@liberty/liber';
import { createServerApp } from '../app';
import { createConnectorOAuthManager } from '../integrations/oauth';
import { createSettingsStore } from '../settings';

function makeStubApp(
  deps: {
    readonly fetchImpl?: typeof fetch;
    readonly now?: () => number;
    readonly authToken?: string;
  } = {},
) {
  const settings = createSettingsStore({ env: {} });
  const now = deps.now ?? Date.now;
  const connectorOAuth = createConnectorOAuthManager({
    settings,
    ...(deps.fetchImpl ? { fetch: deps.fetchImpl } : {}),
    now,
  });
  const stubEngine = {
    user: () => ({}),
    liber: () => ({}),
    proactiveDue: async () => [],
    lockdown: async () => ({ lock: { state: 'open' }, strictness: 'normal' }),
    digest: async () => ({ items: [] }),
  } as unknown as Engine;
  const stubLiber = {
    respond: async function* () {},
    quarantined: () => [],
  } as unknown as Liber;

  const app = createServerApp({
    engine: stubEngine,
    liber: stubLiber,
    settings,
    connectorOAuth,
    ...(deps.authToken ? { authToken: deps.authToken } : {}),
  });

  return { app, settings, connectorOAuth };
}

describe('connector OAuth and Device Flow', () => {
  it('completes GitHub Device Flow from pending to connected and saves token and account', async () => {
    let polls = 0;
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://github.com/login/device/code') {
        return new Response(
          JSON.stringify({
            device_code: 'dev-code-123',
            user_code: 'ABCD-1234',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 5,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === 'https://github.com/login/oauth/access_token') {
        polls += 1;
        if (polls === 1) {
          return new Response(JSON.stringify({ error: 'authorization_pending' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ access_token: 'gho_test_token_999' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ login: 'octocat' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const { app, settings } = makeStubApp({ fetchImpl: mockFetch });
    const startRes = await app.request('/api/v1/connectors/github/oauth/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: 'Iv1.testclientid' }),
    });
    expect(startRes.status).toBe(200);
    const start = (await startRes.json()) as {
      kind: string;
      flowId: string;
      userCode: string;
      verificationUri: string;
    };
    expect(start).toMatchObject({
      kind: 'device',
      userCode: 'ABCD-1234',
      verificationUri: 'https://github.com/login/device',
    });

    const firstPoll = await app.request('/api/v1/connectors/github/oauth/poll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ flowId: start.flowId }),
    });
    expect(firstPoll.status).toBe(200);
    expect(await firstPoll.json()).toEqual({ status: 'pending' });

    const secondPoll = await app.request('/api/v1/connectors/github/oauth/poll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ flowId: start.flowId }),
    });
    expect(secondPoll.status).toBe(200);
    const done = (await secondPoll.json()) as { status: string; account: string; connectors: { id: string; mode: string }[] };
    expect(done.status).toBe('connected');
    expect(done.account).toBe('@octocat');
    expect(done.connectors.find((c) => c.id === 'github')?.mode).toBe('live');

    expect(settings.getConnectorSecret('GITHUB_TOKEN')).toBe('gho_test_token_999');
    expect(settings.getConnectorSecret('GITHUB_ACCOUNT')).toBe('@octocat');
    expect(settings.getConnectorSecret('GITHUB_OAUTH_CLIENT_ID')).toBe('Iv1.testclientid');
  });

  it('completes Google PKCE flow via unauthenticated callback, sets refresh token, and auto-refreshes when expired', async () => {
    let clock = Date.parse('2026-12-14T00:00:00.000Z');
    let tokenCalls = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenCalls += 1;
        const body = new URLSearchParams(String(init?.body ?? ''));
        if (body.get('grant_type') === 'authorization_code') {
          expect(body.get('code')).toBe('4/0AuthCode');
          expect(body.get('code_verifier')).toBeTruthy();
          expect(body.get('client_secret')).toBe('google-secret-1');
          return new Response(
            JSON.stringify({
              access_token: 'ya29.initial',
              refresh_token: '1//refresh-token-1',
              expires_in: 600,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (body.get('grant_type') === 'refresh_token') {
          expect(body.get('refresh_token')).toBe('1//refresh-token-1');
          return new Response(
            JSON.stringify({
              access_token: 'ya29.refreshed',
              expires_in: 3600,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
      }
      if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
        return new Response(JSON.stringify({ email: 'Founder@Example.com' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const { app, settings, connectorOAuth } = makeStubApp({
      fetchImpl: mockFetch,
      now: () => clock,
      authToken: 'secret-bearer-token',
    });

    const authHeaders = { authorization: 'Bearer secret-bearer-token', 'content-type': 'application/json' };
    const startRes = await app.request('/api/v1/connectors/gmail/oauth/start', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        clientId: '123-abc.apps.googleusercontent.com',
        clientSecret: 'google-secret-1',
        origin: 'https://liberty.ts.net',
      }),
    });
    expect(startRes.status).toBe(200);
    const start = (await startRes.json()) as { kind: string; flowId: string; authorizeUrl: string; redirectUri: string };
    expect(start.kind).toBe('pkce');
    expect(start.redirectUri).toBe('https://liberty.ts.net/api/v1/connectors/oauth/callback');
    expect(start.authorizeUrl).toContain('code_challenge_method=S256');
    expect(start.authorizeUrl).toContain('access_type=offline');

    // Callback must succeed WITHOUT bearer auth headers since it is a browser OAuth redirect.
    const cbRes = await app.request(
      `/api/v1/connectors/oauth/callback?state=${encodeURIComponent(start.flowId)}&code=${encodeURIComponent('4/0AuthCode')}`,
    );
    expect(cbRes.status).toBe(200);
    const html = await cbRes.text();
    expect(html).toContain('Connected to Liberty');
    expect(html).toContain('liberty-oauth-done');

    const pollRes = await app.request('/api/v1/connectors/gmail/oauth/poll', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ flowId: start.flowId }),
    });
    expect(pollRes.status).toBe(200);
    const polled = (await pollRes.json()) as { status: string; account: string };
    expect(polled).toMatchObject({ status: 'connected', account: 'founder@example.com' });

    expect(settings.getConnectorSecret('GMAIL_ACCESS_TOKEN')).toBe('ya29.initial');
    expect(settings.getConnectorSecret('GMAIL_REFRESH_TOKEN')).toBe('1//refresh-token-1');
    expect(settings.getConnectorSecret('GMAIL_ACCOUNT')).toBe('founder@example.com');
    expect(settings.hasLiveConnectorSecret('gmail')).toBe(true);

    // Within freshness window: should not refresh yet.
    await connectorOAuth.ensureFreshGoogleToken('gmail');
    expect(tokenCalls).toBe(1);

    // Advance clock near expiry: auto-refresh exchanges refresh token.
    clock += 8 * 60_000;
    await connectorOAuth.ensureFreshGoogleToken('gmail');
    expect(tokenCalls).toBe(2);
    expect(settings.getConnectorSecret('GMAIL_ACCESS_TOKEN')).toBe('ya29.refreshed');
  });

  it('supports manual callback URL paste completion for gcal', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({
            access_token: 'ya29.gcal',
            refresh_token: '1//gcal-refresh',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
        return new Response(JSON.stringify({ email: 'cal@example.com' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const { app, settings } = makeStubApp({ fetchImpl: mockFetch });
    const startRes = await app.request('/api/v1/connectors/gcal/oauth/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: 'google-client-id', origin: 'http://localhost:4180' }),
    });
    const start = (await startRes.json()) as { flowId: string };

    const completeRes = await app.request('/api/v1/connectors/gcal/oauth/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        flowId: start.flowId,
        codeOrUrl: `http://localhost:4180/api/v1/connectors/oauth/callback?state=${start.flowId}&code=manual-code-42`,
      }),
    });
    expect(completeRes.status).toBe(200);
    const done = (await completeRes.json()) as { ok: boolean; account: string };
    expect(done).toMatchObject({ ok: true, account: 'cal@example.com' });
    expect(settings.getConnectorSecret('GCAL_ACCESS_TOKEN')).toBe('ya29.gcal');
    expect(settings.getConnectorSecret('GCAL_REFRESH_TOKEN')).toBe('1//gcal-refresh');
  });

  it('builds a Discord bot invite link from the application Client ID', async () => {
    const { app, settings } = makeStubApp();
    const res = await app.request('/api/v1/connectors/discord/oauth/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: '123456789012345678' }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      kind: 'discord_bot',
      inviteUrl: 'https://discord.com/oauth2/authorize?client_id=123456789012345678&scope=bot&permissions=68608',
    });
    expect(settings.getConnectorSecret('DISCORD_CLIENT_ID')).toBe('123456789012345678');
  });

  it('disconnect clears auth tokens and account metadata while keeping Client IDs and allowlists', async () => {
    const { app, settings } = makeStubApp();
    settings.updateConnectorSecrets({
      GITHUB_OAUTH_CLIENT_ID: 'Iv1.keepme',
      GITHUB_TOKEN: 'gho_clearme',
      GITHUB_ACCOUNT: '@keep-repo-owner',
      GITHUB_WRITE_REPOS: 'owner/repo',
      GOOGLE_OAUTH_CLIENT_ID: 'g-keepme',
      GMAIL_ACCESS_TOKEN: 'ya29.clearme',
      GMAIL_REFRESH_TOKEN: '1//clearme',
      GMAIL_TOKEN_EXPIRES_AT: '2026-12-14T01:00:00.000Z',
      GMAIL_ACCOUNT: 'me@example.com',
      GMAIL_SEND_TO: 'friend@example.com',
    });

    const ghRes = await app.request('/api/v1/connectors/github/disconnect', { method: 'POST' });
    expect(ghRes.status).toBe(200);
    expect(settings.getConnectorSecret('GITHUB_TOKEN')).toBe('');
    expect(settings.getConnectorSecret('GITHUB_ACCOUNT')).toBe('');
    expect(settings.getConnectorSecret('GITHUB_OAUTH_CLIENT_ID')).toBe('Iv1.keepme');
    expect(settings.getConnectorSecret('GITHUB_WRITE_REPOS')).toBe('owner/repo');

    const gmailRes = await app.request('/api/v1/connectors/gmail/disconnect', { method: 'POST' });
    expect(gmailRes.status).toBe(200);
    expect(settings.getConnectorSecret('GMAIL_ACCESS_TOKEN')).toBe('');
    expect(settings.getConnectorSecret('GMAIL_REFRESH_TOKEN')).toBe('');
    expect(settings.getConnectorSecret('GMAIL_TOKEN_EXPIRES_AT')).toBe('');
    expect(settings.getConnectorSecret('GMAIL_ACCOUNT')).toBe('');
    expect(settings.getConnectorSecret('GOOGLE_OAUTH_CLIENT_ID')).toBe('g-keepme');
    expect(settings.getConnectorSecret('GMAIL_SEND_TO')).toBe('friend@example.com');
  });

  it('escapes HTML entities safely on callback error pages without unescaped script tags', async () => {
    const { app } = makeStubApp();
    const res = await app.request(
      `/api/v1/connectors/oauth/callback?error=access_denied&error_description=${encodeURIComponent('<script>alert(1)</script>')}`,
    );
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).not.toContain('<script>alert(1)</script>');
  });
});
