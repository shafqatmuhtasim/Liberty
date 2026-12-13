import { ARTIFACT_LIMITS, utf8Bytes } from './kinds';
import type { ArtifactKind } from './kinds';
import { parseChart } from './chart';
import { parseCsv } from './csv';
import { evaluateSheet, parseSheet, SHEET_MAX_COLS, SHEET_MAX_ROWS } from './sheet';

export type Verdict = { readonly ok: true } | { readonly ok: false; readonly error: string };
const bad = (error: string): Verdict => ({ ok: false, error });
const ok: Verdict = { ok: true };

function validateTable(body: string): Verdict {
  const rows = parseCsv(body);
  if (rows.length > SHEET_MAX_ROWS || (rows[0]?.length ?? 0) > SHEET_MAX_COLS) return bad(`A table holds at most ${String(SHEET_MAX_ROWS)} rows and ${String(SHEET_MAX_COLS)} columns.`);
  return ok;
}

const STRUCTURED: Readonly<Partial<Record<ArtifactKind, (body: string) => Verdict>>> = {
  table: validateTable,
  prototype: body => /<script\b[^>]*\bsrc\s*=|\bfetch\s*\(|\b(?:XMLHttpRequest|localStorage|sessionStorage|WebSocket|indexedDB)\b/i.test(body)
    ? bad('Prototypes must be self-contained and offline.') : ok,
  sheet: (body) => {
    const parsed = parseSheet(body);
    if ('error' in parsed) return bad(parsed.error);
    return evaluateSheet(parsed.sheet).some(row => row.some(cell => 'error' in cell && cell.error === '#CYCLE!')) ? bad('Circular sheet formula.') : ok;
  },
  chart: (body) => {
    const r = parseChart(body);
    return 'error' in r ? bad(r.error) : ok;
  },
};

/** The one gate every write passes: size, no NUL (PostgreSQL text cannot hold one), and the shape of the format. */
export function validateBody(kind: ArtifactKind, body: string): Verdict {
  if (body.includes('\u0000')) return bad('Content cannot contain NUL characters.');
  if (utf8Bytes(body) > ARTIFACT_LIMITS.bodyBytes) return bad(`Content is larger than ${String(ARTIFACT_LIMITS.bodyBytes / 1024)} KiB.`);
  return STRUCTURED[kind]?.(body) ?? ok;
}

export function validateTitle(title: string): Verdict {
  if (title.trim() === '') return bad('A title is required.');
  if (title.length > ARTIFACT_LIMITS.titleChars || title.includes('\u0000')) return bad(`A title holds at most ${String(ARTIFACT_LIMITS.titleChars)} characters.`);
  return ok;
}
