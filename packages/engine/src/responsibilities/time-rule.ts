/**
 * Typed, time-zone-aware time rules. Pure: no clock, no database. Every function takes the instant
 * it reasons about, so a test can replay any moment and two workers always agree.
 *
 * A rule stores wall-clock time plus an IANA zone, never a fixed UTC offset, so "09:00 every weekday"
 * stays at 09:00 across a daylight-saving change. A wall time that does not exist (spring forward)
 * resolves to the first instant after the gap; one that happens twice (fall back) resolves to the first.
 */

export type TimeRule =
  | { readonly kind: 'once'; readonly date: string; readonly time: string; readonly tz: string }
  | { readonly kind: 'daily'; readonly times: readonly string[]; readonly tz: string }
  | { readonly kind: 'weekly'; readonly days: readonly number[]; readonly times: readonly string[]; readonly tz: string }
  | { readonly kind: 'monthly'; readonly day: number; readonly times: readonly string[]; readonly tz: string };

export interface QuietHours {
  /** Local `HH:MM` when quiet time starts. */
  readonly from: string;
  /** Local `HH:MM` when it ends. A window that wraps midnight has `to` earlier than `from`. */
  readonly to: string;
  readonly tz: string;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_TIMES = 24;
const HORIZON_DAYS = { daily: 3, weekly: 9, monthly: 64 } as const;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    formatters.set(tz, f);
  }
  return f;
}

export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.trim() === '') return false;
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

export interface Wall {
  readonly y: number;
  readonly mo: number;
  readonly d: number;
  readonly h: number;
  readonly mi: number;
}

/** The wall clock in `tz` at an instant. */
export function wallOf(ms: number, tz: string): Wall {
  const parts = formatter(tz).formatToParts(new Date(ms));
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: num('year'), mo: num('month'), d: num('day'), h: num('hour'), mi: num('minute') };
}

/** UTC offset (ms, east positive) of `tz` at an instant. */
function offsetAt(ms: number, tz: string): number {
  const w = wallOf(ms, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - Math.floor(ms / MINUTE_MS) * MINUTE_MS;
}

const sameWall = (ms: number, tz: string, y: number, mo: number, d: number, h: number, mi: number): boolean => {
  const w = wallOf(ms, tz);
  return w.y === y && w.mo === mo && w.d === d && w.h === h && w.mi === mi;
};

/** The instant a wall time happens in `tz`; see the module note for gaps and repeats. */
export function wallToMs(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const candidates = [...new Set([guess - offsetAt(guess - DAY_MS * 1.5, tz), guess - offsetAt(guess + DAY_MS * 1.5, tz)])].sort((a, b) => a - b);
  const real = candidates.filter((c) => sameWall(c, tz, y, mo, d, h, mi));
  return real[0] ?? candidates[candidates.length - 1] ?? guess;
}

export const minutesOf = (clock: string): number => {
  const m = CLOCK.exec(clock);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

const daysInMonth = (y: number, mo: number): number => new Date(Date.UTC(y, mo, 0)).getUTCDate();

/** The calendar date `shift` days from a wall date. Pure calendar arithmetic. */
function shiftDate(w: Wall, shift: number): { y: number; mo: number; d: number; dow: number } {
  const t = new Date(Date.UTC(w.y, w.mo - 1, w.d + shift));
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), dow: t.getUTCDay() };
}

function occursOn(rule: TimeRule, date: { y: number; mo: number; d: number; dow: number }): boolean {
  switch (rule.kind) {
    case 'once':
      return rule.date === `${String(date.y).padStart(4, '0')}-${String(date.mo).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`;
    case 'daily':
      return true;
    case 'weekly':
      return rule.days.includes(date.dow);
    case 'monthly':
      return date.d === Math.min(rule.day, daysInMonth(date.y, date.mo));
  }
}

const timesOf = (rule: TimeRule): readonly string[] => (rule.kind === 'once' ? [rule.time] : rule.times);

function instantsOn(rule: TimeRule, date: { y: number; mo: number; d: number }): number[] {
  return timesOf(rule).map((t) => wallToMs(date.y, date.mo, date.d, Math.floor(minutesOf(t) / 60), minutesOf(t) % 60, rule.tz));
}

/** A one-off has exactly one instant, however far away its date is. */
function onceInstant(rule: Extract<TimeRule, { kind: 'once' }>): number {
  const [y = 0, mo = 1, d = 1] = rule.date.split('-').map(Number);
  return wallToMs(y, mo, d, Math.floor(minutesOf(rule.time) / 60), minutesOf(rule.time) % 60, rule.tz);
}

/** The first occurrence strictly after `afterMs`, or null when the rule has none left. */
export function nextOccurrence(rule: TimeRule, afterMs: number): number | null {
  if (rule.kind === 'once') {
    const t = onceInstant(rule);
    return t > afterMs ? t : null;
  }
  const wall = wallOf(afterMs, rule.tz);
  for (let shift = -1; shift <= HORIZON_DAYS[rule.kind]; shift++) {
    const date = shiftDate(wall, shift);
    if (!occursOn(rule, date)) continue;
    const later = instantsOn(rule, date).filter((t) => t > afterMs);
    if (later.length > 0) return Math.min(...later);
  }
  return null;
}

/** The latest occurrence at or before `atMs`, or null when none has happened yet. */
export function previousOccurrence(rule: TimeRule, atMs: number): number | null {
  if (rule.kind === 'once') {
    const t = onceInstant(rule);
    return t <= atMs ? t : null;
  }
  const wall = wallOf(atMs, rule.tz);
  for (let shift = 1; shift >= -HORIZON_DAYS[rule.kind]; shift--) {
    const date = shiftDate(wall, shift);
    if (!occursOn(rule, date)) continue;
    const earlier = instantsOn(rule, date).filter((t) => t <= atMs);
    if (earlier.length > 0) return Math.max(...earlier);
  }
  return null;
}

function localMinutes(ms: number, tz: string): number {
  const w = wallOf(ms, tz);
  return w.h * 60 + w.mi;
}

export function inQuietHours(ms: number, quiet: QuietHours | null): boolean {
  if (quiet === null) return false;
  const from = minutesOf(quiet.from);
  const to = minutesOf(quiet.to);
  if (from === to) return false;
  const now = localMinutes(ms, quiet.tz);
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/** When the quiet window that covers `ms` ends; `ms` itself when it is not quiet. */
export function quietEnd(ms: number, quiet: QuietHours | null): number {
  if (quiet === null || !inQuietHours(ms, quiet)) return ms;
  return nextOccurrence({ kind: 'daily', times: [quiet.to], tz: quiet.tz }, ms) ?? ms;
}

/** The local calendar day (`YYYY-MM-DD`) of an instant in `tz`; the key for a per-day budget window. */
export function localDayKey(ms: number, tz: string): string {
  const w = wallOf(ms, tz);
  return `${String(w.y).padStart(4, '0')}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
}

const isClock = (v: unknown): v is string => typeof v === 'string' && CLOCK.test(v);

function parseTimes(raw: unknown, issues: string[]): readonly string[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_TIMES || !raw.every(isClock)) {
    issues.push('times must be 1 to 24 values formatted HH:MM');
    return [];
  }
  return [...new Set(raw as string[])].sort();
}

function validDate(raw: unknown): raw is string {
  const m = typeof raw === 'string' ? DATE.exec(raw) : null;
  return m !== null && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().startsWith(raw as string);
}

type Obj = Readonly<Record<string, unknown>>;
const asObj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null);

function parseDays(raw: unknown, issues: string[]): readonly number[] {
  const ok = Array.isArray(raw) && raw.length > 0 && raw.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (!ok) issues.push('days must list weekdays 0 (Sunday) to 6');
  return ok ? [...new Set(raw as number[])].sort() : [];
}

function parseRuleBody(o: Obj, tz: string, issues: string[]): TimeRule | null {
  switch (o['kind']) {
    case 'once':
      if (!validDate(o['date'])) issues.push('date must be a real YYYY-MM-DD');
      if (!isClock(o['time'])) issues.push('time must be HH:MM');
      return issues.length === 0 ? { kind: 'once', date: o['date'] as string, time: o['time'] as string, tz } : null;
    case 'daily':
      return { kind: 'daily', times: parseTimes(o['times'], issues), tz };
    case 'weekly':
      return { kind: 'weekly', days: parseDays(o['days'], issues), times: parseTimes(o['times'], issues), tz };
    case 'monthly': {
      const day = o['day'];
      if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31) issues.push('day must be 1 to 31');
      return { kind: 'monthly', day: typeof day === 'number' ? day : 1, times: parseTimes(o['times'], issues), tz };
    }
    default:
      issues.push('kind must be once, daily, weekly or monthly');
      return null;
  }
}

/** Decodes untrusted JSON into a rule, or lists what is wrong. */
export function parseTimeRule(raw: unknown): { readonly rule: TimeRule } | { readonly issues: readonly string[] } {
  const o = asObj(raw);
  const issues: string[] = [];
  if (o === null) return { issues: ['rule must be an object'] };
  if (!isTimeZone(o['tz'])) issues.push('tz must be an IANA time zone');
  const rule = isTimeZone(o['tz']) ? parseRuleBody(o, o['tz'], issues) : null;
  return rule !== null && issues.length === 0 ? { rule } : { issues };
}

export function parseQuietHours(raw: unknown): { readonly quiet: QuietHours | null } | { readonly issues: readonly string[] } {
  if (raw === null) return { quiet: null };
  const o = asObj(raw);
  if (o === null || !isClock(o['from']) || !isClock(o['to']) || !isTimeZone(o['tz'])) return { issues: ['quiet hours need from and to as HH:MM and an IANA tz'] };
  return { quiet: { from: o['from'], to: o['to'], tz: o['tz'] } };
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const ordinal = (n: number): string => `${String(n)}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** A plain-words line for a rule, such as "Every weekday at 09:00 and 15:00". */
export function describeRule(rule: TimeRule): string {
  const at = timesOf(rule).join(' and ');
  switch (rule.kind) {
    case 'once':
      return `${rule.date} at ${at}`;
    case 'daily':
      return `Every day at ${at}`;
    case 'weekly':
      return `${weekdaysLabel(rule.days)} at ${at}`;
    case 'monthly':
      return `The ${ordinal(rule.day)} of each month at ${at}`;
  }
}

function weekdaysLabel(days: readonly number[]): string {
  const key = [...days].sort().join('');
  if (key === '12345') return 'Every weekday';
  if (key === '0123456') return 'Every day';
  return `Every ${days.map((d) => DAY_NAMES[d] ?? '').join(', ')}`;
}
