import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectorContext, SpaceId } from '@liberty/module-sdk';
import { contract, urgencyRules } from '../contract';
import { parseFrom, server, STARTER_CURSOR } from '../server';

const connector = server.connectors.gmail;

function ctx(secrets: Record<string, string> = {}, config: unknown = null): ConnectorContext {
  return { config, signal: new AbortController().signal, secret: async (name) => secrets[name] ?? '' };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contract', () => {
  it('declares the gmail connector and puts VIPs waiting on you first', () => {
    expect(contract).toMatchObject({ id: 'gmail', version: '1.0.0', connectors: ['gmail'] });
    expect(urgencyRules[0]).toMatchObject({ name: 'VIP waiting on you', urgency: 'now' });
    expect(connector.spaceMapping({ spaces: { '@Northbeam.VC': 'space-startup' as SpaceId } }).get('northbeam.vc')).toBe('space-startup');
  });

  it('parses a From header', () => {
    expect(parseFrom('Maya Chen <Maya@Northbeam.vc>')).toEqual({ address: 'maya@northbeam.vc', domain: 'northbeam.vc' });
    expect(parseFrom('ops@brightlane.co')).toEqual({ address: 'ops@brightlane.co', domain: 'brightlane.co' });
  });
});

describe('sync without a token', () => {
  it('hands out an investor check-in from a VIP and a client email, once', async () => {
    const first = await connector.sync(ctx(), null);
    expect(first.deltas.map((d) => [d.externalId, d.routeKey])).toEqual([
      ['starter:gmail:investor-checkin', 'northbeam.vc'],
      ['starter:gmail:client-launch', 'brightlane.co'],
    ]);
    expect(first.deltas[0]?.facts).toMatchObject({ senderLists: ['vip'], awaitingMe: true });
    expect(first.deltas[1]?.facts.senderLists).toEqual(['client']);
    expect((await connector.sync(ctx(), first.cursor)).deltas).toEqual([]);
    expect(first.cursor).toBe(STARTER_CURSOR);
  });
});

describe('sync with an access token', () => {
  it('lists inbox mail after the cursor, reads metadata, and tags VIP senders from config', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      urls.push(url);
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer ya29');
      if (url.includes('/messages?')) return new Response(JSON.stringify({ messages: [{ id: 'm1' }] }));
      return new Response(
        JSON.stringify({
          id: 'm1',
          historyId: '777',
          internalDate: '1765188000000',
          labelIds: ['INBOX', 'UNREAD', 'IMPORTANT'],
          snippet: 'Can you send the deck &amp; numbers?',
          payload: { headers: [{ name: 'From', value: 'Maya Chen <maya@northbeam.vc>' }, { name: 'Subject', value: 'Deck' }] },
        }),
      );
    });

    const out = await connector.sync(ctx({ GMAIL_ACCESS_TOKEN: 'ya29' }, { vip: ['northbeam.vc'] }), '1765100000000');

    expect(new URL(urls[0] ?? '').searchParams.get('q')).toBe('in:inbox after:1765100000');
    expect(urls[1]).toContain('/messages/m1?format=metadata');
    expect(out.deltas[0]).toMatchObject({ externalId: 'message:m1', revision: '777', routeKey: 'northbeam.vc' });
    expect(out.deltas[0]?.facts).toMatchObject({ senderLists: ['vip'], awaitingMe: true, tags: ['inbox', 'unread', 'important'] });
    expect(out.cursor).toBe('1765188000000');
  });
});
