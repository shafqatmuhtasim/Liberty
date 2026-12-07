export type NonEmpty<T> = readonly [T, ...T[]];

export interface Schema<T> {
  parse(raw: unknown): T;
}

declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type LedgerId = Brand<string, 'LedgerId'>;
export type CardId = Brand<string, 'CardId'>;
export type SessionId = Brand<string, 'SessionId'>;
export type ThreadId = Brand<string, 'ThreadId'>;
export type TurnId = Brand<string, 'TurnId'>;
/** UI: uuidv7. Liber: uuidv5(turnId, toolCallId). */
export type CommandId = Brand<string, 'CommandId'>;
export type ProposalId = Brand<string, 'ProposalId'>;
export type TriggerId = Brand<string, 'TriggerId'>;
export type DeviceId = Brand<string, 'DeviceId'>;
export type ConnectorId = Brand<string, 'ConnectorId'>;
export type SubskillId = Brand<string, 'SubskillId'>;
export type DrillId = Brand<string, 'DrillId'>;
export type PresetId = Brand<string, 'PresetId'>;
export type GauntletAttemptId = Brand<string, 'GauntletAttemptId'>;
export type OccurrenceKey = Brand<string, 'OccurrenceKey'>;
/** Commit-ordered and global. */
export type StateVersion = Brand<number, 'StateVersion'>;
export type ItemVersion = Brand<number, 'ItemVersion'>;
export type IsoDate = Brand<string, 'IsoDate'>;
export type Instant = Brand<string, 'Instant'>;

declare const kindTag: unique symbol;
export type ItemId<K extends string = string> = Brand<string, 'ItemId'> & { readonly [kindTag]?: K };
export type SpaceId = ItemId<'space'>;

export const isNonEmpty = <T>(xs: readonly T[]): xs is NonEmpty<T> => xs.length > 0;

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseInstant(raw: unknown): Instant | null {
  return typeof raw === 'string' && INSTANT.test(raw) && Number.isFinite(Date.parse(raw)) ? (raw as Instant) : null;
}

export function parseIsoDate(raw: unknown): IsoDate | null {
  if (typeof raw !== 'string' || !ISO_DATE.test(raw)) return null;
  const ms = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(raw) ? (raw as IsoDate) : null;
}

export const instantMs = (i: Instant): number => Date.parse(i);
export const instantFromMs = (ms: number): Instant => new Date(ms).toISOString() as Instant;
/** The calendar day as written by the device that recorded the instant. */
export const dayOf = (i: Instant): IsoDate => i.slice(0, 10) as IsoDate;

/** uuidv7: time-ordered, so ids sort roughly by creation across devices. */
export function newItemId<K extends string>(): ItemId<K> {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let ms = Date.now();
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` as ItemId<K>;
}

/** Total order shared by every device: time first, then id to break ties. */
export function compareInstantThenId(a: { at: Instant; id: string }, b: { at: Instant; id: string }): number {
  const dt = instantMs(a.at) - instantMs(b.at);
  if (dt !== 0) return dt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
