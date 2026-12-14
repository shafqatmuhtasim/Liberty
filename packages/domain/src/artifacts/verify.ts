import { parseChart } from './chart';
import { parseCsv } from './csv';
import { ARTIFACT_LIMITS, utf8Bytes } from './kinds';
import type { ArtifactKind, ProvenanceSource } from './kinds';
import { cellName, evaluateSheet, parseSheet, SHEET_MAX_COLS, SHEET_MAX_ROWS } from './sheet';

export type VerifyIssueCode =
  | 'sheet_formula_error'
  | 'sheet_cycle'
  | 'chart_schema'
  | 'table_schema'
  | 'html_structure'
  | 'html_script_syntax'
  | 'html_external_network'
  | 'ungrounded_citation'
  | 'size_or_format';

export interface VerifyIssue {
  readonly code: VerifyIssueCode;
  readonly location?: string;
  readonly message: string;
}

export type VerifyOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly issues: readonly VerifyIssue[] };

export interface VerifyArtifactInput {
  readonly kind: ArtifactKind;
  readonly body: string;
  readonly sources?: readonly ProvenanceSource[];
}

const MAX_SHEET_ISSUES = 25;
const EXTERNAL_NET_CHECKS: readonly { readonly re: RegExp; readonly message: string }[] = [
  { re: /<script\b[^>]*\bsrc\s*=/i, message: 'External <script src=...> is forbidden; prototypes must be self-contained and offline.' },
  { re: /\bfetch\s*\(/i, message: 'Network fetch APIs are forbidden in offline prototypes.' },
  { re: /\b(?:XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\b/i, message: 'Network and persistent browser storage APIs are forbidden in offline prototypes.' },
];

function verifySheet(body: string): VerifyIssue[] {
  const parsed = parseSheet(body);
  if ('error' in parsed) return [{ code: 'size_or_format', message: parsed.error }];
  const evaluated = evaluateSheet(parsed.sheet);
  const issues: VerifyIssue[] = [];
  for (let r = 0; r < evaluated.length; r++) {
    const row = evaluated[r];
    if (!row) continue;
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (!cell || !('error' in cell)) continue;
      if (issues.length >= MAX_SHEET_ISSUES) return issues;
      const loc = cellName(r, c);
      issues.push({
        code: cell.error === '#CYCLE!' ? 'sheet_cycle' : 'sheet_formula_error',
        location: loc,
        message: `Cell ${loc} evaluated to ${cell.error}`,
      });
    }
  }
  return issues;
}

function verifyChart(body: string): VerifyIssue[] {
  const parsed = parseChart(body);
  if ('error' in parsed) return [{ code: 'chart_schema', message: parsed.error }];
  if (parsed.chart.categories.length === 0 || parsed.chart.series.length === 0) {
    return [{ code: 'chart_schema', message: 'A chart needs at least one category and one series.' }];
  }
  return [];
}

function verifyTable(body: string): VerifyIssue[] {
  if (body.trim() === '') return [{ code: 'table_schema', message: 'Table body cannot be empty.' }];
  const rows = parseCsv(body);
  if (rows.length === 0 || (rows[0]?.length ?? 0) === 0) {
    return [{ code: 'table_schema', message: 'Table must contain at least one row and column.' }];
  }
  if (rows.length > SHEET_MAX_ROWS || (rows[0]?.length ?? 0) > SHEET_MAX_COLS) {
    return [{ code: 'table_schema', message: `A table holds at most ${String(SHEET_MAX_ROWS)} rows and ${String(SHEET_MAX_COLS)} columns.` }];
  }
  return [];
}

function verifyPrototype(body: string): VerifyIssue[] {
  if (body.trim() === '') return [{ code: 'html_structure', message: 'Prototype HTML body cannot be empty.' }];
  const issues: VerifyIssue[] = [];
  for (const rule of EXTERNAL_NET_CHECKS) {
    if (rule.re.test(body)) issues.push({ code: 'html_external_network', message: rule.message });
  }
  if (/<script\b[^>]*$/i.test(body)) {
    issues.push({ code: 'html_structure', message: 'Malformed opening <script> tag without closing ">".' });
    return issues;
  }
  let depth = 0;
  for (const m of body.matchAll(/<\/?script\b[^>]*>/gi)) {
    const tag = m[0];
    if (tag.startsWith('</')) {
      depth -= 1;
      if (depth < 0) {
        issues.push({ code: 'html_structure', message: 'Unmatched </script> closing tag.' });
        depth = 0;
      }
    } else if (!tag.endsWith('/>')) {
      depth += 1;
      if (depth > 1) issues.push({ code: 'html_structure', message: 'Nested <script> tag before previous </script> closed.' });
    }
  }
  if (depth > 0) issues.push({ code: 'html_structure', message: 'Unclosed <script> tag missing </script>.' });
  return issues;
}

function verifyCitations(body: string, sources: readonly ProvenanceSource[] | undefined): VerifyIssue[] {
  if (!sources || sources.length === 0) return [];
  const stripped = body.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const issues: VerifyIssue[] = [];
  const seen = new Set<string>();
  for (const m of stripped.matchAll(/\[(\d+)\](?!\()/g)) {
    const raw = m[1] ?? '';
    const idx = Number(raw);
    const loc = `[${raw}]`;
    if (seen.has(loc)) continue;
    if (!Number.isSafeInteger(idx) || idx < 1 || idx > sources.length) {
      seen.add(loc);
      issues.push({
        code: 'ungrounded_citation',
        location: loc,
        message: `Citation ${loc} does not match any attached source (valid range 1..${String(sources.length)}).`,
      });
    }
  }
  return issues;
}

/**
 * Pure Verify-Before-Surface checks for all 6 artifact kinds. Server layers add JS inline `<script>` syntax
 * parsing via `node:vm` on top of this pure contract.
 */
export function verifyPureArtifact(input: VerifyArtifactInput): VerifyOutcome {
  if (input.body.includes('\u0000')) {
    return { ok: false, issues: [{ code: 'size_or_format', message: 'Content cannot contain NUL characters.' }] };
  }
  if (utf8Bytes(input.body) > ARTIFACT_LIMITS.bodyBytes) {
    return { ok: false, issues: [{ code: 'size_or_format', message: `Content is larger than ${String(ARTIFACT_LIMITS.bodyBytes / 1024)} KiB.` }] };
  }
  let issues: VerifyIssue[] = [];
  switch (input.kind) {
    case 'sheet':
      issues = verifySheet(input.body);
      break;
    case 'chart':
      issues = verifyChart(input.body);
      break;
    case 'table':
      issues = verifyTable(input.body);
      break;
    case 'prototype':
      issues = verifyPrototype(input.body);
      break;
    case 'document':
    case 'slides':
      issues = verifyCitations(input.body, input.sources);
      break;
  }
  return issues.length === 0 ? { ok: true } : { ok: false, issues };
}
