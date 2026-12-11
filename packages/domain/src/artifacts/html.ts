import { parseChart, renderChartSvg } from './chart';
import { parseCsv } from './csv';
import type { ArtifactKind } from './kinds';
import { escapeHtml, markdownToHtml } from './markdown';
import { displayGrid, parseSheet } from './sheet';
import { parseSlides, slideHtml } from './slides';

/** What a frame may do. Neither string ever holds allow-same-origin: a preview must not share Liberty's origin. */
export const STATIC_SANDBOX = '';
export const INTERACTIVE_SANDBOX = 'allow-scripts';
/** Printing needs the parent to reach the frame, so it is same-origin but cannot run script. */
export const PRINT_SANDBOX = 'allow-same-origin allow-modals';

const STATIC_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
/** No network of any kind: fetch, XHR, sockets, frames, images and fonts may only come from the document itself. */
export const INTERACTIVE_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'";

const BASE_CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;font:15px/1.5 Inter,system-ui,-apple-system,Segoe UI,sans-serif;color:#191919;background:#fff}
main{max-width:46rem;margin:0 auto;padding:2rem 1.5rem}
h1,h2,h3,h4{line-height:1.2;margin:1.6em 0 .5em;font-weight:600}h1{font-size:1.8rem;margin-top:0}h2{font-size:1.4rem}h3{font-size:1.15rem}
p,ul,ol,pre,table,blockquote{margin:.7em 0}li{margin:.2em 0}em{font-style:normal;font-weight:550}
a{color:#191919;text-decoration:underline}
code{font-family:inherit;background:#f4f4f5;border-radius:4px;padding:.1em .3em}
pre{background:#f4f4f5;border-radius:6px;padding:.8em 1em;overflow:auto}pre code{background:none;padding:0}
blockquote{border-inline-start:3px solid #d4d4d8;padding-inline-start:1em;color:#52525b}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{border:1px solid #d4d4d8;padding:.35em .6em;text-align:start}th{background:#f4f4f5;font-weight:600}
hr{border:0;border-top:1px solid #d4d4d8;margin:1.5em 0}
@page{margin:16mm}
@media print{main{max-width:none;padding:0}a{text-decoration:none}tr,img,svg{break-inside:avoid}h1,h2,h3{break-after:avoid}}
`;

const SLIDE_CSS = `
body{background:#e4e4e7}
.slide{position:relative;width:min(100vw,177.78vh);aspect-ratio:16/9;margin:0 auto 1rem;background:#fff;padding:6% 7%;overflow:hidden;display:flex;flex-direction:column;justify-content:center;font-size:clamp(14px,2.4vw,30px)}
.slide h1{font-size:2.2em;margin:0 0 .3em}.slide h2{font-size:1.6em;margin:0 0 .5em}.slide ul,.slide ol{font-size:1.05em}
.slide.title{align-items:flex-start}.slide.title h1{font-size:2.8em}
.slide footer{position:absolute;inset-inline-end:3%;inset-block-end:4%;font-size:.5em;color:#71717a;font-variant-numeric:tabular-nums}
@page{size:13.333in 7.5in;margin:0}
@media print{body{background:#fff}.slide{width:100vw;height:100vh;margin:0;break-after:page}}
`;

const head = (title: string, csp: string, css: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${css}</style></head>`;

const page = (title: string, inner: string, css = BASE_CSS) => `${head(title, STATIC_CSP, css)}<body><main>${inner}</main></body></html>`;

function tableHtml(rows: readonly (readonly string[])[]): string {
  const [header, ...body] = rows;
  const th = (header ?? []).map((c) => `<th>${escapeHtml(c)}</th>`).join('');
  const tr = body.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

/** Wraps prototype source so it runs with no network, whatever it contains. The policy comes first, before any of its code. */
export function prototypeDocument(source: string): string {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${INTERACTIVE_CSP}">${source}`;
}

const BODY_ERROR = (message: string, title: string) => page(title, `<p>${escapeHtml(message)}</p>`);

type Renderer = (title: string, body: string) => string;

const RENDERERS: Readonly<Record<Exclude<ArtifactKind, 'prototype'>, Renderer>> = {
  document: (title, body) => page(title, markdownToHtml(body)),
  table: (title, body) => page(title, `<h1>${escapeHtml(title)}</h1>${tableHtml(parseCsv(body))}`),
  sheet: (title, body) => {
    const parsed = parseSheet(body);
    return 'error' in parsed ? BODY_ERROR(parsed.error, title) : page(title, `<h1>${escapeHtml(title)}</h1>${tableHtml(displayGrid(parsed.sheet))}`);
  },
  slides: (title, body) => {
    const slides = parseSlides(body);
    return `${head(title, STATIC_CSP, BASE_CSS + SLIDE_CSS)}<body>${slides.map((s, i) => slideHtml(s, i, slides.length)).join('')}</body></html>`;
  },
  chart: (title, body) => {
    const parsed = parseChart(body);
    return 'error' in parsed ? BODY_ERROR(parsed.error, title) : page(title, `<h1>${escapeHtml(parsed.chart.title || title)}</h1>${renderChartSvg(parsed.chart, title)}`);
  },
};

/** A whole HTML page for one output: what the preview frame shows, what Print makes a PDF from, and the HTML download. */
export function renderDocument(kind: ArtifactKind, title: string, body: string): string {
  return kind === 'prototype' ? prototypeDocument(body) : RENDERERS[kind](title, body);
}

export const sandboxFor = (kind: ArtifactKind): string => (kind === 'prototype' ? INTERACTIVE_SANDBOX : STATIC_SANDBOX);
