import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectorContext, SpaceId } from '@liberty/module-sdk';
import { contract, urgencyRules } from '../contract';
import { server, STARTER_CURSOR } from '../server';

const connector = server.connectors.discord;

function ctx(secrets: Record<string, string> = {}, config: unknown = null): ConnectorContext {
  return { config, signal: new AbortController().signal, secret: async (name) => secrets[name] ?? '' };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contract', () => {
  it('declares the discord connector with mention-first rules', () => {
    expect(contract).toMatchObject({ id: 'discord', version: '1.0.0', connectors: ['discord'] });
    expect(urgencyRules[0]?.urgency).toBe('now');
    expect(connector.spaceMapping({ spaces: { '#Minecraft-Dev': 'space-mc' as SpaceId } }).get('minecraft-dev')).toBe('space-mc');
  });
});

describe('sync without a token', () => {
  it('hands out a team mention in #minecraft-dev and one more card, once', async () => {
    const first = await connector.sync(ctx(), null);
    expect(first.cursor).toBe(STARTER_CURSOR);
    expect(first.deltas.map((d) => [d.externalId, d.routeKey])).toEqual([
      ['starter:minecraft-dev:1', 'minecraft-dev'],
      ['starter:startup:1', 'startup'],
    ]);
    expect(first.deltas[0]?.facts).toMatchObject({ mentionsMe: true, awaitingMe: true, tags: ['mention'] });
    expect((await connector.sync(ctx(), STARTER_CURSOR)).deltas).toEqual([]);
  });
});

describe('sync with a bot token', () => {
  it('reads each channel after its last message id and skips bots and yourself', async () => {
    const urls: string[] = [];
    const message = (id: string, author: string, content: string, mentions: string[] = [], bot = false) => ({
      id,
      content,
      timestamp: '2026-12-08T09:00:00Z',
      edited_timestamp: null,
      author: { id: author, username: author, bot },
      mentions: mentions.map((m) => ({ id: m })),
      mention_everyone: false,
    });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      urls.push(url);
      expect(new Headers(init.headers).get('authorization')).toBe('Bot bot-token');
      if (url.endsWith('/channels/111')) return new Response(JSON.stringify({ id: '111', name: 'minecraft-dev' }));
      return new Response(
        JSON.stringify([
          message('1009', 'theo', '<@42> can you check the crash?', ['42']),
          message('1008', '42', 'my own message'),
          message('1007', 'ci-bot', 'build passed', [], true),
        ]),
      );
    });

    const out = await connector.sync(ctx({ DISCORD_BOT_TOKEN: 'bot-token', DISCORD_CHANNEL_IDS: '111' }, { userId: '42' }), JSON.stringify({ 111: '1000' }));

    expect(urls[1]).toBe('https://discord.com/api/v10/channels/111/messages?after=1000&limit=100');
    expect(out.deltas.map((d) => d.externalId)).toEqual(['message:111:1009']);
    expect(out.deltas[0]?.facts).toMatchObject({ mentionsMe: true, awaitingMe: true });
    expect(out.deltas[0]?.routeKey).toBe('minecraft-dev');
    expect(JSON.parse(out.cursor)).toEqual({ 111: '1009' });
  });
});
