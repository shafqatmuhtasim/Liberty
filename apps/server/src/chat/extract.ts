import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';

export const MAX_EXTRACT_BYTES = 15 * 1024 * 1024;
export const DEFAULT_EXTRACT_CHARS = 12_000;
export const HARD_EXTRACT_CHARS = 24_000;

export type ExtractedFormat = 'pdf' | 'docx' | 'xlsx';

export type ExtractOutcome =
  | {
      readonly ok: true;
      readonly format: ExtractedFormat;
      readonly text: string;
      readonly truncated: boolean;
      readonly detail?: string;
    }
  | { readonly ok: false; readonly error: string };

const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function extOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot <= 0 ? '' : filename.slice(dot + 1).toLowerCase();
}

function cutClean(text: string, limit: number): { readonly text: string; readonly truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false };
  const last = text.charCodeAt(limit - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit;
  return { text: text.slice(0, end), truncated: true };
}

function normalizeText(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replaceAll('\0', '').replace(/\n{3,}/g, '\n\n').trim();
}

function cellToString(value: unknown, depth = 0): string {
  if (value === null || value === undefined || depth > 2) return '';
  if (typeof value === 'string') return value.replace(/[\r\n\t]+/g, ' ').trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) {
    const iso = value.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  if (typeof value === 'object') {
    const rec = value as Readonly<Record<string, unknown>>;
    if ('result' in rec && rec['result'] !== undefined) return cellToString(rec['result'], depth + 1);
    if (Array.isArray(rec['richText'])) {
      return rec['richText']
        .map((part) => (typeof part === 'object' && part !== null && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
        .join('')
        .replace(/[\r\n\t]+/g, ' ')
        .trim();
    }
    if (typeof rec['text'] === 'string') return rec['text'].replace(/[\r\n\t]+/g, ' ').trim();
    if (typeof rec['hyperlink'] === 'string') return rec['hyperlink'];
    if (typeof rec['error'] === 'string') return rec['error'];
  }
  return '';
}

function detectFormat(filename: string, rawMime: string): ExtractedFormat | { readonly unsupported: string } {
  const mime = rawMime.toLowerCase().split(';')[0]?.trim() ?? '';
  const ext = extOf(filename);
  if (ext === 'pdf' || mime === PDF_MIME) return 'pdf';
  if (ext === 'docx' || mime === DOCX_MIME) return 'docx';
  if (ext === 'xlsx' || mime === XLSX_MIME) return 'xlsx';
  if (ext === 'doc' || mime === 'application/msword') {
    return { unsupported: 'Old .doc files can’t be read directly. Save as .docx or export to PDF.' };
  }
  if (ext === 'xls' || mime === 'application/vnd.ms-excel') {
    return { unsupported: 'Old .xls spreadsheets can’t be read directly. Save as .xlsx or CSV.' };
  }
  return { unsupported: 'Liber can extract text from PDF, DOCX, and XLSX documents here.' };
}

/**
 * Extracts bounded plaintext from an uploaded PDF, DOCX, or XLSX buffer in memory without writing to disk.
 */
export async function extractDocumentBuffer(
  bytes: Uint8Array,
  filename: string,
  mime: string,
  maxChars = DEFAULT_EXTRACT_CHARS,
): Promise<ExtractOutcome> {
  if (bytes.byteLength === 0) return { ok: false, error: 'This file is empty.' };
  if (bytes.byteLength > MAX_EXTRACT_BYTES) return { ok: false, error: 'This file is too large to read (max 15 MB).' };

  const format = detectFormat(filename, mime);
  if (typeof format === 'object') return { ok: false, error: format.unsupported };

  const cap = Math.min(HARD_EXTRACT_CHARS, Math.max(100, Math.floor(maxChars)));

  try {
    if (format === 'pdf') {
      const parsed = await extractText(new Uint8Array(bytes), { mergePages: true });
      const rawText: unknown = parsed.text;
      const text = normalizeText(Array.isArray(rawText) ? rawText.join('\n\n') : typeof rawText === 'string' ? rawText : '');
      if (!text) {
        return {
          ok: false,
          error: 'This PDF has no extractable text (it may be scanned images). Paste screenshots of the pages instead.',
        };
      }
      const sliced = cutClean(text, cap);
      const pages = parsed.totalPages > 0 ? `${String(parsed.totalPages)} ${parsed.totalPages === 1 ? 'page' : 'pages'}` : undefined;
      return {
        ok: true,
        format: 'pdf',
        text: sliced.text,
        truncated: sliced.truncated,
        ...(pages ? { detail: pages } : {}),
      };
    }

    if (format === 'docx') {
      const extractRaw =
        (mammoth as unknown as { extractRawText?: typeof mammoth.extractRawText; default?: typeof mammoth }).extractRawText ??
        (mammoth as unknown as { default: typeof mammoth }).default.extractRawText;
      const parsed = await extractRaw({ buffer: Buffer.from(bytes) });
      const text = normalizeText(parsed.value ?? '');
      if (!text) return { ok: false, error: 'This Word document has no readable text.' };
      const sliced = cutClean(text, cap);
      return { ok: true, format: 'docx', text: sliced.text, truncated: sliced.truncated };
    }

    const WorkbookCtor = ExcelJS.Workbook ?? (ExcelJS as unknown as { default: typeof ExcelJS }).default.Workbook;
    const workbook = new WorkbookCtor();
    await workbook.xlsx.load(Buffer.from(bytes) as never);
    const sections: string[] = [];
    for (const sheet of workbook.worksheets) {
      const lines: string[] = [];
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
        const cells = vals.map((v) => cellToString(v));
        while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
        if (cells.some((c) => c !== '')) lines.push(cells.join('\t'));
      });
      if (lines.length > 0) sections.push(`## ${sheet.name}\n${lines.join('\n')}`);
    }
    const text = normalizeText(sections.join('\n\n'));
    if (!text) return { ok: false, error: 'This spreadsheet has no readable cells.' };
    const sliced = cutClean(text, cap);
    const sheetCount = sections.length;
    const detail = `${String(sheetCount)} ${sheetCount === 1 ? 'sheet' : 'sheets'}`;
    return { ok: true, format: 'xlsx', text: sliced.text, truncated: sliced.truncated, detail };
  } catch {
    return { ok: false, error: `Couldn’t read this ${format.toUpperCase()} file. It may be corrupted or password-protected.` };
  }
}
