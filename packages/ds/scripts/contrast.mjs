// Contrast table for the Liberty tokens: daylight, every Space hue, and Lockdown.
// Reads the --color-* tokens from src/styles/tokens.css (the root scope, and the [data-mode="lockdown"] scope that
// re-binds some of them), prints every text token over every surface it can sit on, and exits non-zero on a failure.
// Every text pair is held to two measures at once:
//   WCAG 2.1 AA   4.5:1 for body text (3:1 for control outlines and graphics, WCAG 1.4.11)
//   APCA (W3 0.98G-4g)   |Lc| 75 for primary text, 60 for secondary and muted text
//
//   node packages/ds/scripts/contrast.mjs
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parse, rgb, wcagContrast } from "culori";

const TOKENS_URL = new URL("../src/styles/tokens.css", import.meta.url);

export const BODY_MIN = 4.5;
export const GRAPHIC_MIN = 3;
export const LC_PRIMARY = 75;
export const LC_SECONDARY = 60;

const SURFACES = ["rail", "canvas", "raised", "sunken", "sunken-active", "drawer"];

/**
 * Daylight text tokens and the surfaces each can sit on (`on`). `lc` is the APCA floor for the group.
 * The rail and the canvas hold chrome and reading; sunken-active is a pressed or selected well.
 */
export const PAIRS = [
  { scope: "day", group: "Primary ink", lc: LC_PRIMARY, text: ["ink"], on: SURFACES },
  { scope: "day", group: "Secondary ink", lc: LC_SECONDARY, text: ["ink-2"], on: SURFACES },
  { scope: "day", group: "Ink over a painted scene (measured on pixels in the browser as well)", lc: LC_SECONDARY, text: ["ink-art"], on: ["canvas", "rail"] },
  { scope: "day", group: "Muted ink under prefers-contrast: more", lc: LC_PRIMARY, text: ["ink-3-more"], on: SURFACES },
  { scope: "day", group: "Meaning: blue accent words, orange attention words, emerald words, danger", lc: LC_SECONDARY, text: ["accent-text", "attention-text", "positive-text", "danger", "danger-text"], on: ["canvas", "raised", "sunken", "rail"] },
  { scope: "day", group: "Citation pill", lc: LC_SECONDARY, text: ["cite-fg"], on: ["cite-bg"] },
  { scope: "day", group: "Accent words on their pale fills (a tag, a proposal's plus)", lc: LC_SECONDARY, text: ["accent-text"], on: ["accent-soft", "accent-soft-hover"] },
  { scope: "day", group: "Ink in your own bubble", lc: LC_PRIMARY, text: ["ink"], on: ["bubble"] },
  { scope: "day", group: "White type on the blue pill (primary button, send)", lc: LC_PRIMARY, text: ["primary-fg"], on: ["primary-top", "primary-mid", "primary-bot"] },
  { scope: "day", group: "Pale type on a done check", lc: LC_PRIMARY, text: ["primary-fg"], on: ["check-done-top", "check-done-bot"] },
  { scope: "day", group: "White on a solid fill (danger confirm, the receipt's tick)", lc: LC_PRIMARY, text: ["white"], on: ["danger", "danger-hover"] },
  { scope: "day", group: "White on the alert count badge (12px Medium)", lc: LC_SECONDARY, text: ["white"], on: ["alert"] },
  { scope: "day", group: "Toast and tooltip", lc: LC_SECONDARY, text: ["toast-ink", "toast-ink-2"], on: ["toast"] },
  { scope: "day", group: "Code colours", lc: LC_SECONDARY, text: ["code-keyword", "code-string", "code-property", "code-value", "code-comment"], on: ["canvas", "raised", "sunken"] },
  { scope: "day", group: "Light button label (Lockdown's pale pill used in daylight)", lc: LC_PRIMARY, text: ["lock-floor"], on: ["lock-button", "lock-button-hover"] },
  { scope: "day", group: "Lockdown's own ink on its dark parts", lc: LC_SECONDARY, text: ["lock-ink", "lock-ink-2", "lock-ink-3"], on: ["lock-floor", "lock-chip"] },
  // Lockdown: the same names, re-bound.
  { scope: "lock", group: "Lockdown · primary ink", lc: LC_PRIMARY, text: ["ink"], on: SURFACES },
  { scope: "lock", group: "Lockdown · secondary and muted ink", lc: LC_SECONDARY, text: ["ink-2", "ink-3"], on: SURFACES },
  { scope: "lock", group: "Lockdown · ink over the night scene", lc: LC_SECONDARY, text: ["ink-art"], on: ["canvas", "rail"] },
  { scope: "lock", group: "Lockdown · ember words, emerald words", lc: LC_SECONDARY, text: ["accent-text", "attention-text", "positive-text", "danger-text"], on: ["canvas", "raised", "sunken", "rail"] },
  { scope: "lock", group: "Lockdown · citation pill", lc: LC_SECONDARY, text: ["cite-fg"], on: ["cite-bg"] },
  { scope: "lock", group: "Lockdown · ember words on their tinted fills", lc: LC_SECONDARY, text: ["accent-text"], on: ["accent-soft", "accent-soft-hover"] },
  { scope: "lock", group: "Lockdown · dark type on the pale pill", lc: LC_PRIMARY, text: ["primary-fg"], on: ["primary-top", "primary-mid", "primary-bot"] },
  { scope: "lock", group: "Lockdown · dark type on a done check", lc: LC_PRIMARY, text: ["primary-fg"], on: ["check-done-top", "check-done-bot"] },
  { scope: "lock", group: "Lockdown · white on the danger confirm", lc: LC_PRIMARY, text: ["white"], on: ["danger", "danger-hover"] },
  { scope: "lock", group: "Lockdown · toast", lc: LC_SECONDARY, text: ["toast-ink", "toast-ink-2"], on: ["toast"] },
  // Eight semantic pastel tone pairs (daylight + Lockdown).
  ...["blue", "violet", "pink", "teal", "amber", "terra", "emerald", "red"].flatMap((tone) => [
    { scope: "day", group: "Semantic pastel tones", lc: LC_SECONDARY, text: [`tone-${tone}-fg`], on: [`tone-${tone}-bg`, "canvas", "raised"] },
    { scope: "lock", group: "Lockdown · semantic pastel tones", lc: LC_SECONDARY, text: [`tone-${tone}-fg`], on: [`tone-${tone}-bg`, "canvas", "raised"] },
  ]),
];

/** Non-text boundaries and marks (WCAG 1.4.11), gated at 3:1. */
export const GRAPHICS = [
  { scope: "day", text: "check-line", on: ["raised", "canvas"] },
  { scope: "day", text: "control-line", on: ["rail", "canvas", "raised", "sunken", "drawer"] },
  { scope: "day", text: "focus", on: ["rail", "canvas", "raised", "sunken", "sunken-active", "drawer"] },
  { scope: "day", text: "accent", on: ["canvas", "raised", "sunken"] },
  { scope: "day", text: "meter-mid", on: ["raised", "sunken"] },
  { scope: "day", text: "positive", on: ["canvas", "raised"] },
  { scope: "day", text: "score-high", on: ["raised", "canvas", "sunken"] },
  { scope: "day", text: "score-mid", on: ["raised", "canvas", "sunken"] },
  { scope: "day", text: "score-low", on: ["raised", "canvas", "sunken"] },
  { scope: "day", text: "white", on: ["file-doc", "file-sheet", "file-violet"] },
  { scope: "day", text: "file-doc", on: ["raised"] },
  { scope: "day", text: "file-sheet", on: ["raised"] },
  { scope: "day", text: "file-violet", on: ["raised"] },
  { scope: "lock", text: "control-line", on: ["rail", "canvas", "raised", "sunken", "drawer"] },
  { scope: "lock", text: "focus", on: ["rail", "canvas", "raised", "sunken", "sunken-active", "drawer"] },
  { scope: "lock", text: "accent", on: ["canvas", "raised", "sunken"] },
  { scope: "lock", text: "meter-mid", on: ["raised", "sunken"] },
  { scope: "lock", text: "score-high", on: ["raised", "canvas", "sunken"] },
  { scope: "lock", text: "score-mid", on: ["raised", "canvas", "sunken"] },
  { scope: "lock", text: "score-low", on: ["raised", "canvas", "sunken"] },
  { scope: "lock", text: "white", on: ["file-doc", "file-sheet", "file-violet"] },
  { scope: "lock", text: "file-doc", on: ["raised"] },
  { scope: "lock", text: "file-sheet", on: ["raised"] },
  { scope: "lock", text: "file-violet", on: ["raised"] },
];

/** Subtle cool-slate muted ink (#838693): info-only with a 3.0:1 floor (explicit user palette override). */
export const SUBTLE = [{ scope: "day", text: "ink-3", on: SURFACES }];

/** Decorative tokens: shown for reference, never gated, never used for words. */
export const DECORATIVE = [
  { scope: "day", text: "ink-4", on: ["canvas", "raised", "sunken"] },
  { scope: "day", text: "accent-bright", on: ["canvas", "raised"] },
];

/** The hues the Space tint and ink are checked at: the four built-in spaces and a walk round the wheel. */
export const SPACE_HUES = [20, 45, 70, 100, 135, 165, 200, 230, 251, 280, 320, 350];

/** Reads `--color-<name>: <value>;` lines from one block of CSS. */
function readBlock(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const raw = new Map();
  for (const match of stripped.matchAll(/--color-([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    raw.set(match[1], match[2].trim());
  }
  return raw;
}

/** The text of the `[data-mode="lockdown"] { ... }` block, without its braces. */
function lockdownBlock(css) {
  const match = /^\[data-mode="lockdown"\]\s*\{/m.exec(css);
  if (!match) throw new Error('tokens.css has no [data-mode="lockdown"] block');
  const open = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  return "";
}

/** The `@theme` block, where the root tokens are declared. */
function themeBlock(css) {
  const match = /^@theme static\s*\{/m.exec(css);
  if (!match) throw new Error("tokens.css has no @theme static block");
  const open = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  return "";
}

/**
 * Resolves every token to a literal colour. `scope` is the root, or Lockdown: a token Lockdown declares again is
 * resolved against Lockdown first; every other token keeps its root value, exactly as the cascade does it.
 */
export function readColorTokens(css, scope = "day") {
  const root = readBlock(themeBlock(css));
  const lock = readBlock(lockdownBlock(css));
  const rootResolved = new Map();
  const lookup = (name, table, seen) => {
    const value = table.get(name);
    if (value === undefined) throw new Error(`Unknown token: ${name}`);
    if (seen.has(name)) throw new Error(`Circular token: ${name}`);
    const alias = /^var\(--color-([a-z0-9-]+)\)$/.exec(value);
    return alias ? lookup(alias[1], table, new Set(seen).add(name)) : value;
  };
  for (const name of root.keys()) rootResolved.set(name, lookup(name, root, new Set()));
  if (scope === "day") return rootResolved;
  const tokens = new Map(rootResolved);
  const merged = new Map([...root, ...lock]);
  for (const name of lock.keys()) tokens.set(name, lookup(name, merged, new Set()));
  return tokens;
}

function parsed(tokens, name) {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`Missing token: ${name}`);
  const colour = parse(value);
  if (!colour) throw new Error(`Cannot parse ${name}=${value}`);
  if ((colour.alpha ?? 1) < 1) throw new Error(`Translucent colour in a contrast pair: ${name}`);
  return colour;
}

/** WCAG 2.1 contrast ratio. */
export function wcag(fg, bg) {
  return wcagContrast(fg, bg);
}

const SRGB = { r: 0.2126729, g: 0.7151522, b: 0.072175 };
const clamp01 = (x) => Math.min(1, Math.max(0, x));

function luminance(colour) {
  const c = rgb(colour);
  return SRGB.r * clamp01(c.r) ** 2.4 + SRGB.g * clamp01(c.g) ** 2.4 + SRGB.b * clamp01(c.b) ** 2.4;
}

/** APCA lightness contrast Lc (W3 0.98G-4g), positive for dark text on light and negative for light on dark. */
export function apca(fg, bg) {
  const soft = (y) => (y < 0.022 ? y + (0.022 - y) ** 1.414 : y);
  const txt = soft(luminance(fg));
  const back = soft(luminance(bg));
  if (Math.abs(back - txt) < 0.0005) return 0;
  if (back > txt) {
    const sapc = (back ** 0.56 - txt ** 0.57) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (back ** 0.65 - txt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

const SCOPE_LABEL = { day: "daylight", lock: "Lockdown" };

/** One row per text token and surface: { scope, group, text, surface, ratio, lc, lcMin, pass }. */
export function buildRows(tokensByScope) {
  const rows = [];
  for (const { scope, group, lc, text, on } of PAIRS) {
    const tokens = tokensByScope[scope];
    for (const t of text) {
      for (const s of on) {
        const fg = parsed(tokens, t);
        const bg = parsed(tokens, s);
        const ratio = wcag(fg, bg);
        const measured = Math.abs(apca(fg, bg));
        rows.push({ scope, group, text: t, surface: s, ratio, lc: measured, lcMin: lc, pass: ratio >= BODY_MIN && measured >= lc });
      }
    }
  }
  return rows;
}

/** Space tints: ink on tint and on its hover tint, at each hue, daylight and Lockdown. Built from the lightness and chroma tokens. */
export function buildSpaceRows(css) {
  const rows = [];
  for (const scope of ["day", "lock"]) {
    const root = readNumbers(themeBlock(css));
    const lock = scope === "lock" ? readNumbers(lockdownBlock(css)) : new Map();
    const n = (name) => lock.get(name) ?? root.get(name);
    for (const hue of SPACE_HUES) {
      const ink = parse(`oklch(${n("space-ink-l")} ${n("space-ink-c")} ${hue})`);
      for (const [name, l, c] of [
        ["tint", n("space-tint-l"), n("space-tint-c")],
        ["tint-hover", n("space-tint-hover-l"), n("space-tint-hover-c")],
      ]) {
        const tint = parse(`oklch(${l} ${c} ${hue})`);
        const ratio = wcag(ink, tint);
        const measured = Math.abs(apca(ink, tint));
        rows.push({ scope, group: "Space ink on its tint", text: `ink @${hue}°`, surface: name, ratio, lc: measured, lcMin: LC_SECONDARY, pass: ratio >= BODY_MIN && measured >= LC_SECONDARY });
      }
    }
  }
  return rows;
}

function readNumbers(block) {
  const out = new Map();
  for (const match of block.matchAll(/--(space-[a-z-]+-[lc])\s*:\s*([0-9.]+)\s*;/g)) out.set(match[1], match[2]);
  return out;
}

const pad = (value, width) => String(value).padEnd(width);

function printGroup(group, rows) {
  const surfaces = [...new Set(rows.map((r) => r.surface))];
  const texts = [...new Set(rows.map((r) => r.text))];
  const first = Math.max(...texts.map((t) => t.length), "text on".length) + 2;
  const col = Math.max(...surfaces.map((s) => s.length), 16) + 2;
  console.log(`\n${group}  (WCAG >= ${BODY_MIN}, APCA |Lc| >= ${rows[0].lcMin})`);
  console.log(pad("text on", first) + surfaces.map((s) => pad(s, col)).join(""));
  for (const t of texts) {
    const cells = surfaces.map((s) => {
      const row = rows.find((r) => r.text === t && r.surface === s);
      return pad(row ? `${row.ratio.toFixed(2)} Lc${row.lc.toFixed(0)} ${row.pass ? "pass" : "FAIL"}` : "-", col);
    });
    console.log(pad(t, first) + cells.join(""));
  }
}

/**
 * Text over the scenery pictures is measured on real rendered pixels, in the browser, by
 * apps/playground/tests/scenery-contrast.spec.ts: every glyph pixel of the banner title and subline,
 * over each picture, at desktop and phone widths. The pictures belong to the app, so the
 * design system only points at that test here.
 */
export async function checkSceneryPixels() {
  return { status: "measured in the browser", reason: "pnpm --filter @liberty/playground exec playwright test scenery-contrast", failures: [] };
}

export async function main() {
  const css = readFileSync(TOKENS_URL, "utf8");
  const tokensByScope = { day: readColorTokens(css, "day"), lock: readColorTokens(css, "lock") };
  const rows = [...buildRows(tokensByScope), ...buildSpaceRows(css)];

  console.log("Contrast: WCAG 2.1 AA and APCA Lc, daylight, Lockdown and every Space hue");
  const groups = [...new Set(rows.map((r) => r.group))];
  for (const group of groups) printGroup(group, rows.filter((r) => r.group === group));

  const graphics = GRAPHICS.flatMap(({ scope, text, on }) =>
    on.map((surface) => ({ scope, text, surface, ratio: wcag(parsed(tokensByScope[scope], text), parsed(tokensByScope[scope], surface)) })),
  );
  console.log(`\nControl outlines, focus ring and graphics (WCAG 1.4.11, must reach ${GRAPHIC_MIN}:1)`);
  for (const g of graphics) console.log(`${SCOPE_LABEL[g.scope]}: ${g.text} on ${g.surface}: ${g.ratio.toFixed(2)} ${g.ratio >= GRAPHIC_MIN ? "pass" : "FAIL"}`);

  console.log("\nSubtle / muted ink (cool slate #838693, info-only, 3.0:1 subtle floor)");
  for (const { scope, text, on } of SUBTLE) {
    console.log(
      `${SCOPE_LABEL[scope]}: ${text}: ${on
        .map((s) => {
          const fg = parsed(tokensByScope[scope], text);
          const bg = parsed(tokensByScope[scope], s);
          return `${s} ${wcag(fg, bg).toFixed(2)} (Lc${Math.abs(apca(fg, bg)).toFixed(0)})`;
        })
        .join(", ")}`,
    );
  }

  console.log("\nDecorative only (never text), for reference");
  for (const { scope, text, on } of DECORATIVE) {
    console.log(`${SCOPE_LABEL[scope]}: ${text}: ${on.map((s) => `${s} ${wcag(parsed(tokensByScope[scope], text), parsed(tokensByScope[scope], s)).toFixed(2)}`).join(", ")}`);
  }

  const scenery = await checkSceneryPixels();
  console.log(`\nScenery pixels: ${scenery.status}${scenery.reason ? ` (${scenery.reason})` : ""}`);

  const failures = rows.filter((r) => !r.pass);
  const graphicFailures = graphics.filter((g) => g.ratio < GRAPHIC_MIN);
  if (failures.length > 0 || graphicFailures.length > 0 || scenery.failures.length > 0) {
    console.error(`\n${failures.length + graphicFailures.length} pair(s) below the floor:`);
    for (const f of failures) console.error(`  ${SCOPE_LABEL[f.scope]}: ${f.text} on ${f.surface}: ${f.ratio.toFixed(2)}:1, Lc ${f.lc.toFixed(1)} (needs ${BODY_MIN}:1 and Lc ${f.lcMin})`);
    for (const g of graphicFailures) console.error(`  ${SCOPE_LABEL[g.scope]}: ${g.text} on ${g.surface}: ${g.ratio.toFixed(2)}:1 (needs ${GRAPHIC_MIN}:1)`);
    process.exitCode = 1;
  } else {
    console.log(`\nAll ${rows.length} text pairs pass WCAG 2.1 AA and APCA; all ${graphics.length} graphic pairs pass 3:1.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
