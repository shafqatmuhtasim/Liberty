import { escapeHtml } from './markdown';
import { formatNumber } from './sheet';

export const CHART_TYPES = ['bar', 'line', 'area', 'pie'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export interface ChartSeries {
  readonly name: string;
  readonly values: readonly (number | null)[];
}
/** The data is the chart: edit the table and the picture follows. */
export interface ChartSpec {
  readonly v: 1;
  readonly type: ChartType;
  readonly title: string;
  readonly yLabel: string;
  readonly categories: readonly string[];
  readonly series: readonly ChartSeries[];
}

export const CHART_MAX_CATEGORIES = 200;
export const CHART_MAX_SERIES = 8;

export const emptyChart = (): ChartSpec => ({ v: 1, type: 'bar', title: '', yLabel: '', categories: ['A', 'B', 'C'], series: [{ name: 'Series 1', values: [0, 0, 0] }] });

function seriesValues(raw: unknown, count: number): (number | null)[] | null {
  if (!Array.isArray(raw)) return null;
  return Array.from({ length: count }, (_, i) => {
    const v: unknown = raw[i];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  });
}

export function parseChart(body: string): { readonly chart: ChartSpec } | { readonly error: string } {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { error: 'The chart is not valid JSON.' };
  }
  const c = json as Partial<Record<keyof ChartSpec, unknown>> | null;
  const type = CHART_TYPES.find((t) => t === c?.type);
  const categories = c?.categories;
  const series = c?.series;
  if (!type || !Array.isArray(categories) || !categories.every((x) => typeof x === 'string') || !Array.isArray(series)) return { error: 'A chart needs a type, categories and series.' };
  if (categories.length > CHART_MAX_CATEGORIES || series.length > CHART_MAX_SERIES) return { error: `A chart holds at most ${String(CHART_MAX_CATEGORIES)} categories and ${String(CHART_MAX_SERIES)} series.` };
  const parsed = series.map((s: { name?: unknown; values?: unknown }) => ({ name: typeof s.name === 'string' ? s.name : '', values: seriesValues(s.values, categories.length) }));
  if (parsed.some((s) => s.values === null)) return { error: 'Every series needs a list of values.' };
  return {
    chart: { v: 1, type, title: typeof c?.title === 'string' ? c.title : '', yLabel: typeof c?.yLabel === 'string' ? c.yLabel : '', categories, series: parsed as ChartSeries[] },
  };
}

export const serializeChart = (chart: ChartSpec): string => JSON.stringify(chart);

/** Chart as a table: a header of series names, then one row per category. */
export function chartRows(chart: ChartSpec): string[][] {
  return [['', ...chart.series.map((s) => s.name)], ...chart.categories.map((cat, i) => [cat, ...chart.series.map((s) => (s.values[i] === null || s.values[i] === undefined ? '' : formatNumber(s.values[i] as number)))])];
}

export function chartFromRows(rows: readonly (readonly string[])[], base: ChartSpec): ChartSpec {
  const head = rows[0] ?? [];
  const body = rows.slice(1).filter((r) => r.some((c) => c.trim() !== ''));
  const series = head.slice(1).map((name, s) => ({
    name,
    values: body.map((r) => {
      const n = Number((r[s + 1] ?? '').trim());
      return (r[s + 1] ?? '').trim() === '' || Number.isNaN(n) ? null : n;
    }),
  }));
  return { ...base, categories: body.map((r) => r[0] ?? ''), series };
}

/** The validated categorical order: blue, orange, aqua, yellow, magenta, green, violet, red. */
export const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] as const;
const INK = '#191919';
const INK_2 = '#666666';
const GRID = '#e4e4e7';
const W = 720;
const H = 420;
const FONT = 'Inter, system-ui, sans-serif';

export function niceTicks(min: number, max: number, count = 5): number[] {
  const span = Math.max(max, 0) - Math.min(min, 0) || 1;
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
  const first = Math.floor(Math.min(min, 0) / step);
  const last = Math.ceil(Math.max(max, 0) / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Math.round((first + i) * step * 1e9) / 1e9);
}

const text = (x: number, y: number, s: string, opts: { size?: number; anchor?: string; fill?: string; rotate?: number } = {}) =>
  `<text x="${num(x)}" y="${num(y)}" font-family="${FONT}" font-size="${String(opts.size ?? 12)}" fill="${opts.fill ?? INK_2}" text-anchor="${opts.anchor ?? 'start'}"${opts.rotate ? ` transform="rotate(${String(opts.rotate)} ${num(x)} ${num(y)})"` : ''}>${escapeHtml(s)}</text>`;
const num = (n: number) => String(Math.round(n * 100) / 100);
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

interface Frame {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function legend(chart: ChartSpec, y: number): string {
  if (chart.type !== 'pie' && chart.series.length < 2) return '';
  const names = chart.type === 'pie' ? chart.categories : chart.series.map((s) => s.name);
  let x = 24;
  return names
    .slice(0, 8)
    .map((name, i) => {
      const item = `<rect x="${num(x)}" y="${num(y - 9)}" width="10" height="10" rx="2" fill="${SERIES_COLORS[i] ?? INK_2}"/>${text(x + 15, y, clip(name, 18), { fill: INK })}`;
      x += 28 + Math.min(name.length, 18) * 6.6;
      return item;
    })
    .join('');
}

function axes(frame: Frame, ticks: readonly number[], scale: (v: number) => number, chart: ChartSpec): string {
  const grid = ticks.map((t) => `<line x1="${frame.left}" x2="${W - frame.right}" y1="${num(scale(t))}" y2="${num(scale(t))}" stroke="${t === 0 ? INK_2 : GRID}" stroke-width="1"/>${text(frame.left - 8, scale(t) + 4, formatNumber(t), { anchor: 'end' })}`);
  const label = chart.yLabel ? text(14, frame.top - 14, chart.yLabel) : '';
  return grid.join('') + label;
}

function categoryLabels(frame: Frame, chart: ChartSpec, xAt: (i: number) => number): string {
  const width = W - frame.left - frame.right;
  const stride = Math.max(1, Math.ceil((chart.categories.length * 52) / width));
  return chart.categories
    .map((c, i) => (i % stride === 0 ? text(xAt(i), H - frame.bottom + 18, clip(c, 12), { anchor: 'middle' }) : ''))
    .join('');
}

function bounds(chart: ChartSpec): { min: number; max: number } {
  const all = chart.series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  return { min: Math.min(0, ...all), max: Math.max(0, ...all) };
}

function plot(chart: ChartSpec, frame: Frame, scale: (v: number) => number, xAt: (i: number) => number): string {
  const n = Math.max(1, chart.categories.length);
  const slot = (W - frame.left - frame.right) / n;
  const zero = scale(0);
  if (chart.type === 'bar') {
    const group = Math.min(slot * 0.8, 64 * chart.series.length);
    const bar = Math.max(2, group / chart.series.length - 2);
    return chart.series
      .map((s, si) =>
        s.values
          .map((v, i) => {
            if (v === null) return '';
            const x = xAt(i) - group / 2 + si * (group / chart.series.length) + 1;
            const y = Math.min(scale(v), zero);
            return `<rect x="${num(x)}" y="${num(y)}" width="${num(bar)}" height="${num(Math.max(1, Math.abs(scale(v) - zero)))}" rx="3" fill="${SERIES_COLORS[si] ?? INK_2}"><title>${escapeHtml(`${s.name}, ${chart.categories[i] ?? ''}: ${formatNumber(v)}`)}</title></rect>`;
          })
          .join(''),
      )
      .join('');
  }
  return chart.series.map((s, si) => linePart(chart, s, si, scale, xAt, zero)).join('');
}

function linePart(chart: ChartSpec, s: ChartSeries, si: number, scale: (v: number) => number, xAt: (i: number) => number, zero: number): string {
  const color = SERIES_COLORS[si] ?? INK_2;
  const runs: string[][] = [[]];
  s.values.forEach((v, i) => {
    if (v === null) runs.push([]);
    else runs[runs.length - 1]?.push(`${num(xAt(i))},${num(scale(v))}`);
  });
  const drawn = runs.filter((r) => r.length > 0);
  const area = chart.type === 'area' ? drawn.map((r) => `<polygon points="${r.join(' ')} ${r[r.length - 1]?.split(',')[0] ?? 0},${num(zero)} ${r[0]?.split(',')[0] ?? 0},${num(zero)}" fill="${color}" fill-opacity="0.16"/>`).join('') : '';
  const lines = drawn.map((r) => `<polyline points="${r.join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('');
  const dots = chart.categories.length <= 24 ? s.values.map((v, i) => (v === null ? '' : `<circle cx="${num(xAt(i))}" cy="${num(scale(v))}" r="4" fill="${color}" stroke="#ffffff" stroke-width="2"><title>${escapeHtml(`${s.name}, ${chart.categories[i] ?? ''}: ${formatNumber(v)}`)}</title></circle>`)).join('') : '';
  return area + lines + dots;
}

function cartesian(chart: ChartSpec): string {
  const frame: Frame = { left: 56, right: 24, top: 64, bottom: chart.series.length > 1 ? 84 : 56 };
  const { min, max } = bounds(chart);
  const ticks = niceTicks(min, max);
  const lo = ticks[0] ?? 0;
  const hi = ticks[ticks.length - 1] ?? 1;
  const scale = (v: number) => H - frame.bottom - ((v - lo) / (hi - lo || 1)) * (H - frame.top - frame.bottom);
  const slot = (W - frame.left - frame.right) / Math.max(1, chart.categories.length);
  const xAt = (i: number) => frame.left + slot * (i + 0.5);
  return axes(frame, ticks, scale, chart) + plot(chart, frame, scale, xAt) + categoryLabels(frame, chart, xAt) + legend(chart, H - 18);
}

function pie(chart: ChartSpec): string {
  const values = (chart.series[0]?.values ?? []).map((v) => Math.max(0, v ?? 0));
  const total = values.reduce((a, b) => a + b, 0);
  if (total === 0) return text(W / 2, H / 2, 'No values to draw', { anchor: 'middle' });
  const cx = W / 2;
  const cy = 232;
  const r = 128;
  let angle = -Math.PI / 2;
  const slices = values.map((v, i) => {
    const sweep = (v / total) * Math.PI * 2;
    const a1 = angle + sweep;
    const mid = angle + sweep / 2;
    const large = sweep > Math.PI ? 1 : 0;
    const path = values.filter((x) => x > 0).length === 1 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${SERIES_COLORS[i] ?? INK_2}"/>` : `<path d="M${cx} ${cy} L${num(cx + r * Math.cos(angle))} ${num(cy + r * Math.sin(angle))} A${r} ${r} 0 ${large} 1 ${num(cx + r * Math.cos(a1))} ${num(cy + r * Math.sin(a1))} Z" fill="${SERIES_COLORS[i] ?? INK_2}" stroke="#ffffff" stroke-width="2"><title>${escapeHtml(`${chart.categories[i] ?? ''}: ${formatNumber(v)}`)}</title></path>`;
    const label = v / total >= 0.05 ? text(cx + (r + 18) * Math.cos(mid), cy + (r + 18) * Math.sin(mid) + 4, `${String(Math.round((v / total) * 100))}%`, { anchor: Math.cos(mid) >= 0 ? 'start' : 'end', fill: INK }) : '';
    angle = a1;
    return path + label;
  });
  return slices.join('') + legend(chart, H - 14);
}

const describe = (chart: ChartSpec): string => `${chart.type} chart with ${String(chart.categories.length)} categories and ${String(chart.series.length)} series: ${chart.series.map((s) => s.name).join(', ')}.`;

/** One self-contained SVG: white surface, validated series colours, a native tooltip per mark. */
export function renderChartSvg(chart: ChartSpec, title: string): string {
  const heading = chart.title || title;
  const body = chart.categories.length === 0 || chart.series.length === 0 ? text(W / 2, H / 2, 'No data yet', { anchor: 'middle' }) : chart.type === 'pie' ? pie(chart) : cartesian(chart);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(W)} ${String(H)}" width="${String(W)}" height="${String(H)}" role="img" aria-labelledby="chart-title chart-desc"><title id="chart-title">${escapeHtml(heading)}</title><desc id="chart-desc">${escapeHtml(describe(chart))}</desc><rect width="${String(W)}" height="${String(H)}" fill="#ffffff"/>${text(24, 32, clip(heading, 70), { size: 16, fill: INK })}${body}</svg>`;
}
