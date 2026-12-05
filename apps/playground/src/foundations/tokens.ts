import tokensCss from "@liberty/ds/tokens.css?raw";

/** The foundations page reads packages/ds/src/styles/tokens.css itself, so it cannot drift. */

export interface Token {
  name: string;
  value: string;
}

const source = tokensCss.replace(/\/\*[\s\S]*?\*\//g, "");

const declarations = [...source.matchAll(/--([a-z0-9-]+?):\s*([^;]+);/g)].map(
  (match): Token => ({ name: match[1] ?? "", value: (match[2] ?? "").trim().replace(/\s+/g, " ") }),
);

function withPrefix(prefix: string): Token[] {
  const lead = `${prefix}-`;
  return declarations
    .filter((token) => token.name.startsWith(lead) && !token.name.includes("--"))
    .map((token) => ({ name: token.name.slice(lead.length), value: token.value }));
}

function lookup(fullName: string): string | undefined {
  return declarations.find((token) => token.name === fullName)?.value;
}

export const colorTokens = withPrefix("color");
export const shadowTokens = withPrefix("shadow");
export const radiusTokens = withPrefix("radius");
export const easeTokens = withPrefix("ease");
export const durationTokens = withPrefix("transition-duration");

/** A colour token's value with `var(--color-x)` aliases followed to the end. */
export function colorValue(name: string): string | undefined {
  const value = colorTokens.find((token) => token.name === name)?.value;
  const alias = value ? /^var\(--color-([a-z0-9-]+)\)$/.exec(value)?.[1] : undefined;
  return alias ? colorValue(alias) : value;
}

/** The name an alias token points at, if it is one. */
export function aliasOf(name: string): string | undefined {
  const value = colorTokens.find((token) => token.name === name)?.value;
  return value ? /^var\(--color-([a-z0-9-]+)\)$/.exec(value)?.[1] : undefined;
}

export interface TextToken {
  name: string;
  px: number;
  lineHeight: string;
  letterSpacing: string;
}

const REM = 16;

export function textToken(name: string): TextToken | undefined {
  const size = lookup(`text-${name}`);
  if (!size) return undefined;
  return {
    name,
    px: Number.parseFloat(size) * REM,
    lineHeight: lookup(`text-${name}--line-height`) ?? "normal",
    letterSpacing: lookup(`text-${name}--letter-spacing`) ?? "0em",
  };
}

/** A radius token in pixels. */
export function radiusPx(value: string): string {
  return value.endsWith("rem") ? `${Number.parseFloat(value) * REM}px` : value;
}

/** Control points of a `cubic-bezier(a, b, c, d)` token. */
export function bezier(value: string): [number, number, number, number] | undefined {
  const parts = /^cubic-bezier\(([^)]+)\)$/.exec(value)?.[1]?.split(",").map(Number.parseFloat);
  if (parts?.length !== 4 || parts.some(Number.isNaN)) return undefined;
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 0];
}

/** Every type token, by name, in the order the stylesheet declares them. */
export const textTokenNames: readonly string[] = declarations
  .filter((token) => token.name.startsWith("text-") && !token.name.includes("--"))
  .map((token) => token.name.slice("text-".length));

/** A duration token in milliseconds. */
export function durationMs(value: string): number {
  return Number.parseFloat(value);
}
