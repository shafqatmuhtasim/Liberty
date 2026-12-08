import type { CalendarSpan, ConnectorContext, ConnectorDef, ConnectorId, ExternalDelta, ServerImpl, SpaceId } from '@liberty/module-sdk';
import { sealExternalText } from '@liberty/module-sdk';
import type { contract } from './contract';
import { urgencyRules } from './contract';

type Instant = CalendarSpan['start'];

const ID = 'gcal' as ConnectorId;
const API = 'https://www.googleapis.com/calendar/v3';
const WINDOW_DAYS = 7;
const MINUTE = 60_000;
export const STARTER_CURSOR = 'starter:1';

export interface GcalConfig {
  /** Calendar id (`primary`, `team@group.calendar.google.com`) → Space. */
  readonly spaces?: Readonly<Record<string, SpaceId>>;
  /** Calendars to mirror. Defaults to `primary`. */
  readonly calendars?: readonly string[];
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);
const instant = (ms: number) => new Date(ms).toISOString() as Instant;

function configOf(raw: unknown): GcalConfig {
  if (!isRecord(raw)) return {};
  const calendars = Array.isArray(raw['calendars']) ? raw['calendars'].filter((c): c is string => typeof c === 'string' && c.trim() !== '') : [];
  return { ...(isRecord(raw['spaces']) ? { spaces: raw['spaces'] as GcalConfig['spaces'] } : {}), ...(calendars.length > 0 ? { calendars } : {}) };
}

export function spaceMapping(config: unknown): ReadonlyMap<string, SpaceId> {
  const spaces = configOf(config).spaces ?? {};
  return new Map(
    Object.entries(spaces)
      .filter(([, space]) => typeof space === 'string' && space !== '')
      .map(([calendar, space]) => [calendar.toLowerCase(), space]),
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
  readonly calendar: string;
  readonly organizer: string;
  readonly title: string;
  readonly details: string;
  readonly span: CalendarSpan;
  readonly allDay: boolean;
  readonly needsRsvp: boolean;
  readonly cancelled: boolean;
}

const minutesOf = (span: CalendarSpan) => Math.round((Date.parse(span.end) - Date.parse(span.start)) / MINUTE);

function delta(d: DeltaInput): ExternalDelta {
  const when = d.allDay ? `All day from ${d.span.start.slice(0, 10)}` : `Starts ${d.span.start} for ${minutesOf(d.span)} minutes`;
  const raw = [`${d.title}. ${when}.`, d.needsRsvp ? 'You have not replied yet.' : '', d.details].filter((s) => s !== '').join('\n');
  return {
    externalId: d.externalId,
    revision: d.revision,
    routeKey: d.calendar.toLowerCase(),
    sender: sealExternalText(d.organizer),
    subject: sealExternalText(d.title),
    raw: sealExternalText(raw),
    facts: {
      mentionsMe: false,
      senderLists: [],
      tags: ['event', ...(d.allDay ? ['all_day'] : []), ...(d.needsRsvp ? ['needs_rsvp'] : [])],
      text: sealExternalText(`${d.title}\n${d.details}`),
      deadline: d.allDay ? null : d.span.start,
      awaitingMe: d.needsRsvp,
    },
    event: d.span,
    deleted: d.cancelled,
  };
}

/** Built at sync time: the founder sync sits inside the next two hours of whenever you first open Liberty. */
export function starterDeltas(nowMs: number): readonly ExternalDelta[] {
  const sync = Math.floor((nowMs + 90 * MINUTE) / (5 * MINUTE)) * 5 * MINUTE;
  const playtest = Math.ceil((nowMs + 26 * 60 * MINUTE) / (60 * MINUTE)) * 60 * MINUTE;
  const founderSpan = { start: instant(sync), end: instant(sync + 30 * MINUTE) };
  const playtestSpan = { start: instant(playtest), end: instant(playtest + 90 * MINUTE) };
  return [
    delta({
      externalId: 'starter:gcal:founder-sync',
      revision: founderSpan.start,
      calendar: 'primary',
      organizer: 'Priya Raman',
      title: 'Founder sync',
      details: 'Agenda: Zitemaker Pro conversion numbers, the investor update due Thursday, and who owns the storefront launch.',
      span: founderSpan,
      allDay: false,
      needsRsvp: false,
      cancelled: false,
    }),
    delta({
      externalId: 'starter:gcal:minecraft-playtest',
      revision: playtestSpan.start,
      calendar: 'primary',
      organizer: 'Theo',
      title: 'Minecraft server playtest',
      details: 'Full playtest of the 1.21.4 build with the new chunk loader. Bring a second account for the PvP arena.',
      span: playtestSpan,
      allDay: false,
      needsRsvp: true,
      cancelled: false,
    }),
  ];
}

interface Moment {
  readonly dateTime?: string;
  readonly date?: string;
}
interface CalendarEvent {
  readonly id: string;
  readonly etag?: string;
  readonly updated?: string;
  readonly status?: string;
  readonly summary?: string;
  readonly description?: string;
  readonly location?: string;
  readonly start?: Moment;
  readonly end?: Moment;
  readonly organizer?: { readonly email?: string; readonly displayName?: string };
  readonly attendees?: readonly { readonly self?: boolean; readonly responseStatus?: string }[];
}

const momentMs = (m: Moment | undefined) => Date.parse(m?.dateTime ?? (m?.date ? `${m.date}T00:00:00Z` : ''));

export function eventDelta(calendar: string, e: CalendarEvent): ExternalDelta | null {
  const start = momentMs(e.start);
  const end = momentMs(e.end);
  if (e.status !== 'cancelled' && !Number.isFinite(start)) return null;
  const span = Number.isFinite(start) ? { start: instant(start), end: instant(Number.isFinite(end) ? end : start) } : { start: instant(0), end: instant(0) };
  return delta({
    externalId: `event:${calendar}:${e.id}`,
    revision: e.etag ?? e.updated ?? span.start,
    calendar,
    organizer: e.organizer?.displayName ?? e.organizer?.email ?? calendar,
    title: e.summary?.trim() || 'Untitled event',
    details: [e.location ? `Where: ${e.location}.` : '', e.description ?? ''].filter((s) => s !== '').join('\n'),
    span,
    allDay: e.start?.dateTime === undefined,
    needsRsvp: e.attendees?.some((a) => a.self === true && a.responseStatus === 'needsAction') ?? false,
    cancelled: e.status === 'cancelled',
  });
}

const updatedMinOf = (cursor: string | null) => (cursor && cursor !== STARTER_CURSOR && Number.isFinite(Date.parse(cursor)) ? cursor : null);

export async function sync(ctx: ConnectorContext, cursor: string | null): Promise<{ readonly deltas: readonly ExternalDelta[]; readonly cursor: string }> {
  const token = await optionalSecret(ctx, 'GCAL_ACCESS_TOKEN');
  const nowMs = Date.now();
  if (token === '') return { deltas: cursor === STARTER_CURSOR ? [] : starterDeltas(nowMs), cursor: STARTER_CURSOR };
  const updatedMin = updatedMinOf(cursor);
  const deltas: ExternalDelta[] = [];
  for (const calendar of configOf(ctx.config).calendars ?? ['primary']) {
    const params = new URLSearchParams({
      timeMin: instant(nowMs),
      timeMax: instant(nowMs + WINDOW_DAYS * 24 * 60 * MINUTE),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '50',
      showDeleted: 'true',
    });
    if (updatedMin) params.set('updatedMin', updatedMin);
    const res = await fetch(`${API}/calendars/${encodeURIComponent(calendar)}/events?${params.toString()}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: ctx.signal,
    });
    if (!res.ok) throw new Error(`Google Calendar answered ${res.status} for ${calendar}`);
    const body = (await res.json()) as { readonly items?: readonly CalendarEvent[] };
    for (const e of body.items ?? []) {
      const d = eventDelta(calendar, e);
      if (d) deltas.push(d);
    }
  }
  return { deltas, cursor: instant(nowMs) };
}

export const gcalConnector: ConnectorDef = { id: ID, sync, urgencyRules, spaceMapping };

export const server: ServerImpl<typeof contract> = { connectors: { gcal: gcalConnector } };
