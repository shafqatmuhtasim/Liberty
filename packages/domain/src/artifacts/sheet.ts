import { padRows } from './csv';

/** A spreadsheet body is JSON: raw cell text, where a leading = marks a formula. */
export interface SheetModel {
  readonly v: 1;
  readonly rows: readonly (readonly string[])[];
}

export const SHEET_MAX_ROWS = 500;
export const SHEET_MAX_COLS = 52;
export const SHEET_MAX_CELL = 2000;

export type CellValue = number | string | boolean | null;
export type SheetErrorCode = '#DIV/0!' | '#REF!' | '#NAME?' | '#VALUE!' | '#CYCLE!' | '#PARSE!';
export type Computed = { readonly value: CellValue } | { readonly error: SheetErrorCode };

export const emptySheet = (rows = 8, cols = 6): SheetModel => ({ v: 1, rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')) });

export function parseSheet(body: string): { readonly sheet: SheetModel } | { readonly error: string } {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { error: 'The spreadsheet is not valid JSON.' };
  }
  const rows = (json as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows) || !rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string'))) return { error: 'A spreadsheet is a list of rows of text.' };
  if (rows.length > SHEET_MAX_ROWS || rows.some((r: unknown[]) => r.length > SHEET_MAX_COLS)) return { error: `A spreadsheet holds at most ${String(SHEET_MAX_ROWS)} rows and ${String(SHEET_MAX_COLS)} columns.` };
  if (rows.some((r: string[]) => r.some((c) => c.length > SHEET_MAX_CELL))) return { error: `A cell holds at most ${String(SHEET_MAX_CELL)} characters.` };
  return { sheet: { v: 1, rows: padRows(rows as string[][]) } };
}

export const serializeSheet = (sheet: SheetModel): string => JSON.stringify({ v: 1, rows: sheet.rows });

/** A, B … Z, AA, AB … */
export function columnName(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function columnIndex(name: string): number {
  return [...name].reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
}

export const cellName = (row: number, col: number): string => `${columnName(col)}${String(row + 1)}`;

class FormulaError extends Error {
  constructor(readonly code: SheetErrorCode) {
    super(code);
  }
}

type Token = { readonly t: 'num' | 'str' | 'name' | 'op' | 'end'; readonly s: string };

const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|"((?:[^"]|"")*)"|([A-Za-z_$][A-Za-z0-9_.$]*)|(<>|<=|>=|[-+*/^&%=<>(),:]))/y;

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    if (/^\s*$/.test(src.slice(TOKEN.lastIndex))) break;
    const m = TOKEN.exec(src);
    if (!m) throw new FormulaError('#PARSE!');
    if (m[1] !== undefined) out.push({ t: 'num', s: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'str', s: m[2].replaceAll('""', '"') });
    else if (m[3] !== undefined) out.push({ t: 'name', s: m[3] });
    else out.push({ t: 'op', s: m[4] ?? '' });
  }
  out.push({ t: 'end', s: '' });
  return out;
}

type Node =
  | { readonly k: 'lit'; readonly v: CellValue }
  | { readonly k: 'ref'; readonly row: number; readonly col: number }
  | { readonly k: 'range'; readonly r1: number; readonly c1: number; readonly r2: number; readonly c2: number }
  | { readonly k: 'bin'; readonly op: string; readonly l: Node; readonly r: Node }
  | { readonly k: 'neg'; readonly e: Node }
  | { readonly k: 'pct'; readonly e: Node }
  | { readonly k: 'call'; readonly fn: string; readonly args: readonly Node[] };

const BINARY: readonly (readonly string[])[] = [['=', '<>', '<', '>', '<=', '>='], ['&'], ['+', '-'], ['*', '/'], ['^']];
const CELL_REF = /^\$?([A-Za-z]{1,2})\$?(\d{1,4})$/;

function cellOf(name: string): { row: number; col: number } | null {
  const m = CELL_REF.exec(name);
  if (!m) return null;
  const col = columnIndex((m[1] ?? '').toUpperCase());
  const row = Number(m[2]) - 1;
  return col < SHEET_MAX_COLS && row >= 0 ? { row, col } : null;
}

class Parser {
  #at = 0;
  constructor(private readonly tokens: readonly Token[]) {}
  #peek(): Token {
    return this.tokens[this.#at] ?? { t: 'end', s: '' };
  }
  #take(): Token {
    const tok = this.#peek();
    this.#at++;
    return tok;
  }
  #accept(op: string): boolean {
    const tok = this.#peek();
    if (tok.t === 'op' && tok.s === op) {
      this.#at++;
      return true;
    }
    return false;
  }
  parse(): Node {
    const node = this.#level(0);
    if (this.#peek().t !== 'end') throw new FormulaError('#PARSE!');
    return node;
  }
  #level(depth: number): Node {
    if (depth >= BINARY.length) return this.#unary();
    let left = this.#level(depth + 1);
    for (;;) {
      const tok = this.#peek();
      if (tok.t !== 'op' || !(BINARY[depth] ?? []).includes(tok.s)) return left;
      this.#at++;
      left = { k: 'bin', op: tok.s, l: left, r: this.#level(depth + 1) };
    }
  }
  #unary(): Node {
    if (this.#accept('-')) return { k: 'neg', e: this.#unary() };
    if (this.#accept('+')) return this.#unary();
    let node = this.#primary();
    while (this.#accept('%')) node = { k: 'pct', e: node };
    return node;
  }
  #primary(): Node {
    const tok = this.#take();
    if (tok.t === 'num') return { k: 'lit', v: Number(tok.s) };
    if (tok.t === 'str') return { k: 'lit', v: tok.s };
    if (tok.t === 'name') return this.#name(tok.s);
    if (tok.t === 'op' && tok.s === '(') {
      const inner = this.#level(0);
      if (!this.#accept(')')) throw new FormulaError('#PARSE!');
      return inner;
    }
    throw new FormulaError('#PARSE!');
  }
  #name(raw: string): Node {
    const upper = raw.toUpperCase();
    if (this.#accept('(')) return { k: 'call', fn: upper, args: this.#args() };
    if (upper === 'TRUE' || upper === 'FALSE') return { k: 'lit', v: upper === 'TRUE' };
    const start = cellOf(raw);
    if (!start) throw new FormulaError('#NAME?');
    if (!this.#accept(':')) return { k: 'ref', ...start };
    const endTok = this.#take();
    const end = endTok.t === 'name' ? cellOf(endTok.s) : null;
    if (!end) throw new FormulaError('#REF!');
    return { k: 'range', r1: Math.min(start.row, end.row), c1: Math.min(start.col, end.col), r2: Math.max(start.row, end.row), c2: Math.max(start.col, end.col) };
  }
  #args(): Node[] {
    const args: Node[] = [];
    if (this.#accept(')')) return args;
    do args.push(this.#level(0));
    while (this.#accept(','));
    if (!this.#accept(')')) throw new FormulaError('#PARSE!');
    return args;
  }
}

type Scalar = CellValue;
type Value = Scalar | readonly Scalar[];

const asArray = (v: Value): readonly Scalar[] => (Array.isArray(v) ? (v as readonly Scalar[]) : [v as Scalar]);

function toNumber(v: Scalar): number {
  if (v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v.trim());
  if (Number.isNaN(n)) throw new FormulaError('#VALUE!');
  return n;
}

function toText(v: Scalar): string {
  if (v === null) return '';
  if (typeof v === 'number') return formatNumber(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return v;
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) throw new FormulaError('#VALUE!');
  return String(Math.round(n * 1e10) / 1e10);
}

const numbersIn = (args: readonly Value[], strict: boolean): number[] =>
  args.flatMap((a) =>
    asArray(a).flatMap((v) => {
      if (typeof v === 'number') return [v];
      if (!strict || v === null || v === '') return [];
      return typeof v === 'boolean' ? [] : [toNumber(v)];
    }),
  );

const FUNCTIONS: Readonly<Record<string, (args: readonly Value[]) => Scalar>> = {
  SUM: (a) => numbersIn(a, true).reduce((x, y) => x + y, 0),
  PRODUCT: (a) => numbersIn(a, true).reduce((x, y) => x * y, 1),
  AVERAGE: (a) => {
    const n = numbersIn(a, true);
    if (n.length === 0) throw new FormulaError('#DIV/0!');
    return n.reduce((x, y) => x + y, 0) / n.length;
  },
  MIN: (a) => Math.min(...numbersIn(a, true), ...(numbersIn(a, true).length === 0 ? [0] : [])),
  MAX: (a) => Math.max(...numbersIn(a, true), ...(numbersIn(a, true).length === 0 ? [0] : [])),
  COUNT: (a) => a.flatMap(asArray).filter((v) => typeof v === 'number').length,
  COUNTA: (a) => a.flatMap(asArray).filter((v) => v !== null && v !== '').length,
  MEDIAN: (a) => {
    const n = numbersIn(a, true).toSorted((x, y) => x - y);
    if (n.length === 0) throw new FormulaError('#VALUE!');
    const mid = Math.floor(n.length / 2);
    return n.length % 2 === 1 ? (n[mid] ?? 0) : ((n[mid - 1] ?? 0) + (n[mid] ?? 0)) / 2;
  },
  ABS: (a) => Math.abs(toNumber(one(a))),
  INT: (a) => Math.floor(toNumber(one(a))),
  SQRT: (a) => {
    const n = toNumber(one(a));
    if (n < 0) throw new FormulaError('#VALUE!');
    return Math.sqrt(n);
  },
  POWER: (a) => toNumber(scalarAt(a, 0)) ** toNumber(scalarAt(a, 1)),
  MOD: (a) => {
    const d = toNumber(scalarAt(a, 1));
    if (d === 0) throw new FormulaError('#DIV/0!');
    const n = toNumber(scalarAt(a, 0));
    return n - d * Math.floor(n / d);
  },
  ROUND: (a) => {
    const places = a.length > 1 ? toNumber(scalarAt(a, 1)) : 0;
    const f = 10 ** places;
    const n = toNumber(scalarAt(a, 0));
    return (Math.sign(n) * Math.round(Math.abs(n) * f)) / f;
  },
  IF: (a) => (truthy(scalarAt(a, 0)) ? scalarAt(a, 1) : a.length > 2 ? scalarAt(a, 2) : false),
  AND: (a) => a.flatMap(asArray).every(truthy),
  OR: (a) => a.flatMap(asArray).some(truthy),
  NOT: (a) => !truthy(one(a)),
  CONCAT: (a) => a.flatMap(asArray).map(toText).join(''),
  LEN: (a) => toText(one(a)).length,
  UPPER: (a) => toText(one(a)).toUpperCase(),
  LOWER: (a) => toText(one(a)).toLowerCase(),
};

function scalarAt(args: readonly Value[], i: number): Scalar {
  const v = args[i];
  if (v === undefined) throw new FormulaError('#VALUE!');
  return asArray(v)[0] ?? null;
}
const one = (args: readonly Value[]): Scalar => scalarAt(args, 0);
const truthy = (v: Scalar): boolean => (typeof v === 'boolean' ? v : v === null || v === '' ? false : typeof v === 'number' ? v !== 0 : v.toUpperCase() === 'TRUE');

function compare(op: string, l: Scalar, r: Scalar): boolean {
  const numeric = typeof l === 'number' && typeof r === 'number';
  const a = numeric ? l : toText(l).toLowerCase();
  const b = numeric ? r : toText(r).toLowerCase();
  switch (op) {
    case '=':
      return a === b;
    case '<>':
      return a !== b;
    case '<':
      return a < b;
    case '>':
      return a > b;
    case '<=':
      return a <= b;
    default:
      return a >= b;
  }
}

const ARITHMETIC: Readonly<Record<string, (a: number, b: number) => number>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '^': (a, b) => a ** b,
  '/': (a, b) => {
    if (b === 0) throw new FormulaError('#DIV/0!');
    return a / b;
  },
};

function binary(op: string, l: Scalar, r: Scalar): Scalar {
  if (op === '&') return toText(l) + toText(r);
  const arithmetic = ARITHMETIC[op];
  return arithmetic ? arithmetic(toNumber(l), toNumber(r)) : compare(op, l, r);
}

/** Evaluates every cell of a sheet. Formulas never run code: they are parsed and walked, nothing else. */
export function evaluateSheet(sheet: SheetModel): readonly (readonly Computed[])[] {
  const memo = new Map<string, Computed>();
  const active = new Set<string>();

  const cell = (row: number, col: number): Computed => {
    const key = `${String(row)}:${String(col)}`;
    const known = memo.get(key);
    if (known) return known;
    if (active.has(key)) return { error: '#CYCLE!' };
    active.add(key);
    const result = compute(sheet.rows[row]?.[col] ?? '');
    active.delete(key);
    memo.set(key, result);
    return result;
  };

  const scalarOf = (row: number, col: number): Scalar => {
    if (row >= SHEET_MAX_ROWS || col >= SHEET_MAX_COLS) throw new FormulaError('#REF!');
    const c = cell(row, col);
    if ('error' in c) throw new FormulaError(c.error);
    return c.value;
  };

  const walk = (node: Node): Value => {
    switch (node.k) {
      case 'lit':
        return node.v;
      case 'ref':
        return scalarOf(node.row, node.col);
      case 'range':
        return rangeValues(node);
      case 'neg':
        return -toNumber(first(walk(node.e)));
      case 'pct':
        return toNumber(first(walk(node.e))) / 100;
      case 'bin':
        return binary(node.op, first(walk(node.l)), first(walk(node.r)));
      case 'call':
        return call(node.fn, node.args);
    }
  };

  const rangeValues = (n: Extract<Node, { k: 'range' }>): Scalar[] => {
    if ((n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1) > SHEET_MAX_ROWS * SHEET_MAX_COLS) throw new FormulaError('#REF!');
    const out: Scalar[] = [];
    for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) out.push(scalarOf(r, c));
    return out;
  };

  const call = (fn: string, args: readonly Node[]): Scalar => {
    if (fn === 'IFERROR') return iferror(args);
    const impl = FUNCTIONS[fn];
    if (!impl) throw new FormulaError('#NAME?');
    return impl(args.map(walk));
  };

  const iferror = (args: readonly Node[]): Scalar => {
    const [tryNode, fallback] = args;
    if (!tryNode || !fallback) throw new FormulaError('#VALUE!');
    try {
      return first(walk(tryNode));
    } catch (error) {
      if (error instanceof FormulaError) return first(walk(fallback));
      throw error;
    }
  };

  const first = (v: Value): Scalar => asArray(v)[0] ?? null;

  const compute = (raw: string): Computed => {
    if (!raw.startsWith('=')) return { value: literal(raw) };
    try {
      return { value: first(walk(new Parser(tokenize(raw.slice(1))).parse())) };
    } catch (error) {
      if (error instanceof FormulaError) return { error: error.code };
      throw error;
    }
  };

  return sheet.rows.map((row, r) => row.map((_, c) => cell(r, c)));
}

/** Plain cells are numbers when they look like one, so a column of figures sums without a formula. */
function literal(raw: string): CellValue {
  const text = raw.trim();
  if (text === '') return null;
  if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return Number(text);
  return raw;
}

export function displayOf(c: Computed): string {
  if ('error' in c) return c.error;
  return c.value === null ? '' : toText(c.value);
}

export const displayGrid = (sheet: SheetModel): string[][] => evaluateSheet(sheet).map((row) => row.map(displayOf));
