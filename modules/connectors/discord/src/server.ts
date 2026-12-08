import type { ConnectorContext, ConnectorDef, ConnectorId, ExternalDelta, ServerImpl, SpaceId } from '@liberty/module-sdk';
import { sealExternalText } from '@liberty/module-sdk';
import type { contract } from './contract';
import { urgencyRules } from './contract';

const ID = 'discord' as ConnectorId;
const API = 'https://discord.com/api/v10';
const FIRST_SYNC_LIMIT = 20;
export const STARTER_CURSOR = 'starter:1';

export interface DiscordConfig {
  /** Channel name (no `#`, any case) → Space. */
  readonly spaces?: Readonly<Record<string, SpaceId>>;
  /** Channel ids to mirror. `DISCORD_CHANNEL_IDS` (comma-separated) adds to these. */
  readonly channels?: readonly string[];
  /** Your Discord user id, so mentions of you are recognised. `DISCORD_USER_ID` works too. */
  readonly userId?: string;
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim()) : []);

function configOf(raw: unknown): DiscordConfig {
  if (!isRecord(raw)) return {};
  return {
    ...(isRecord(raw['spaces']) ? { spaces: raw['spaces'] as DiscordConfig['spaces'] } : {}),
    channels: strings(raw['channels']),
    ...(typeof raw['userId'] === 'string' ? { userId: raw['userId'] } : {}),
  };
}

export function spaceMapping(config: unknown): ReadonlyMap<string, SpaceId> {
  const spaces = configOf(config).spaces ?? {};
  return new Map(
    Object.entries(spaces)
      .filter(([, space]) => typeof space === 'string' && space !== '')
      .map(([channel, space]) => [channel.replace(/^#/, '').toLowerCase(), space]),
  );
}

async function optionalSecret(ctx: ConnectorContext, name: string): Promise<string> {
  return ctx.secret(name).then(
    (s) => s.trim(),
    () => '',
  );
}

interface DeltaInput {
  readonly externalId: string;
  readonly revision: string;
  readonly channel: string;
  readonly sender: string;
  readonly text: string;
  readonly mentionsMe: boolean;
  readonly everyone: boolean;
}

const subjectOf = (channel: string, text: string) => {
  const line = text.split('\n')[0]?.trim() ?? '';
  return `#${channel}: ${line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line}`;
};

function delta(d: DeltaInput): ExternalDelta {
  const subject = subjectOf(d.channel, d.text);
  return {
    externalId: d.externalId,
    revision: d.revision,
    routeKey: d.channel.toLowerCase(),
    sender: sealExternalText(d.sender),
    subject: sealExternalText(subject),
    raw: sealExternalText(d.text),
    facts: {
      mentionsMe: d.mentionsMe || d.everyone,
      senderLists: [],
      tags: [...(d.mentionsMe ? ['mention'] : []), ...(d.everyone ? ['everyone'] : [])],
      text: sealExternalText(d.text),
      deadline: null,
      awaitingMe: d.mentionsMe && d.text.includes('?'),
    },
    event: null,
    deleted: false,
  };
}

export const STARTER_DELTAS: readonly ExternalDelta[] = [
  delta({
    externalId: 'starter:minecraft-dev:1',
    revision: 'starter-1',
    channel: 'minecraft-dev',
    sender: 'Theo',
    text: '@you the 1.21.4 build crashes on startup with the new chunk loader (NullPointerException in ChunkCache.load). Can you look before the 8pm playtest? Stack trace is pinned in the thread.',
    mentionsMe: true,
    everyone: false,
  }),
  delta({
    externalId: 'starter:startup:1',
    revision: 'starter-1',
    channel: 'startup',
    sender: 'Priya',
    text: 'Landing page v2 preview is live on staging. The pricing section now shows the annual discount. Feedback welcome before Thursday.',
    mentionsMe: false,
    everyone: false,
  }),
];

interface Message {
  readonly id: string;
  readonly content: string;
  readonly timestamp: string;
  readonly edited_timestamp: string | null;
  readonly author: { readonly id: string; readonly username: string; readonly global_name?: string | null; readonly bot?: boolean };
  readonly mentions: readonly { readonly id: string }[];
  readonly mention_everyone: boolean;
}

export function messageDelta(channel: { readonly id: string; readonly name: string }, m: Message, userId: string): ExternalDelta {
  return delta({
    externalId: `message:${channel.id}:${m.id}`,
    revision: m.edited_timestamp ?? m.timestamp,
    channel: channel.name,
    sender: m.author.global_name ?? m.author.username,
    text: m.content,
    mentionsMe: userId !== '' && m.mentions.some((u) => u.id === userId),
    everyone: m.mention_everyone,
  });
}

/** `{ channelId: lastMessageId }`, so each channel resumes where it stopped. */
function afterOf(cursor: string | null): Record<string, string> {
  if (!cursor || cursor === STARTER_CURSOR) return {};
  try {
    const parsed: unknown = JSON.parse(cursor);
    return isRecord(parsed) ? Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
  } catch {
    return {};
  }
}

/** Discord ids are snowflakes: larger is newer. */
const newer = (a: string, b: string) => (a.length !== b.length ? a.length > b.length : a > b);

export async function sync(ctx: ConnectorContext, cursor: string | null): Promise<{ readonly deltas: readonly ExternalDelta[]; readonly cursor: string }> {
  const token = await optionalSecret(ctx, 'DISCORD_BOT_TOKEN');
  if (token === '') return { deltas: cursor === STARTER_CURSOR ? [] : STARTER_DELTAS, cursor: STARTER_CURSOR };
  const config = configOf(ctx.config);
  const channelIds = [...new Set([...(config.channels ?? []), ...(await optionalSecret(ctx, 'DISCORD_CHANNEL_IDS')).split(',').map((s) => s.trim())])].filter((s) => s !== '');
  const userId = config.userId ?? (await optionalSecret(ctx, 'DISCORD_USER_ID'));
  const headers = { authorization: `Bot ${token}`, 'user-agent': 'DiscordBot (liberty-mirror, 1.0.0)' };
  const get = async <T>(path: string): Promise<T> => {
    const res = await fetch(`${API}${path}`, { headers, signal: ctx.signal });
    if (!res.ok) throw new Error(`Discord answered ${res.status} for ${path.split('?')[0]}`);
    return (await res.json()) as T;
  };

  const after = afterOf(cursor);
  const deltas: ExternalDelta[] = [];
  for (const id of channelIds) {
    const channel = await get<{ readonly id: string; readonly name?: string }>(`/channels/${id}`);
    const since = after[id];
    const messages = await get<readonly Message[]>(`/channels/${id}/messages?${since ? `after=${since}&limit=100` : `limit=${FIRST_SYNC_LIMIT}`}`);
    for (const m of messages) {
      if (m.author.bot || m.author.id === userId || m.content.trim() === '') continue;
      deltas.push(messageDelta({ id, name: channel.name ?? id }, m, userId));
    }
    const top = messages.reduce<string | undefined>((best, m) => (best === undefined || newer(m.id, best) ? m.id : best), since);
    if (top !== undefined) after[id] = top;
  }
  return { deltas, cursor: JSON.stringify(after) };
}

export const discordConnector: ConnectorDef = { id: ID, sync, urgencyRules, spaceMapping };

export const server: ServerImpl<typeof contract> = { connectors: { discord: discordConnector } };
