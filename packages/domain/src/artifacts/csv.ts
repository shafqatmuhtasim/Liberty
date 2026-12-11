/** RFC 4180: quoted fields, doubled quotes, newlines inside quotes. Ragged rows are padded to the widest row. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };
  const source = text.replace(/^﻿/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source.charAt(i);
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (source.charAt(i + 1) === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') endField();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source.charAt(i + 1) === '\n') i++;
      endRow();
    } else field += ch;
  }
  if (field !== '' || row.length > 0) endRow();
  return padRows(rows);
}

export function padRows(rows: readonly (readonly string[])[]): string[][] {
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  return rows.map((r) => [...r, ...Array.from({ length: width - r.length }, () => '')]);
}

/** A spreadsheet that opens a CSV runs a leading = + - @ as a formula; prefixing a quote keeps it text. */
const FORMULA_LEAD = /^[=+\-@\t\r]/;
const needsQuote = (cell: string) => /[",\n\r]/.test(cell) || cell !== cell.trim();

export function csvCell(cell: string, guardFormulas = false): string {
  const safe = guardFormulas && FORMULA_LEAD.test(cell) && !/^-?\d+(\.\d+)?$/.test(cell) ? `'${cell}` : cell;
  return needsQuote(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(rows: readonly (readonly string[])[], guardFormulas = false): string {
  return rows.map((r) => r.map((cell) => csvCell(cell, guardFormulas)).join(',')).join('\r\n') + (rows.length > 0 ? '\r\n' : '');
}
