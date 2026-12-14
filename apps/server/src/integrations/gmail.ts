import { asPayload, defineOp, done, fixedOps, listOf, listed, requireText, secretOf, sha, type AdapterContext, type EffectAdapter } from './effect-kit';
import { isRecord, parseJson, sendHttp, statusFailure, type HttpLimits } from './http';
import { IntegrationError, type EffectResult, type FetchLike, type IntegrationSettings, type ReconcileResult } from './types';

/**
 * Gmail, for the two things Liberty may do with it: send one message or save one draft, only to recipients the operator
 * listed under "Allowed recipients". Gmail has no idempotency key, so every message carries an `X-Liberty-Operation`
 * header and a retry first looks for it before sending again.
 */

export const GMAIL_KEYS = { token: 'GMAIL_ACCESS_TOKEN', recipients: 'GMAIL_SEND_TO' } as const;
const DEFAULT_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const ADDRESS = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const MARKER = 'x-liberty-operation';

interface Mail {
  readonly to: readonly string[];
  readonly subject: string;
  readonly body: string;
}

const base64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');

function encodeHeader(text: string): string {
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

export function rawMessage(mail: Mail, operationKey: string): string {
  const lines = [
    `To: ${mail.to.join(', ')}`,
    `Subject: ${encodeHeader(mail.subject)}`,
    `X-Liberty-Operation: ${sha(operationKey)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(mail.body, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'),
  ];
  return base64url(lines.join('\r\n'));
}

function prepareMail(payload: unknown, allowed: readonly string[]): Mail {
  const p = asPayload(payload, ['to', 'subject', 'body']);
  const to = p['to'];
  if (!Array.isArray(to) || to.length < 1 || to.length > 5 || !to.every((each) => typeof each === 'string' && ADDRESS.test(each))) {
    throw new IntegrationError('invalid_input', '"to" must list one to five email addresses.');
  }
  const blocked = (to as string[]).find((address) => !listed(address, allowed));
  if (blocked) throw new IntegrationError('not_allowed', 'A recipient is not on the allowed recipients list in Settings > Connectors.');
  const subject = requireText(p, 'subject', 300);
  if (/[\r\n]/.test(subject)) throw new IntegrationError('invalid_input', '"subject" must be one line.');
  return { to: (to as string[]).map((each) => each.toLowerCase()), subject, body: requireText(p, 'body', 50_000) };
}

interface GmailApi {
  get(path: string, signal: AbortSignal): Promise<Readonly<Record<string, unknown>>>;
  post(path: string, body: unknown, signal: AbortSignal): Promise<Readonly<Record<string, unknown>>>;
}

function api(token: string, base: string, fetchImpl: FetchLike, limits: HttpLimits): GmailApi {
  const host = new URL(base).host;
  const headers = { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json' };
  const run = async (method: 'GET' | 'POST', path: string, body: unknown, signal: AbortSignal) => {
    const response = await sendHttp(fetchImpl, { url: `${base}${path}`, method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, signal, limits);
    if (response.status < 200 || response.status >= 300) throw statusFailure(response.status, host, [token], response.text);
    const json = parseJson(response.text, 'Gmail');
    if (!isRecord(json)) throw new IntegrationError('invalid_response', 'Gmail returned an unexpected body.');
    return json;
  };
  return { get: (path, signal) => run('GET', path, undefined, signal), post: (path, body, signal) => run('POST', path, body, signal) };
}

function idOf(json: Readonly<Record<string, unknown>>, what: string): string {
  const id = json['id'];
  if (typeof id !== 'string' || id === '') throw new IntegrationError('invalid_response', `Gmail did not return an id for the ${what}.`);
  return id;
}

/** Ids of messages or drafts whose subject and recipient match, newest first. Search can lag, so a miss proves nothing. */
async function candidates(gmail: GmailApi, kind: 'messages' | 'drafts', mail: Mail, signal: AbortSignal): Promise<string[]> {
  const q = encodeURIComponent(`${kind === 'messages' ? 'in:sent ' : ''}to:${mail.to[0] ?? ''} subject:"${mail.subject.replace(/"/g, '')}"`);
  const listing = await gmail.get(`/${kind}?q=${q}&maxResults=10&includeSpamTrash=true`, signal);
  const rows = Array.isArray(listing[kind]) ? (listing[kind] as unknown[]) : [];
  return rows.flatMap((row) => (isRecord(row) && typeof row['id'] === 'string' ? [row['id']] : []));
}

async function carriesMarker(gmail: GmailApi, kind: 'messages' | 'drafts', id: string, marker: string, signal: AbortSignal): Promise<boolean> {
  const path = kind === 'drafts' ? `/drafts/${encodeURIComponent(id)}?format=metadata&metadataHeaders=X-Liberty-Operation` : `/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=X-Liberty-Operation`;
  const found = await gmail.get(path, signal);
  const message = kind === 'drafts' && isRecord(found['message']) ? found['message'] : found;
  const payload = isRecord(message['payload']) ? message['payload'] : {};
  const headers = Array.isArray(payload['headers']) ? payload['headers'] : [];
  return headers.some((header) => isRecord(header) && String(header['name']).toLowerCase() === MARKER && header['value'] === marker);
}

export interface GmailOptions {
  readonly settings: IntegrationSettings;
  readonly fetch: FetchLike;
  readonly limits: HttpLimits;
  readonly base?: string | undefined;
  readonly ensureFreshToken?: ((provider: 'gmail' | 'gcal', signal: AbortSignal) => Promise<void>) | undefined;
}

export function createGmailAdapter(options: GmailOptions): EffectAdapter {
  const base = options.base ?? DEFAULT_BASE;
  const client = () => {
    const token = secretOf(options.settings, GMAIL_KEYS.token);
    if (token === '') throw new IntegrationError('not_configured', 'Add the Gmail access token in Settings > Connectors.');
    return api(token, base, options.fetch, options.limits);
  };
  const allowed = () => listOf(options.settings, GMAIL_KEYS.recipients);

  const deliver = (kind: 'messages' | 'drafts') =>
    defineOp<Mail>({
      prepare: (payload) => prepareMail(payload, allowed()),
      async send(mail, ctx: AdapterContext): Promise<EffectResult> {
        await options.ensureFreshToken?.('gmail', ctx.signal);
        const raw = rawMessage(mail, ctx.operationKey);
        const gmail = client();
        const sent = kind === 'messages' ? await gmail.post('/messages/send', { raw }, ctx.signal) : await gmail.post('/drafts', { message: { raw } }, ctx.signal);
        const detail = { to: mail.to.join(', '), subject: mail.subject };
        return done({ provider: 'gmail', operation: kind === 'messages' ? 'send_message' : 'create_draft', id: idOf(sent, kind === 'messages' ? 'message' : 'draft'), account: ctx.account, detail });
      },
      async reconcile(mail, ctx): Promise<ReconcileResult> {
        await options.ensureFreshToken?.('gmail', ctx.signal);
        const gmail = client();
        const marker = sha(ctx.operationKey);
        for (const id of await candidates(gmail, kind, mail, ctx.signal)) {
          if (await carriesMarker(gmail, kind, id, marker, ctx.signal)) {
            return { status: 'applied', receipt: { provider: 'gmail', operation: kind === 'messages' ? 'send_message' : 'create_draft', id, account: ctx.account, detail: { to: mail.to.join(', '), subject: mail.subject } } };
          }
        }
        return { status: 'unknown', message: 'Gmail search shows nothing yet, and search can lag. Check Sent before sending again.', retrySafe: false };
      },
    });

  return {
    provider: 'gmail',
    retrySafe: false,
    ...fixedOps({ send_message: deliver('messages'), create_draft: deliver('drafts') }),
    configured: () => secretOf(options.settings, GMAIL_KEYS.token) !== '' || secretOf(options.settings, 'GMAIL_REFRESH_TOKEN') !== '',
    async account(signal) {
      await options.ensureFreshToken?.('gmail', signal);
      const profile = await client().get('/profile', signal);
      const address = profile['emailAddress'];
      if (typeof address !== 'string' || !address.includes('@')) throw new IntegrationError('invalid_response', 'Gmail did not report which account this token belongs to.');
      return `gmail:${address.toLowerCase()}`;
    },
    secrets: () => [secretOf(options.settings, GMAIL_KEYS.token)],
  };
}
