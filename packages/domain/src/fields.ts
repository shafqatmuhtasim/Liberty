import * as z from 'zod';
import type { Instant, IsoDate, ItemId, NonEmpty, Schema } from './ids';
import { isNonEmpty, parseInstant, parseIsoDate } from './ids';

export type FieldSpec =
  | { readonly t: 'text'; readonly nullable?: true }
  | { readonly t: 'enum'; readonly of: readonly string[]; readonly nullable?: true }
  | { readonly t: 'date'; readonly nullable?: true }
  | { readonly t: 'instant'; readonly nullable?: true }
  | { readonly t: 'number'; readonly nullable?: true }
  | { readonly t: 'bool'; readonly nullable?: true }
  | { readonly t: 'ref'; readonly to: string; readonly nullable?: true }
  | { readonly t: 'doc'; readonly schema: Schema<unknown>; readonly nullable?: true };
export type Fields = Readonly<Record<string, FieldSpec>>;

type RawValue<S> = S extends { readonly t: 'text' } ? string
  : S extends { readonly t: 'enum'; readonly of: readonly (infer E)[] } ? E
  : S extends { readonly t: 'date' } ? IsoDate
  : S extends { readonly t: 'instant' } ? Instant
  : S extends { readonly t: 'number' } ? number
  : S extends { readonly t: 'bool' } ? boolean
  : S extends { readonly t: 'ref'; readonly to: infer K extends string } ? ItemId<K>
  : S extends { readonly t: 'doc'; readonly schema: Schema<infer V> } ? V
  : never;
export type ValueOf<S> = S extends { readonly nullable: true } ? RawValue<S> | null : RawValue<S>;
export type Infer<F> = { readonly [P in keyof F]: ValueOf<F[P]> };

export const f = {
  text: { t: 'text' } as const,
  date: { t: 'date' } as const,
  instant: { t: 'instant' } as const,
  number: { t: 'number' } as const,
  bool: { t: 'bool' } as const,
  oneOf: <const V extends readonly string[]>(...of: V) => ({ t: 'enum', of }) as const,
  ref: <const K extends string>(to: K) => ({ t: 'ref', to }) as const,
  doc: <V>(s: Schema<V>) => ({ t: 'doc', schema: s }) as const,
  opt: <const S extends FieldSpec>(s: S) => ({ ...s, nullable: true as const }),
};

/**
 * Accepting a tainted proposal endorses closed-vocabulary values only.
 * Free text keeps `external`. Derived from the field type, so a new field
 * cannot be forgotten from an allowlist.
 */
export const endorsable = (s: FieldSpec): boolean => s.t !== 'text' && s.t !== 'doc';

export type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: NonEmpty<string> };

/** Thrown by hand-written `Schema<T>`s so their issues survive into `Parsed`. */
export class SchemaIssues extends Error {
  readonly issues: NonEmpty<string>;
  constructor(issues: NonEmpty<string>) {
    super(issues.join('; '));
    this.issues = issues;
  }
}

function docIssues(field: string, error: unknown): readonly string[] {
  if (error instanceof z.ZodError) {
    return error.issues.map((i) => `${[field, ...i.path.map(String)].join('.')}: ${i.message}`);
  }
  if (error instanceof SchemaIssues) return error.issues.map((m) => `${field}: ${m}`);
  return [`${field}: ${error instanceof Error ? error.message : 'invalid'}`];
}

function parseValue(field: string, spec: FieldSpec, raw: unknown): Parsed<unknown> {
  const bad = (why: string): Parsed<unknown> => ({ ok: false, issues: [`${field}: ${why}`] });
  if (raw === null || raw === undefined) return spec.nullable ? { ok: true, value: null } : bad('required');
  switch (spec.t) {
    case 'text':
      return typeof raw === 'string' ? { ok: true, value: raw } : bad('expected text');
    case 'enum':
      return typeof raw === 'string' && spec.of.includes(raw) ? { ok: true, value: raw } : bad(`expected one of ${spec.of.join(', ')}`);
    case 'date': {
      const d = parseIsoDate(raw);
      return d === null ? bad('expected YYYY-MM-DD') : { ok: true, value: d };
    }
    case 'instant': {
      const i = parseInstant(raw);
      return i === null ? bad('expected ISO-8601 instant with offset') : { ok: true, value: i };
    }
    case 'number':
      return typeof raw === 'number' && Number.isFinite(raw) ? { ok: true, value: raw } : bad('expected finite number');
    case 'bool':
      return typeof raw === 'boolean' ? { ok: true, value: raw } : bad('expected boolean');
    case 'ref':
      return typeof raw === 'string' && raw.length > 0 ? { ok: true, value: raw } : bad(`expected ${spec.to} id`);
    case 'doc':
      try {
        return { ok: true, value: spec.schema.parse(raw) };
      } catch (error) {
        const issues = docIssues(field, error);
        return isNonEmpty(issues) ? { ok: false, issues } : bad('invalid');
      }
  }
}

/** Strict: unknown keys are rejected so a model cannot smuggle extra state through a record. */
export function parseFields<F extends Fields>(spec: F, raw: unknown): Parsed<Infer<F>> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, issues: ['expected an object'] };
  const input = raw as Readonly<Record<string, unknown>>;
  const out: Record<string, unknown> = {};
  const issues: string[] = [];
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(spec, key)) issues.push(`${key}: unknown field`);
  }
  for (const [key, fieldSpec] of Object.entries(spec)) {
    const r = parseValue(key, fieldSpec, Object.hasOwn(input, key) ? input[key] : undefined);
    if (r.ok) out[key] = r.value;
    else issues.push(...r.issues);
  }
  return isNonEmpty(issues) ? { ok: false, issues } : { ok: true, value: out as Infer<F> };
}
