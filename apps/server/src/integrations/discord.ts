import { asPayload, defineOp, done, fixedOps, listOf, requireText, secretOf, sha, type EffectAdapter } from './effect-kit';
import { isRecord, parseJson, sendHttp, statusFailure, type HttpLimits } from './http';
import { IntegrationError, type FetchLike, type IntegrationSettings, type ReconcileResult } from './types';

/**
 * Discord, for one thing: a plain message in a channel the operator listed under "Channels Liberty may post to". The
 * message carries a nonce with `enforce_nonce`, so Discord itself drops a repeat of the same operation, and it
 * names nobody: `allowed_mentions.parse` is empty, so a model-written message can never ping a role or everyone.
 */

export const DISCORD_KEYS = { token: 'DISCORD_BOT_TOKEN', channels: 'DISCORD_WRITE_CHANNEL_IDS' } as const;
const DEFAULT_BASE = 'https://discord.com/api/v10';
const SNOWFLAKE = /^\d{15,25}$/;
const RECENT = 50;

interface Post {
  readonly channelId: string;
  readonly content: string;
}

/** At most 25 characters, as Discord requires. */
export const nonceOf = (operationKey: string): string => `l${sha(operationKey, 23)}`;

function preparePost(payload: unknown, allowed: readonly string[]): Post {
  const p = asPayload(payload, ['channel_id', 'content']);
  const channelId = requireText(p, 'channel_id', 25);
  if (!SNOWFLAKE.test(channelId)) throw new IntegrationError('invalid_input', '"channel_id" is not a Discord channel id.');
  if (!allowed.includes(channelId)) throw new IntegrationError('not_allowed', 'That channel is not on the list of channels Liberty may post to in Settings > Connectors.');
  const content = requireText(p, 'content', 2_000);
  return { channelId, content };
}

export interface DiscordOptions {
  readonly settings: IntegrationSettings;
  readonly fetch: FetchLike;
  readonly limits: HttpLimits;
  readonly base?: string | undefined;
}

export function createDiscordAdapter(options: DiscordOptions): EffectAdapter {
  const base = options.base ?? DEFAULT_BASE;
  const host = new URL(base).host;
  const token = () => {
    const value = secretOf(options.settings, DISCORD_KEYS.token);
    if (value === '') throw new IntegrationError('not_configured', 'Add the Discord bot token in Settings > Connectors.');
    return value;
  };
  const call = async (method: 'GET' | 'POST', path: string, body: unknown, signal: AbortSignal) => {
    const secret = token();
    const headers = { authorization: `Bot ${secret}`, accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'DiscordBot (liberty, 1)' };
    const response = await sendHttp(options.fetch, { url: `${base}${path}`, method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, signal, options.limits);
    if (response.status < 200 || response.status >= 300) throw statusFailure(response.status, host, [secret], response.text);
    return parseJson(response.text, 'Discord');
  };
  const botId = async (signal: AbortSignal): Promise<string> => {
    const me = await call('GET', '/users/@me', undefined, signal);
    if (!isRecord(me) || typeof me['id'] !== 'string') throw new IntegrationError('invalid_response', 'Discord did not report which bot this token belongs to.');
    return me['id'];
  };

  const postMessage = defineOp<Post>({
    prepare: (payload) => preparePost(payload, listOf(options.settings, DISCORD_KEYS.channels)),
    async send(post, ctx) {
      const body = { content: post.content, nonce: nonceOf(ctx.operationKey), enforce_nonce: true, allowed_mentions: { parse: [] } };
      const sent = await call('POST', `/channels/${post.channelId}/messages`, body, ctx.signal);
      if (!isRecord(sent) || typeof sent['id'] !== 'string' || sent['channel_id'] !== post.channelId) throw new IntegrationError('invalid_response', 'Discord did not confirm the message in that channel.');
      return done({ provider: 'discord', operation: 'post_message', id: sent['id'], account: ctx.account, detail: { channel_id: post.channelId } });
    },
    async reconcile(post, ctx): Promise<ReconcileResult> {
      const recent = await call('GET', `/channels/${post.channelId}/messages?limit=${String(RECENT)}`, undefined, ctx.signal);
      if (!Array.isArray(recent)) throw new IntegrationError('invalid_response', 'Discord did not return the recent messages.');
      const nonce = nonceOf(ctx.operationKey);
      const mine = recent.find((message) => isRecord(message) && message['nonce'] === nonce && typeof message['id'] === 'string');
      if (isRecord(mine) && typeof mine['id'] === 'string') {
        return { status: 'applied', receipt: { provider: 'discord', operation: 'post_message', id: mine['id'], account: ctx.account, detail: { channel_id: post.channelId } } };
      }
      return recent.length < RECENT
        ? { status: 'not_applied' }
        : { status: 'unknown', message: 'The message is not among the channel’s latest 50. Look in the channel before posting again.', retrySafe: false };
    },
  });

  return {
    provider: 'discord',
    retrySafe: false,
    ...fixedOps({ post_message: postMessage }),
    configured: () => secretOf(options.settings, DISCORD_KEYS.token) !== '',
    async account(signal) {
      return `discord:${await botId(signal)}`;
    },
    secrets: () => [secretOf(options.settings, DISCORD_KEYS.token)],
  };
}
