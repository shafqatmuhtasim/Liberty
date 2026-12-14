export class BadCapabilityInput extends Error {}

export type CapabilityTrust =
  | 'read_clean'
  | 'read_private'
  | 'read_external'
  | 'write_artifact'
  | 'propose_only'
  | 'quarantined_extract';

export type CapabilityScope =
  | 'web'
  | 'browser'
  | 'vfs'
  | 'artifacts'
  | 'extract'
  | 'propose'
  | 'gmail'
  | 'gcal'
  | 'github'
  | 'discord'
  | 'zitemaker'
  | 'mcp';

export interface CapabilityDef<I = unknown, O = unknown, C = unknown> {
  readonly name: string;
  readonly scope: CapabilityScope;
  readonly trust: CapabilityTrust;
  readonly summary: string;
  readonly paramsHint: string;
  readonly parseInput: (raw: unknown) => I;
  readonly execute: (input: I, ctx: C) => Promise<O>;
}

/** Declarative capability table + typed SDK manifest generator for TurnBroker. */
export class CapabilityRegistry<C = unknown> {
  readonly #caps = new Map<string, CapabilityDef<unknown, unknown, C>>();

  register<I, O>(def: CapabilityDef<I, O, C>): void {
    if (this.#caps.has(def.name)) {
      throw new Error(`Capability already registered: ${def.name}`);
    }
    this.#caps.set(def.name, def as CapabilityDef<unknown, unknown, C>);
  }

  get(name: string): CapabilityDef<unknown, unknown, C> | undefined {
    return this.#caps.get(name);
  }

  list(): readonly CapabilityDef<unknown, unknown, C>[] {
    return [...this.#caps.values()];
  }

  generateSdkManifest(): string {
    return this.list()
      .map((cap) => `- lib.${cap.name}(${cap.paramsHint}) [${cap.trust}]: ${cap.summary}`)
      .join('\n');
  }
}

export function asRecord(raw: unknown, label = 'params'): Readonly<Record<string, unknown>> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BadCapabilityInput(`${label} must be an object`);
  }
  return raw as Readonly<Record<string, unknown>>;
}

export function reqStr(raw: unknown, name: string): string {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new BadCapabilityInput(`${name} must be a non-empty string`);
  }
  return raw;
}

export function optStr(raw: unknown, name: string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new BadCapabilityInput(`${name} must be a string`);
  return raw;
}

export function optBool(raw: unknown, name: string): boolean | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'boolean') throw new BadCapabilityInput(`${name} must be a boolean`);
  return raw;
}

export function optInt(raw: unknown, name: string, min: number, max: number): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < min || raw > max) {
    throw new BadCapabilityInput(`${name} must be an integer between ${String(min)} and ${String(max)}`);
  }
  return raw;
}

export function optStrArray(raw: unknown, name: string, maxItems = 32): readonly string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > maxItems) {
    throw new BadCapabilityInput(`${name} must be an array of at most ${String(maxItems)} strings`);
  }
  return raw.map((item, i) => reqStr(item, `${name}[${String(i)}]`));
}
