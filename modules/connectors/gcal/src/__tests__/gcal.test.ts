import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectorContext, SpaceId } from '@liberty/module-sdk';
import { contract, urgencyRules } from '../contract';
import { server, UNCONFIGURED_CURSOR } from '../server';

const connector = server.connectors.gcal;

function ctx(secrets: Record<string, string> = {}, config: unknown = null): ConnectorContext {
  return { config, signal: new AbortController().signal, secret: async (name) => secrets[name] ?? '' };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contract', () => {
  it('declares the gcal connector and treats a start inside two hours as now', () => {
    expect(contract).toMatchObject({ id: 'gcal', version: '1.0.0', connectors: ['gcal'] });
    expect(urgencyRules[0]).toEqual({ name: 'Starts within 2 hours', when: { is: 'deadline_within', hours: 2 }, urgency: 'now' });
    expect(connector.spaceMapping({ spaces: { Primary: 'space-life' as SpaceId } }).get('primary')).toBe('space-life');
  });
});

describe('sync without a token', () => {
  it('returns zero fake events until an access token is configured', async () => {
    const first = await connector.sync(ctx(), null);
    expect(first.cursor).toBe(UNCONFIGURED_CURSOR);
    expect(first.deltas).toEqual([]);
    expect((await connector.sync(ctx(), UNCONFIGURED_CURSOR)).deltas).toEqual([]);
  });
});

describe('sync with an access token', () => {
  it('reads each calendar in a 7-day window and maps cancelled events to deletions', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'e1',
              etag: '"v3"',
              summary: 'Investor call',
              start: { dateTime: '2026-12-08T15:00:00+00:00' },
              end: { dateTime: '2026-12-08T15:45:00+00:00' },
              organizer: { email: 'maya@northbeam.vc' },
              attendees: [{ self: true, responseStatus: 'needsAction' }],
            },
            { id: 'e2', status: 'cancelled' },
            { id: 'e3', summary: 'Offsite', start: { date: '2026-12-10' }, end: { date: '2026-12-11' } },
          ],
        }),
      );
    });

    const out = await connector.sync(ctx({ GCAL_ACCESS_TOKEN: 'ya29' }, { calendars: ['team@group.calendar.google.com'] }), '2026-12-08T08:00:00.000Z');

    const query = new URL(urls[0] ?? '').searchParams;
    expect(urls[0]).toContain('/calendars/team%40group.calendar.google.com/events');
    expect(query.get('updatedMin')).toBe('2026-12-08T08:00:00.000Z');
    expect(query.get('singleEvents')).toBe('true');
    const [call, cancelled, offsite] = out.deltas;
    expect(call).toMatchObject({ externalId: 'event:team@group.calendar.google.com:e1', revision: '"v3"', deleted: false });
    expect(call?.event).toEqual({ start: '2026-12-08T15:00:00.000Z', end: '2026-12-08T15:45:00.000Z' });
    expect(call?.facts.awaitingMe).toBe(true);
    expect(cancelled?.deleted).toBe(true);
    expect(offsite?.facts.deadline).toBeNull();
    expect(offsite?.facts.tags).toContain('all_day');
  });
});
