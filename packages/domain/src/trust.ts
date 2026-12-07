export type Principal = 'user' | 'assistant' | 'external' | 'os';
/** Provenance of a piece of text. `external` is absorbing under every join. */
export type Label = Principal;
export type Taint = 'clean' | 'tainted';

export const joinTaint = (a: Taint, b: Taint): Taint => (a === 'tainted' || b === 'tainted' ? 'tainted' : 'clean');

const WITHHELD = '[external text]';

class Sealed {
  readonly #raw: string;
  constructor(raw: string) {
    this.#raw = raw;
    Object.freeze(this);
  }
  static open(t: Sealed): string {
    return t.#raw;
  }
  toString(): string {
    return WITHHELD;
  }
  toJSON(): string {
    return WITHHELD;
  }
}

/**
 * Attacker-authored text. Deliberately NOT a string subtype: it cannot be
 * concatenated into a prompt, used as an href, or parsed as a block. Coercing
 * it to a string or JSON yields a placeholder, never the content.
 */
export type ExternalText = Sealed;

/** Sealing is always safe: it only makes text less usable. */
export const sealExternalText = (raw: string): ExternalText => new Sealed(raw);

/**
 * The one way back to a string. `scripts/check-dag.mjs` fails the build if any
 * package outside dag.json's `sealed.unsealExternalText` allowlist names it.
 */
export const unsealExternalText = (t: ExternalText): string => Sealed.open(t);
