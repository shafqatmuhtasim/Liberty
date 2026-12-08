import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectorContext, SpaceId } from '@liberty/module-sdk';
import { contract, GITHUB_TAGS, urgencyRules } from '../contract';
import { server, STARTER_CURSOR } from '../server';

const connector = server.connectors.github;

function ctx(secrets: Record<string, string> = {}, config: unknown = null): ConnectorContext {
  return { config, signal: new AbortController().signal, secret: async (name) => secrets[name] ?? '' };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contract', () => {
  it('declares the github connector and data-only urgency rules', () => {
    expect(contract).toMatchObject({ id: 'github', version: '1.0.0', connectors: ['github'] });
    expect(connector.id).toBe('github');
    expect(new Set(urgencyRules.map((r) => r.name)).size).toBe(urgencyRules.length);
    expect(urgencyRules.find((r) => r.name === 'Your build is red')?.urgency).toBe('now');
  });

  it('maps repos to Spaces case-insensitively and ignores junk', () => {
    const map = connector.spaceMapping({ spaces: { 'Studio/VaultShop': 'space-zm' as SpaceId, bad: 42 } });
    expect([...map]).toEqual([['studio/vaultshop', 'space-zm']]);
    expect(connector.spaceMapping(null).size).toBe(0);
  });
});

describe('sync without a token', () => {
  it('hands out two stable starter cards once, then nothing', async () => {
    const first = await connector.sync(ctx(), null);
    expect(first.cursor).toBe(STARTER_CURSOR);
    expect(first.deltas.map((d) => d.externalId)).toEqual(['starter:vaultshop:ci:142', 'starter:zitemaker-templates:review:57']);
    expect(first.deltas.map((d) => d.routeKey)).toEqual(['studio/vaultshop', 'studio/zitemaker-templates']);
    const ci = first.deltas[0];
    expect(ci?.facts.tags).toContain(GITHUB_TAGS.ciFailed);
    expect(ci?.facts.awaitingMe).toBe(true);
    expect(String(ci?.raw)).toBe('[external text]');

    const again = await connector.sync(ctx(), null);
    expect(again.deltas.map((d) => [d.externalId, d.revision])).toEqual(first.deltas.map((d) => [d.externalId, d.revision]));
    expect((await connector.sync(ctx(), STARTER_CURSOR)).deltas).toEqual([]);
  });
});

describe('sync with a token', () => {
  it('reads /notifications since the cursor and follows pagination', async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const page = (id: string, reason: string, title: string) => ({
      id,
      reason,
      updated_at: '2026-12-08T09:00:00Z',
      subject: { title, type: 'PullRequest' },
      repository: { full_name: 'Studio/VaultShop' },
    });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, auth: new Headers(init.headers).get('authorization') });
      return calls.length === 1
        ? new Response(JSON.stringify([page('1', 'review_requested', 'Fix cart')]), { headers: { link: '<https://api.github.com/notifications?page=2>; rel="next"' } })
        : new Response(JSON.stringify([page('2', 'ci_activity', 'CI workflow run failed for main')]));
    });

    const out = await connector.sync(ctx({ GITHUB_TOKEN: 'ghp_test' }), '2026-12-07T00:00:00.000Z');

    expect(calls[0]?.url).toContain('since=2026-12-07T00%3A00%3A00.000Z');
    expect(calls[0]?.auth).toBe('Bearer ghp_test');
    expect(calls[1]?.url).toBe('https://api.github.com/notifications?page=2');
    expect(out.deltas.map((d) => d.externalId)).toEqual(['notification:1', 'notification:2']);
    expect(out.deltas[0]?.routeKey).toBe('studio/vaultshop');
    expect(out.deltas[0]?.facts.awaitingMe).toBe(true);
    expect(out.deltas[1]?.facts.tags).toContain(GITHUB_TAGS.ciFailed);
    expect(Number.isFinite(Date.parse(out.cursor))).toBe(true);
  });

  it('fails loudly on an API error', async () => {
    vi.stubGlobal('fetch', async () => new Response('bad credentials', { status: 401 }));
    await expect(connector.sync(ctx({ GITHUB_TOKEN: 'nope' }), null)).rejects.toThrow('401');
  });
});

describe('webhook', () => {
  const secret = 'whsec';
  const sign = (body: Uint8Array) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  const runPayload = {
    action: 'completed',
    repository: { full_name: 'studio/vaultshop' },
    sender: { login: 'me' },
    workflow_run: { id: 991, name: 'CI', conclusion: 'failure', head_branch: 'main', run_number: 412, updated_at: '2026-12-08T10:00:00Z', actor: { login: 'me' } },
  };

  it('turns a signed failed workflow run into a card for you', async () => {
    const body = encode(runPayload);
    const deltas = await connector.webhook!(ctx({ GITHUB_WEBHOOK_SECRET: secret }, { login: 'Me' }), {
      headers: { 'X-GitHub-Event': 'workflow_run', 'X-Hub-Signature-256': sign(body) },
      body,
    });
    expect(deltas).toHaveLength(1);
    expect(deltas[0]).toMatchObject({ externalId: 'run:991', revision: '2026-12-08T10:00:00Z', routeKey: 'studio/vaultshop' });
    expect(deltas[0]?.facts.awaitingMe).toBe(true);
  });

  it('refuses a bad signature and an unset secret', async () => {
    const body = encode(runPayload);
    const request = { headers: { 'x-github-event': 'workflow_run', 'x-hub-signature-256': 'sha256=00' }, body };
    await expect(connector.webhook!(ctx({ GITHUB_WEBHOOK_SECRET: secret }), request)).rejects.toThrow('signature');
    await expect(connector.webhook!(ctx(), request)).rejects.toThrow('GITHUB_WEBHOOK_SECRET');
  });

  it('maps a mention in a comment and ignores events not aimed at you', async () => {
    const comment = {
      action: 'created',
      repository: { full_name: 'studio/zitemaker-templates' },
      sender: { login: 'lena-k' },
      issue: { number: 57, title: 'Dark mode' },
      comment: { id: 5, body: 'cc @me can you check the contrast?', updated_at: '2026-12-08T11:00:00Z' },
    };
    const send = (event: string, payload: unknown) => {
      const body = encode(payload);
      return connector.webhook!(ctx({ GITHUB_WEBHOOK_SECRET: secret }, { login: 'me' }), { headers: { 'x-github-event': event, 'x-hub-signature-256': sign(body) }, body });
    };
    const mentioned = await send('issue_comment', comment);
    expect(mentioned[0]?.facts.mentionsMe).toBe(true);
    expect(await send('issue_comment', { ...comment, comment: { ...comment.comment, body: 'cc @meghan' } })).toEqual([]);
    expect(await send('ping', { zen: 'hi', repository: { full_name: 'studio/vaultshop' } })).toEqual([]);
  });
});
