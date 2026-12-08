import type { ConnectorContext, ConnectorDef, ConnectorId, ExternalDelta, ServerImpl, SpaceId } from '@liberty/module-sdk';
import { sealExternalText } from '@liberty/module-sdk';
import type { contract } from './contract';
import { urgencyRules } from './contract';

const ID = 'gmail' as ConnectorId;
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const MAX_MESSAGES = 25;
export const STARTER_CURSOR = 'starter:1';

export interface GmailConfig {
  /** Sender domain (`northbeam.vc`) → Space. */
  readonly spaces?: Readonly<Record<string, SpaceId>>;
  /** Addresses or domains whose mail counts as VIP. */
  readonly vip?: readonly string[];
  /** Addresses or domains whose mail counts as a client's. */
  readonly clients?: readonly string[];
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim().toLowerCase().replace(/^@/, '')) : [];

function configOf(raw: unknown): GmailConfig {
  if (!isRecord(raw)) return {};
  return { ...(isRecord(raw['spaces']) ? { spaces: raw['spaces'] as GmailConfig['spaces'] } : {}), vip: strings(raw['vip']), clients: strings(raw['clients']) };
}

export function spaceMapping(config: unknown): ReadonlyMap<string, SpaceId> {
  const spaces = configOf(config).spaces ?? {};
  return new Map(
    Object.entries(spaces)
      .filter(([, space]) => typeof space === 'string' && space !== '')
      .map(([domain, space]) => [domain.replace(/^@/, '').toLowerCase(), space]),
  );
}

async function optionalSecret(ctx: ConnectorContext, name: string): Promise<string> {
  return ctx.secret(name).then(
    (s) => s.trim(),
    () => '',
  );
}

/** `Maya Chen <maya@northbeam.vc>` → address and domain. */
export function parseFrom(from: string): { readonly address: string; readonly domain: string } {
  const address = (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();
  return { address, domain: address.split('@')[1] ?? '' };
}

function listsFor(address: string, domain: string, config: GmailConfig): ('vip' | 'client')[] {
  const on = (list: readonly string[] | undefined) => (list ?? []).some((entry) => entry === address || entry === domain);
  return [...(on(config.vip) ? (['vip'] as const) : []), ...(on(config.clients) ? (['client'] as const) : [])];
}

interface DeltaInput {
  readonly externalId: string;
  readonly revision: string;
  readonly from: string;
  readonly subject: string;
  readonly body: string;
  readonly lists: readonly ('vip' | 'client')[];
  readonly labels: readonly string[];
}

function delta(d: DeltaInput): ExternalDelta {
  const unread = d.labels.includes('unread');
  return {
    externalId: d.externalId,
    revision: d.revision,
    routeKey: parseFrom(d.from).domain,
    sender: sealExternalText(d.from),
    subject: sealExternalText(d.subject),
    raw: sealExternalText(d.body),
    facts: {
      mentionsMe: false,
      senderLists: d.lists,
      tags: d.labels,
      text: sealExternalText(`${d.subject}\n${d.body}`),
      deadline: null,
      awaitingMe: unread && /\?/.test(`${d.subject} ${d.body}`),
    },
    event: null,
    deleted: false,
  };
}

export const STARTER_DELTAS: readonly ExternalDelta[] = [
  delta({
    externalId: 'starter:gmail:investor-checkin',
    revision: 'starter-1',
    from: 'Maya Chen <maya@northbeam.vc>',
    subject: 'Quick check-in before Thursday',
    body: 'Hi! Before Thursday’s partner meeting, could you send a short update on Zitemaker: MRR, Pro conversions since launch, and what you need from us? A few bullet points is perfect.\n\nThanks,\nMaya',
    lists: ['vip'],
    labels: ['inbox', 'unread', 'important'],
  }),
  delta({
    externalId: 'starter:gmail:client-launch',
    revision: 'starter-1',
    from: 'Jordan Ellis <jordan@brightlane.co>',
    subject: 'Invoice #1042 and the storefront launch date',
    body: 'The invoice for the Zitemaker Pro storefront setup came through, thanks. Can we lock the launch for Monday the 15th? Our team will upload the final product photos by Friday.',
    lists: ['client'],
    labels: ['inbox', 'unread'],
  }),
];

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const decodeEntities = (s: string) => s.replace(/&(#39|amp|lt|gt|quot|apos|nbsp);/g, (_m, name: string) => ENTITIES[name] ?? '');

interface Message {
  readonly id: string;
  readonly historyId: string;
  readonly internalDate: string;
  readonly labelIds?: readonly string[];
  readonly snippet?: string;
  readonly payload?: { readonly headers?: readonly { readonly name: string; readonly value: string }[] };
}

export function messageDelta(m: Message, config: GmailConfig): ExternalDelta {
  const headerOf = (name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '';
  const from = headerOf('from');
  const { address, domain } = parseFrom(from);
  return delta({
    externalId: `message:${m.id}`,
    revision: m.historyId,
    from,
    subject: headerOf('subject'),
    body: decodeEntities(m.snippet ?? ''),
    lists: listsFor(address, domain, config),
    labels: (m.labelIds ?? []).map((l) => l.toLowerCase()),
  });
}

/** The cursor is the newest `internalDate` seen, in ms; Gmail's `after:` takes seconds. */
const queryFor = (cursor: string | null) => {
  const ms = cursor && cursor !== STARTER_CURSOR ? Number(cursor) : Number.NaN;
  return Number.isFinite(ms) ? `in:inbox after:${Math.floor(ms / 1000)}` : 'in:inbox newer_than:2d';
};

export async function sync(ctx: ConnectorContext, cursor: string | null): Promise<{ readonly deltas: readonly ExternalDelta[]; readonly cursor: string }> {
  const token = await optionalSecret(ctx, 'GMAIL_ACCESS_TOKEN');
  if (token === '') return { deltas: cursor === STARTER_CURSOR ? [] : STARTER_DELTAS, cursor: STARTER_CURSOR };
  const get = async <T>(path: string): Promise<T> => {
    const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: ctx.signal });
    if (!res.ok) throw new Error(`Gmail answered ${res.status} for ${path.split('?')[0]}`);
    return (await res.json()) as T;
  };
  const config = configOf(ctx.config);
  const list = await get<{ readonly messages?: readonly { readonly id: string }[] }>(
    `/messages?${new URLSearchParams({ q: queryFor(cursor), maxResults: String(MAX_MESSAGES) }).toString()}`,
  );
  const deltas: ExternalDelta[] = [];
  let newest = cursor && cursor !== STARTER_CURSOR && Number.isFinite(Number(cursor)) ? Number(cursor) : 0;
  for (const { id } of list.messages ?? []) {
    const m = await get<Message>(`/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
    deltas.push(messageDelta(m, config));
    newest = Math.max(newest, Number(m.internalDate) || 0);
  }
  return { deltas, cursor: String(newest === 0 ? Date.now() : newest) };
}

export const gmailConnector: ConnectorDef = { id: ID, sync, urgencyRules, spaceMapping };

export const server: ServerImpl<typeof contract> = { connectors: { gmail: gmailConnector } };
