#!/usr/bin/env node
// The style budget for the surfaces: no weight overrides and no shadow classes. Usage: node scripts/check-style-budget.mjs [--root <dir>]
//
// Weight is part of a type role (text-section, text-body, text-title-sm...), so a surface never asks for a
// weight of its own: Regular is the default, Medium arrives with a title or heading role. Surfaces are flat:
// structure is a hairline border, never a shadow. Both are mechanical, so they are checked here and not by eye.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootFlag = process.argv.indexOf('--root');
const ROOT = resolve(rootFlag > -1 ? process.argv[rootFlag + 1] : join(dirname(fileURLToPath(import.meta.url)), '..'));
const SURFACES = join(ROOT, 'packages', 'surfaces', 'src');

const RULES = [
  { name: 'weight override', pattern: /\bfont-(?:medium|semibold|bold|strong)\b/g, fix: 'drop it (Regular is the default) or use a title role such as text-section or text-subhead' },
  { name: 'shadow class', pattern: /\bshadow-[a-z0-9-]+\b/g, fix: 'use a hairline: border border-line, border-t border-line or border-b border-line' },
];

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
const totals = new Map(RULES.map((rule) => [rule.name, 0]));

for (const file of files) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      for (const match of line.matchAll(rule.pattern)) {
        totals.set(rule.name, (totals.get(rule.name) ?? 0) + 1);
        found.push(`${relative(ROOT, file).split(sep).join('/')}:${index + 1}:${match.index + 1}: ${rule.name} "${match[0]}" (${rule.fix})`);
      }
    }
  });
}

if (found.length > 0) {
  console.error(found.join('\n'));
  console.error(`\ncheck-style-budget: ${found.length} problem${found.length === 1 ? '' : 's'} in ${files.length} surface files`);
  process.exit(1);
}
console.log(`check-style-budget: ok · ${files.length} surface files, 0 weight overrides, 0 shadow classes`);
