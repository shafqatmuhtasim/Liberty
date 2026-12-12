/**
 * A deliberately small strict-schema kit. An operation payload is parsed field by field; a key the schema
 * does not name is an error, so nothing rides along into a provider call.
 */
export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };
export type Parse<T> = (raw: unknown) => Parsed<T>;

const pass = <T>(value: T): Parsed<T> => ({ ok: true, value });
const fail = (error: string): Parsed<never> => ({ ok: false, error });

// oxlint-disable-next-line no-control-regex -- reject non-printable characters in an approval payload
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LINE_BREAK = /[\r\n]/;
const EMAIL = /^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,255}\.[A-Za-z]{2,}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:/#@-]{0,199}$/;

export function text(min: number, max: number): Parse<string> {
  return (raw) => {
    if (typeof raw !== 'string') return fail('must be text');
    const value = raw.trim();
    if (value.length < min) return fail(min === 1 ? 'is required' : `must be at least ${String(min)} characters`);
    if (value.length > max) return fail(`must be at most ${String(max)} characters`);
    return CONTROL.test(value) ? fail('contains control characters') : pass(value);
  };
}

export function line(min: number, max: number): Parse<string> {
  const inner = text(min, max);
  return (raw) => {
    const parsed = inner(raw);
    return parsed.ok && LINE_BREAK.test(parsed.value) ? fail('must be one line') : parsed;
  };
}

export const id: Parse<string> = (raw) => {
  const parsed = line(1, 200)(raw);
  return parsed.ok && !ID.test(parsed.value) ? fail('is not a valid identifier') : parsed;
};

export const email: Parse<string> = (raw) => {
  const parsed = line(3, 320)(raw);
  return parsed.ok && !EMAIL.test(parsed.value) ? fail('is not an email address') : parsed;
};

export const httpUrl: Parse<string> = (raw) => {
  const parsed = line(1, 2000)(raw);
  if (!parsed.ok) return parsed;
  try {
    const u = new URL(parsed.value);
    return u.protocol === 'https:' || u.protocol === 'http:' ? pass(u.toString()) : fail('must be an http(s) link');
  } catch {
    return fail('is not a link');
  }
};

export function oneOf<const T extends string>(...allowed: readonly T[]): Parse<T> {
  return (raw) => (typeof raw === 'string' && (allowed as readonly string[]).includes(raw) ? pass(raw as T) : fail(`must be one of ${allowed.join(', ')}`));
}

export function int(min: number, max: number): Parse<number> {
  return (raw) => (typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max ? pass(raw) : fail(`must be a whole number from ${String(min)} to ${String(max)}`));
}

export const bool: Parse<boolean> = (raw) => (typeof raw === 'boolean' ? pass(raw) : fail('must be true or false'));

export const finite: Parse<number> = (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? pass(raw) : fail('must be a number'));

export function list<T>(item: Parse<T>, min: number, max: number): Parse<readonly T[]> {
  return (raw) => {
    if (!Array.isArray(raw)) return fail('must be a list');
    if (raw.length < min || raw.length > max) return fail(`must have ${String(min)} to ${String(max)} entries`);
    const out: T[] = [];
    for (const [i, entry] of raw.entries()) {
      const parsed = item(entry);
      if (!parsed.ok) return fail(`entry ${String(i + 1)} ${parsed.error}`);
      out.push(parsed.value);
    }
    return pass(out);
  };
}

export interface Field<T = unknown> {
  readonly parse: Parse<T>;
  readonly optional: boolean;
}
export const req = <T>(parse: Parse<T>): Field<T> => ({ parse, optional: false });
export const opt = <T>(parse: Parse<T>): Field<T> => ({ parse, optional: true });

export type Shape = Readonly<Record<string, Field>>;
type FieldValue<F> = F extends Field<infer T> ? T : never;
type RequiredKeys<S extends Shape> = { [K in keyof S]: S[K]['optional'] extends true ? never : K }[keyof S];
export type Out<S extends Shape> = { readonly [K in RequiredKeys<S>]: FieldValue<S[K]> } & { readonly [K in Exclude<keyof S, RequiredKeys<S>>]?: FieldValue<S[K]> };

function parseMember(key: string, field: Field, raw: Record<string, unknown>): Parsed<unknown> | null {
  const present = raw[key] !== undefined && raw[key] !== null;
  if (!present) return field.optional ? null : fail(`${key} is required`);
  const parsed = field.parse(raw[key]);
  return parsed.ok ? parsed : fail(`${key} ${parsed.error}`);
}

export function object<S extends Shape>(shape: S): Parse<Out<S>> {
  return (raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fail('payload must be an object');
    const input = raw as Record<string, unknown>;
    const unknown = Object.keys(input).find((k) => !(k in shape));
    if (unknown !== undefined) return fail(`${unknown} is not an allowed field`);
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(shape)) {
      const parsed = parseMember(key, field, input);
      if (parsed === null) continue;
      if (!parsed.ok) return parsed;
      out[key] = parsed.value;
    }
    return pass(out as Out<S>);
  };
}
