import { parseChart, chartRows, renderChartSvg } from './chart';
import { parseCsv, toCsv } from './csv';
import { renderDocument } from './html';
import type { ArtifactKind } from './kinds';
import { displayGrid, parseSheet } from './sheet';
import type { SheetModel } from './sheet';
import { markdownToHtml } from './markdown';
import { buildXlsx } from './xlsx';

export interface ExportFormat {
  readonly id: string;
  readonly label: string;
}
export interface ExportFile {
  readonly filename: string;
  readonly mime: string;
  readonly data: string | Uint8Array;
}

/** What each format can hand over without a browser. PDF and PNG are made in the browser from these (see print and raster). */
export const EXPORT_FORMATS: Readonly<Record<ArtifactKind, readonly ExportFormat[]>> = {
  document: [
    { id: 'md', label: 'Markdown' },
    { id: 'html', label: 'Web page' },
    { id: 'txt', label: 'Plain text' },
  ],
  table: [
    { id: 'csv', label: 'CSV' },
    { id: 'xlsx', label: 'Excel workbook' },
    { id: 'html', label: 'Web page' },
  ],
  sheet: [
    { id: 'xlsx', label: 'Excel workbook' },
    { id: 'csv', label: 'CSV (values)' },
    { id: 'json', label: 'JSON (formulas)' },
  ],
  slides: [
    { id: 'html', label: 'Web page' },
    { id: 'md', label: 'Markdown' },
  ],
  chart: [
    { id: 'svg', label: 'SVG image' },
    { id: 'csv', label: 'CSV (data)' },
    { id: 'json', label: 'JSON' },
  ],
  prototype: [{ id: 'html', label: 'Web page' }],
};

export const slugify = (title: string): string =>
  title
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60) || 'untitled';

type Maker = (title: string, body: string) => { ext: string; mime: string; data: string | Uint8Array } | null;

const TEXT = (ext: string, mime: string, data: string) => ({ ext, mime: `${mime}; charset=utf-8`, data });
const tableSheet = (body: string): SheetModel => ({ v: 1, rows: parseCsv(body) });
const withSheet = (body: string, make: (s: SheetModel) => ReturnType<Maker>): ReturnType<Maker> => {
  const parsed = parseSheet(body);
  return 'sheet' in parsed ? make(parsed.sheet) : null;
};
const withChart = (body: string, make: (c: Extract<ReturnType<typeof parseChart>, { chart: unknown }>['chart']) => ReturnType<Maker>): ReturnType<Maker> => {
  const parsed = parseChart(body);
  return 'chart' in parsed ? make(parsed.chart) : null;
};
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAKERS: Readonly<Record<ArtifactKind, Readonly<Record<string, Maker>>>> = {
  document: {
    md: (_t, b) => TEXT('md', 'text/markdown', b),
    txt: (_t, b) => TEXT('txt', 'text/plain', b),
    html: (t, b) => TEXT('html', 'text/html', renderDocument('document', t, b)),
  },
  table: {
    csv: (_t, b) => TEXT('csv', 'text/csv', toCsv(parseCsv(b), true)),
    xlsx: (t, b) => ({ ext: 'xlsx', mime: XLSX_MIME, data: buildXlsx(tableSheet(b), t, false) }),
    html: (t, b) => TEXT('html', 'text/html', renderDocument('table', t, b)),
  },
  sheet: {
    xlsx: (t, b) => withSheet(b, (s) => ({ ext: 'xlsx', mime: XLSX_MIME, data: buildXlsx(s, t, true) })),
    csv: (_t, b) => withSheet(b, (s) => TEXT('csv', 'text/csv', toCsv(displayGrid(s), true))),
    json: (_t, b) => TEXT('json', 'application/json', b),
  },
  slides: {
    html: (t, b) => TEXT('html', 'text/html', renderDocument('slides', t, b)),
    md: (_t, b) => TEXT('md', 'text/markdown', b),
  },
  chart: {
    svg: (t, b) => withChart(b, (c) => TEXT('svg', 'image/svg+xml', renderChartSvg(c, t))),
    csv: (_t, b) => withChart(b, (c) => TEXT('csv', 'text/csv', toCsv(chartRows(c), true))),
    json: (_t, b) => TEXT('json', 'application/json', b),
  },
  prototype: {
    html: (t, b) => TEXT('html', 'text/html', renderDocument('prototype', t, b)),
  },
};

export function exportArtifact(kind: ArtifactKind, title: string, body: string, format: string): ExportFile | null {
  const makers = MAKERS[kind];
  if (!Object.hasOwn(makers, format)) return null;
  const made = makers[format]?.(title, body);
  return made ? { filename: `${slugify(title)}.${made.ext}`, mime: made.mime, data: made.data } : null;
}

/** Plain text of a document, for the search index and the text download. */
export const plainDocument = (markdown: string): string => markdownToHtml(markdown).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
