#!/usr/bin/env node
// The style budget for the surfaces: no weight overrides, no ad-hoc shadow classes (shadows live inside @liberty/ds
// elevation primitives), and a decreasing ceiling on raw `border border-line` box outlines so surfaces use DS cards
// and soft tonal grouping instead of wireframe borders. Usage: node scripts/check-style-budget.mjs [--root <dir>]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootFlag = process.argv.indexOf('--root');
const ROOT = resolve(rootFlag > -1 ? process.argv[rootFlag + 1] : join(dirname(fileURLToPath(import.meta.url)), '..'));
const SURFACES = join(ROOT, 'packages', 'surfaces', 'src');

/** Ceiling on raw `border border-line` wireframe boxes in surfaces; burns down toward 0 as rooms move to DS Card / wells. */
const BORDER_BOX_CEILING = 54;

const RULES = [
  { name: 'weight override', pattern: /\bfont-(?:medium|semibold|bold|strong)\b/g, fix: 'drop it (Regular is the default) or use a title role such as text-section or text-subhead' },
  { name: 'shadow class', pattern: /\bshadow-[a-z0-9-]+\b/g, fix: 'elevation shadows belong inside @liberty/ds primitives (Card, Popover, RailItem, Composer), never ad-hoc in surfaces' },
];

const BORDER_BOX_PATTERN = /\bborder border-line\b/g;

function surfaceFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== '__tests__') files.push(...surfaceFiles(path));
    } else if (name.endsWith('.tsx')) files.push(path);
  }
  return files;
}

const files = surfaceFiles(SURFACES);
const found = [];
let borderBoxes = 0;

for (const file of files) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      for (const match of line.matchAll(rule.pattern)) {
        found.push(`${relative(ROOT, file).split(sep).join('/')}:${index + 1}:${match.index + 1}: ${rule.name} "${match[0]}" (${rule.fix})`);
      }
    }
    for (const _ of line.matchAll(BORDER_BOX_PATTERN)) {
      borderBoxes += 1;
    }
  });
}

if (borderBoxes > BORDER_BOX_CEILING) {
  found.push(`packages/surfaces/src: ${borderBoxes} raw "border border-line" boxes exceed ceiling ${BORDER_BOX_CEILING} (use @liberty/ds Card, inset wells, or hairline dividers)`);
}

if (found.length > 0) {
  console.error(found.join('\n'));
  console.error(`\ncheck-style-budget: ${found.length} problem${found.length === 1 ? '' : 's'} in ${files.length} surface files`);
  process.exit(1);
}
console.log(`check-style-budget: ok · ${files.length} surface files, 0 weight overrides, 0 shadow classes, ${borderBoxes}/${BORDER_BOX_CEILING} border boxes`);
