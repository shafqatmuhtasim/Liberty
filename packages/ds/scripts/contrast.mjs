// Contrast table for the Liberty tokens (spec section 6).
// Reads the --color-* tokens from src/styles/tokens.css, prints every text token over every
// surface it can sit on with its WCAG 2 ratio, and exits non-zero on any body-text failure.
//
//   node packages/ds/scripts/contrast.mjs
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parse, wcagContrast } from "culori";

const TOKENS_URL = new URL("../src/styles/tokens.css", import.meta.url);

export const BODY_MIN = 4.5;
export const LARGE_MIN = 3;

/**
 * Text tokens and the surfaces each can sit on (`on`, gated at 4.5:1). Canvas holds chrome only (rail icons and labels).
 */
export const PAIRS = [
  { group: "Ink", text: ["ink", "ink-2", "ink-3"], on: ["surface", "raised", "sunken", "sunken-active", "canvas", "drawer"] },
  { group: "Meaning", text: ["accent", "danger", "attention-text"], on: ["surface", "raised", "sunken", "sunken-active", "canvas", "drawer"] },
  { group: "Muted ink under prefers-contrast: more", text: ["ink-3-more"], on: ["surface", "raised", "sunken", "sunken-active", "canvas", "drawer"] },
  { group: "Positive (done) is cobalt", text: ["positive"], on: ["surface", "raised", "sunken", "canvas", "drawer"] },
  { group: "Code colours", text: ["code-keyword", "code-string", "code-property", "code-value", "code-comment"], on: ["surface", "raised", "sunken"] },
  { group: "Cobalt on its pale fills (secondary button, chip, monogram)", text: ["accent"], on: ["accent-soft", "accent-soft-hover"] },
  { group: "Ink on a pale fill (selected command)", text: ["ink"], on: ["accent-soft", "accent-soft-hover"] },
  { group: "White on a solid fill (primary button, your bubble, current monogram, danger, toast)", text: ["ink-inverse"], on: ["accent", "accent-hover", "danger", "danger-hover", "toast", "ink", "ink-hover"] },
  { group: "Ink on pink (the badge): the second ink is a fill, its type is ink", text: ["ink"], on: ["attention"] },
  { group: "Tooltip shortcut keys and toast text", text: ["toast-ink-2"], on: ["toast"] },
  { group: "Light button label (Lockdown)", text: ["lock-floor"], on: ["lock-button", "lock-button-hover"] },
  { group: "Lockdown ink on its dark context", text: ["lock-ink", "lock-ink-2", "lock-ink-3"], on: ["lock-floor", "lock-chip"] },
];

/** Decorative tokens: shown for reference, never gated, never used for words. */
/** Non-text UI boundaries (WCAG 1.4.11), gated at 3:1. */
export const CONTROLS = [{ text: "control-line", on: ["surface", "raised", "sunken", "drawer"] }];

export const DECORATIVE = [{ text: "ink-4", on: ["surface", "raised", "sunken"] }];

/** Reads `--color-<name>: <value>;` lines and resolves `var(--color-other)` aliases. */
export function readColorTokens(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const raw = new Map();
  for (const match of stripped.matchAll(/--color-([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    raw.set(match[1], match[2].trim());
  }
  const resolve = (name, seen = new Set()) => {
    const value = raw.get(name);
    if (value === undefined || seen.has(name)) throw new Error(`Unknown or circular token: ${name}`);
    const alias = /^var\(--color-([a-z0-9-]+)\)$/.exec(value);
    return alias ? resolve(alias[1], new Set(seen).add(name)) : value;
  };
  const tokens = new Map();
  for (const name of raw.keys()) tokens.set(name, resolve(name));
  return tokens;
}

function ratio(tokens, text, surface) {
  const fg = tokens.get(text);
  const bg = tokens.get(surface);
  if (fg === undefined || bg === undefined) throw new Error(`Missing token in pair ${text} on ${surface}`);
  const a = parse(fg);
  const b = parse(bg);
  if (!a || !b) throw new Error(`Cannot parse ${text}=${fg} or ${surface}=${bg}`);
  if ((a.alpha ?? 1) < 1 || (b.alpha ?? 1) < 1) throw new Error(`Translucent colour in text pair: ${text} on ${surface}`);
  return wcagContrast(a, b);
}

/** One row per text token and surface: { group, text, surface, ratio, pass }. */
export function buildRows(tokens) {
  const rows = [];
  for (const { group, text, on, avoid = [] } of PAIRS) {
    for (const t of text) {
      for (const s of on) {
        const r = ratio(tokens, t, s);
        rows.push({ group, text: t, surface: s, ratio: r, pass: r >= BODY_MIN, avoid: false });
      }
      for (const s of avoid) {
        const r = ratio(tokens, t, s);
        rows.push({ group, text: t, surface: s, ratio: r, pass: true, avoid: true });
      }
    }
  }
  return rows;
}

const pad = (value, width) => String(value).padEnd(width);

function printGroup(group, rows) {
  const surfaces = [...new Set(rows.map((r) => r.surface))];
  const texts = [...new Set(rows.map((r) => r.text))];
  const first = Math.max(...texts.map((t) => t.length), "text on".length) + 2;
  const col = Math.max(...surfaces.map((s) => s.length), 12) + 2;
  console.log(`\n${group}`);
  console.log(pad("text on", first) + surfaces.map((s) => pad(s, col)).join(""));
  for (const t of texts) {
    const cells = surfaces.map((s) => {
      const row = rows.find((r) => r.text === t && r.surface === s);
      return pad(`${row.ratio.toFixed(2)} ${row.avoid ? "AVOID" : row.pass ? "pass" : "FAIL"}`, col);
    });
    console.log(pad(t, first) + cells.join(""));
  }
}

/**
 * Text over the scenery pictures is measured on real rendered pixels, in the browser, by
 * apps/playground/tests/scenery-contrast.spec.ts: every glyph pixel of the banner title and subline,
 * over each of the 10 pictures, at desktop and phone widths. The pictures belong to the app, so the
 * design system only points at that test here.
 */
export async function checkSceneryPixels() {
  return { status: "measured in the browser", reason: "pnpm --filter @liberty/playground exec playwright test scenery-contrast", failures: [] };
}

export async function main() {
  const tokens = readColorTokens(readFileSync(TOKENS_URL, "utf8"));
  const rows = buildRows(tokens);
  const gated = rows.filter((r) => !r.avoid);

  console.log(`Contrast, WCAG 2 (body text must reach ${BODY_MIN}:1; text of 24px and up ${LARGE_MIN}:1)`);
  for (const { group } of PAIRS) {
    printGroup(group, rows.filter((r) => r.group === group));
  }

  const controls = CONTROLS.flatMap(({ text, on }) => on.map((surface) => ({ text, surface, ratio: ratio(tokens, text, surface) })));
  console.log("\nControl outlines (WCAG 1.4.11, must reach 3:1)");
  for (const c of controls) console.log(`${c.text} on ${c.surface}: ${c.ratio.toFixed(2)} ${c.ratio >= 3 ? "pass" : "FAIL"}`);

  console.log("\nDecorative only (never text), for reference");
  for (const { text, on } of DECORATIVE) {
    console.log(`${text}: ${on.map((s) => `${s} ${ratio(tokens, text, s).toFixed(2)}`).join(", ")}`);
  }

  const scenery = await checkSceneryPixels();
  console.log(`\nScenery pixels: ${scenery.status}${scenery.reason ? ` (${scenery.reason})` : ""}`);

  const failures = gated.filter((r) => !r.pass).concat(controls.filter((c) => c.ratio < 3), scenery.failures);
  if (failures.length > 0) {
    console.error(`\n${failures.length} body-text pair(s) below ${BODY_MIN}:1:`);
    for (const f of failures) console.error(`  ${f.text} on ${f.surface}: ${f.ratio.toFixed(2)}`);
    process.exitCode = 1;
  } else {
    console.log(`\nAll ${gated.length} gated text pairs pass.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
