import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ConnectorContext, ConnectorDef, ConnectorId, ExternalDelta, ServerImpl, SpaceId } from '@liberty/module-sdk';
import { sealExternalText } from '@liberty/module-sdk';
import type { contract, Family } from './contract';
import { FAMILIES, urgencyRules } from './contract';

const ID = 'zitemaker' as ConnectorId;
const MAX_PAGES = 5;
/** Webhooks older than this are refused, so a captured request cannot be replayed later. */
const MAX_SKEW_MS = 5 * 60_000;
export const STARTER_CURSOR = 'starter:1';

export interface ZitemakerConfig {
  /** Family (`support`, `orders`, `billing`, `ops`) → Space. `*` routes every family. */
  readonly spaces?: Readonly<Record<string, SpaceId>>;
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function spaceMapping(config: unknown): ReadonlyMap<string, SpaceId> {
  const spaces = isRecord(config) && isRecord(config['spaces']) ? config['spaces'] : {};
  const out = new Map<string, SpaceId>();
  const all = spaces['*'];
  if (typeof all === 'string' && all !== '') for (const family of FAMILIES) out.set(family, all as SpaceId);
  for (const [family, space] of Object.entries(spaces)) {
    if (family !== '*' && typeof space === 'string' && space !== '') out.set(family.toLowerCase(), space as SpaceId);
  }
  return out;
}

async function optionalSecret(ctx: ConnectorContext, name: string): Promise<string> {
  return ctx.secret(name).then(
    (s) => s.trim(),
    () => '',
  );
}

export interface ZitemakerEvent {
  readonly id: string;
  /** `support.ticket.created`, `order.created`, `subscription.upgraded`, `payment.failed`, `site.down`, … */
  readonly type: string;
  readonly created_at: string;
  /** The ticket, order or subscription the event is about; one card per ref. */
  readonly ref?: string;
  readonly title: string;
  readonly body?: string;
  readonly priority?: 'low' | 'normal' | 'high' | 'urgent';
  readonly customer?: { readonly name?: string; readonly email?: string; readonly plan?: string; readonly vip?: boolean };
}

export function familyOf(type: string): Family {
  const head = type.split('.')[0] ?? '';
  if (head === 'support') return 'support';
  if (head === 'order') return 'orders';
  if (head === 'subscription' || head === 'payment' || head === 'invoice') return 'billing';
  return 'ops';
}

const PAYING = new Set(['pro', 'business', 'agency']);
const AWAITING = new Set(['support.ticket.created', 'support.ticket.replied']);

export function eventDelta(e: ZitemakerEvent): ExternalDelta {
  const family = familyOf(e.type);
  const customer = e.customer ?? {};
  const sender = customer.name && customer.email ? `${customer.name} (${customer.email})` : (customer.name ?? customer.email ?? 'Zitemaker');
  const body = e.body ?? '';
  return {
    externalId: `${family}:${e.ref ?? e.id}`,
    revision: e.id,
    routeKey: family,
    sender: sealExternalText(sender),
    subject: sealExternalText(e.title),
    raw: sealExternalText(body === '' ? e.title : body),
    facts: {
      mentionsMe: false,
      senderLists: [...(customer.vip ? (['vip'] as const) : []), ...(PAYING.has(customer.plan?.toLowerCase() ?? '') ? (['client'] as const) : [])],
      tags: [family, e.type.replace(/\./g, '_'), ...(e.priority ? [`priority_${e.priority}`] : []), ...(e.type === 'site.down' ? ['site_down'] : [])],
      text: sealExternalText(`${e.title}\n${body}`),
      deadline: null,
      awaitingMe: AWAITING.has(e.type),
    },
    event: null,
    deleted: false,
  };
}

export const STARTER_DELTAS: readonly ExternalDelta[] = [
  eventDelta({
    id: 'starter-1',
    type: 'support.ticket.created',
    ref: 'starter-ticket-checkout',
    created_at: '2026-12-08T08:12:00Z',
    title: 'Checkout button does nothing on my store',
    body: 'Since this morning, customers on lumenbakery.zitemaker.site click Checkout and nothing happens. We have lost at least 6 orders already. This is our busiest week, please help ASAP.',
    priority: 'urgent',
    customer: { name: 'Ava Brooks', email: 'ava@lumenbakery.com', plan: 'pro' },
  }),
  eventDelta({
    id: 'starter-1',
    type: 'subscription.upgraded',
    ref: 'starter-sub-northside',
    created_at: '2026-12-08T07:40:00Z',
    title: 'Northside Cycles upgraded to Pro (annual)',
    body: 'Northside Cycles moved from Starter to Pro on the annual plan at $192 a year. Their store has 340 products and the custom domain northsidecycles.com.',
    customer: { name: 'Northside Cycles', email: 'owner@northsidecycles.com', plan: 'pro' },
  }),
];

const isEvent = (v: unknown): v is ZitemakerEvent =>
  isRecord(v) && typeof v['id'] === 'string' && typeof v['type'] === 'string' && typeof v['title'] === 'string' && typeof v['created_at'] === 'string';

export async function sync(ctx: ConnectorContext, cursor: string | null): Promise<{ readonly deltas: readonly ExternalDelta[]; readonly cursor: string }> {
  const [base, key] = await Promise.all([optionalSecret(ctx, 'ZITEMAKER_API_URL'), optionalSecret(ctx, 'ZITEMAKER_API_KEY')]);
  if (base === '' || key === '') return { deltas: cursor === STARTER_CURSOR ? [] : STARTER_DELTAS, cursor: STARTER_CURSOR };
  const deltas: ExternalDelta[] = [];
  let after = cursor && cursor !== STARTER_CURSOR ? cursor : null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ limit: '100' });
    if (after) params.set('after', after);
    const res = await fetch(`${base.replace(/\/+$/, '')}/v1/events?${params.toString()}`, {
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      signal: ctx.signal,
    });
    if (!res.ok) throw new Error(`Zitemaker answered ${res.status} for /v1/events`);
    const body = (await res.json()) as { readonly events?: readonly unknown[]; readonly next_cursor?: string | null };
    deltas.push(...(body.events ?? []).filter(isEvent).map(eventDelta));
    if (!body.next_cursor || body.next_cursor === after) break;
    after = body.next_cursor;
  }
  return { deltas, cursor: after ?? '' };
}

/**
 * `X-Zitemaker-Signature: sha256=<hex>` over `<X-Zitemaker-Timestamp>.<body>`, keyed by the webhook secret.
 * The timestamp is in ms and must be within five minutes of now.
 */
export function verifySignature(secret: string, body: Uint8Array, timestamp: string | undefined, signature: string | undefined, nowMs = Date.now()): boolean {
  const at = Number(timestamp);
  if (!timestamp || !Number.isFinite(at) || Math.abs(nowMs - at) > MAX_SKEW_MS || !signature?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')}`);
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const header = (headers: Readonly<Record<string, string>>, name: string) => Object.entries(headers).find(([k]) => k.toLowerCase() === name)?.[1];

export async function webhook(
  ctx: ConnectorContext,
  request: { readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array },
): Promise<readonly ExternalDelta[]> {
  const secret = await optionalSecret(ctx, 'ZITEMAKER_WEBHOOK_SECRET');
  if (secret === '') throw new Error('ZITEMAKER_WEBHOOK_SECRET is not set; unsigned webhooks are refused');
  if (!verifySignature(secret, request.body, header(request.headers, 'x-zitemaker-timestamp'), header(request.headers, 'x-zitemaker-signature'))) {
    throw new Error('Zitemaker webhook signature does not match or is stale');
  }
  const payload: unknown = JSON.parse(new TextDecoder().decode(request.body));
  const events = isRecord(payload) && Array.isArray(payload['events']) ? payload['events'] : [payload];
  return events.filter(isEvent).map(eventDelta);
}

export const zitemakerConnector: ConnectorDef = { id: ID, sync, webhook, urgencyRules, spaceMapping };

export const server: ServerImpl<typeof contract> = { connectors: { zitemaker: zitemakerConnector } };
