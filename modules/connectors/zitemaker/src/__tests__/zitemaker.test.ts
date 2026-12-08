import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectorContext, SpaceId } from '@liberty/module-sdk';
import { contract, urgencyRules } from '../contract';
import { familyOf, server, STARTER_CURSOR } from '../server';

const connector = server.connectors.zitemaker;

function ctx(secrets: Record<string, string> = {}): ConnectorContext {
  return { config: null, signal: new AbortController().signal, secret: async (name) => secrets[name] ?? '' };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contract', () => {
  it('declares the zitemaker connector and puts broken checkout first among tickets', () => {
    expect(contract).toMatchObject({ id: 'zitemaker', version: '1.0.0', connectors: ['zitemaker'] });
    expect(urgencyRules.find((r) => r.name === 'Checkout or payments broken')?.urgency).toBe('now');
  });

  it('routes every family with `*` and lets a specific family override it', () => {
    const map = connector.spaceMapping({ spaces: { '*': 'space-zm' as SpaceId, Billing: 'space-startup' as SpaceId } });
    expect(Object.fromEntries(map)).toEqual({ support: 'space-zm', orders: 'space-zm', billing: 'space-startup', ops: 'space-zm' });
  });

  it('groups event types into families', () => {
    expect(['support.ticket.replied', 'order.refunded', 'payment.failed', 'site.down'].map(familyOf)).toEqual(['support', 'orders', 'billing', 'ops']);
  });
});

describe('sync without credentials', () => {
  it('hands out an urgent checkout ticket and a Pro upgrade, once', async () => {
    const first = await connector.sync(ctx({ ZITEMAKER_API_URL: 'https://api.zitemaker.test' }), null);
    expect(first.deltas.map((d) => [d.externalId, d.routeKey])).toEqual([
      ['support:starter-ticket-checkout', 'support'],
      ['billing:starter-sub-northside', 'billing'],
    ]);
    expect(first.deltas[0]?.facts).toMatchObject({ awaitingMe: true, senderLists: ['client'] });
    expect(first.deltas[0]?.facts.tags).toEqual(['support', 'support_ticket_created', 'priority_urgent']);
    expect(first.deltas[1]?.facts.tags).toContain('subscription_upgraded');
    expect((await connector.sync(ctx(), STARTER_CURSOR)).deltas).toEqual([]);
  });
});

describe('sync with credentials', () => {
  it('pages through /v1/events after the cursor', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      urls.push(url);
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer zk_live');
      return urls.length === 1
        ? new Response(JSON.stringify({ events: [{ id: 'ev_2', type: 'order.created', ref: 'ord_9', created_at: '2026-12-08T10:00:00Z', title: 'New order #9' }], next_cursor: 'ev_2' }))
        : new Response(JSON.stringify({ events: [{ bogus: true }], next_cursor: null }));
    });
    const out = await connector.sync(ctx({ ZITEMAKER_API_URL: 'https://api.zitemaker.test/', ZITEMAKER_API_KEY: 'zk_live' }), 'ev_1');
    expect(urls).toEqual(['https://api.zitemaker.test/v1/events?limit=100&after=ev_1', 'https://api.zitemaker.test/v1/events?limit=100&after=ev_2']);
    expect(out.deltas.map((d) => [d.externalId, d.routeKey])).toEqual([['orders:ord_9', 'orders']]);
    expect(out.cursor).toBe('ev_2');
  });
});

describe('webhook', () => {
  const secret = 'zk_whsec';
  const event = { id: 'ev_10', type: 'site.down', created_at: '2026-12-08T10:00:00Z', title: 'lumenbakery.zitemaker.site is returning 502' };
  const signed = (body: Uint8Array, at: number) => ({
    'X-Zitemaker-Timestamp': String(at),
    'X-Zitemaker-Signature': `sha256=${createHmac('sha256', secret).update(`${at}.`).update(body).digest('hex')}`,
  });

  it('accepts a fresh signed event', async () => {
    const body = new TextEncoder().encode(JSON.stringify(event));
    const deltas = await connector.webhook!(ctx({ ZITEMAKER_WEBHOOK_SECRET: secret }), { headers: signed(body, Date.now()), body });
    expect(deltas.map((d) => [d.externalId, d.routeKey])).toEqual([['ops:ev_10', 'ops']]);
    expect(deltas[0]?.facts.tags).toContain('site_down');
  });

  it('refuses stale, tampered, and unsigned requests', async () => {
    const body = new TextEncoder().encode(JSON.stringify(event));
    const tampered = new TextEncoder().encode(JSON.stringify({ ...event, title: 'All fine' }));
    const withSecret = ctx({ ZITEMAKER_WEBHOOK_SECRET: secret });
    await expect(connector.webhook!(withSecret, { headers: signed(body, Date.now() - 10 * 60_000), body })).rejects.toThrow('stale');
    await expect(connector.webhook!(withSecret, { headers: signed(body, Date.now()), body: tampered })).rejects.toThrow('signature');
    await expect(connector.webhook!(ctx(), { headers: signed(body, Date.now()), body })).rejects.toThrow('ZITEMAKER_WEBHOOK_SECRET');
  });
});
