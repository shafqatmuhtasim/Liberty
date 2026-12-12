import { describe, expect, it } from 'vitest';
import {
  ARTIFACT_KINDS,
  buildXlsx,
  chartFromRows,
  chartRows,
  crc32,
  displayGrid,
  EXPORT_FORMATS,
  exportArtifact,
  INTERACTIVE_CSP,
  INTERACTIVE_SANDBOX,
  markdownToHtml,
  niceTicks,
  parseChart,
  parseCsv,
  parseSheet,
  parseSlides,
  PRINT_SANDBOX,
  renderBrief,
  renderChartSvg,
  renderDocument,
  sandboxFor,
  serializeChart,
  toCsv,
  validateBody,
} from '../index';
import type { ProvenanceSource, SheetModel } from '../index';

const sheet = (rows: string[][]): SheetModel => ({ v: 1, rows });
const grid = (rows: string[][]) => displayGrid(sheet(rows));

describe('csv', () => {
  it('round-trips quotes, commas and newlines inside fields', () => {
    const rows = [['name', 'note'], ['Ada, Countess', 'said "hi"\nthen left'], ['', 'x']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it('guards cells that a spreadsheet would run as a formula, but not plain negative numbers', () => {
    expect(toCsv([['=HYPERLINK("http://x")', '-5', '+1+1']], true)).toBe("\"'=HYPERLINK(\"\"http://x\"\")\",-5,'+1+1\r\n");
  });
  it('pads ragged rows', () => {
    expect(parseCsv('a,b,c\n1\n')).toEqual([['a', 'b', 'c'], ['1', '', '']]);
  });
});

describe('spreadsheet formulas', () => {
  it('evaluates arithmetic, ranges, references across cells and chained formulas', () => {
    const out = grid([['2', '3', '=A1+B1*2', '=SUM(A1:C1)'], ['=A1^3', '=ROUND(10/3,2)', '=IF(A1>1,"big","small")', '=AVERAGE(A1:B1)&"!"']]);
    expect(out[0]).toEqual(['2', '3', '8', '13']);
    expect(out[1]).toEqual(['8', '3.33', 'big', '2.5!']);
  });
  it('reports errors instead of throwing, and keeps working cells intact', () => {
    const out = grid([['=1/0', '=A1+1', '=B1', '=NOPE(1)', '=SUM(', '=IFERROR(A1,"fallback")', '=Z99+1', '5']]);
    expect(out[0]).toEqual(['#DIV/0!', '#DIV/0!', '#DIV/0!', '#NAME?', '#PARSE!', 'fallback', '1', '5']);
  });
  it('detects reference cycles', () => {
    expect(grid([['=B1', '=A1', '=C1+1', '=C1']])[0]).toEqual(['#CYCLE!', '#CYCLE!', '#CYCLE!', '#CYCLE!']);
  });
  it('treats text that merely looks like code as text, and never evaluates script', () => {
    expect(grid([['=alert(1)', '=constructor.constructor("x")()', "=1;process.exit()"]])[0]).toEqual(['#NAME?', '#PARSE!', '#PARSE!']);
  });
  it('implements the common functions', () => {
    const out = grid([['1', '2', '3', '4'], ['=MIN(A1:D1)', '=MAX(A1:D1)', '=COUNT(A1:D1)', '=MEDIAN(A1:D1)'], ['=PRODUCT(A1:C1)', '=MOD(-7,3)', '=AND(A1<B1,B1<C1)', '=UPPER("ab")&LEN("abc")']]);
    expect(out[1]).toEqual(['1', '4', '4', '2.5']);
    expect(out[2]).toEqual(['6', '2', 'TRUE', 'AB3']);
  });
  it('parses and validates the stored form', () => {
    expect('sheet' in parseSheet('{"v":1,"rows":[["a"],["b","c"]]}')).toBe(true);
    expect(parseSheet('{"rows":[[1]]}')).toHaveProperty('error');
    expect(parseSheet('not json')).toHaveProperty('error');
    expect(validateBody('sheet', JSON.stringify({ v: 1, rows: Array.from({ length: 501 }, () => ['x']) })).ok).toBe(false);
  });
});

describe('markdown', () => {
  it('escapes everything the author wrote and drops unsafe link schemes', () => {
    const html = markdownToHtml('# <script>alert(1)</script>\n\n[x](javascript:alert(1)) [ok](https://example.com/a?b=1&c=2) <img src=x onerror=alert(1)>\n\n`<b>`');
    expect(html).not.toMatch(/<script|<img|href="javascript|<[^>]*onerror=/i);
    expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=2"');
    expect(html).toContain('&lt;img');
  });
  it('renders lists, tables, task items and code blocks', () => {
    const html = markdownToHtml('- [x] done\n- [ ] todo\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```\n<x>\n```');
    expect(html).toContain('checked');
    expect(html).toContain('<table>');
    expect(html).toContain('<pre><code>&lt;x&gt;</code></pre>');
  });
});

describe('slides', () => {
  it('splits on rules outside code fences and separates speaker notes', () => {
    const slides = parseSlides('# Deck\n\n---\n## One\n- a\n- b\nNote: say hello\n\n---\n```\n---\n```\n');
    expect(slides.map((s) => s.layout)).toEqual(['title', 'content', 'content']);
    expect(slides[1]?.notes).toBe('say hello');
    expect(slides[1]?.markdown).not.toContain('say hello');
    expect(slides[2]?.markdown).toContain('---');
  });
  it('prints one slide per page', () => {
    const html = renderDocument('slides', 'Deck', '# A\n---\n# B');
    expect(html.match(/class="slide /g)).toHaveLength(2);
    expect(html).toContain('break-after:page');
  });
});

describe('charts', () => {
  const chart = { v: 1 as const, type: 'bar' as const, title: 'Revenue <b>', yLabel: 'GBP', categories: ['Q1', 'Q2', 'Q3'], series: [{ name: 'Plan', values: [10, 20, null] }, { name: 'Actual', values: [12, 18, 30] }] };
  it('draws every type from the same data without markup injection', () => {
    for (const type of ['bar', 'line', 'area', 'pie'] as const) {
      const svg = renderChartSvg({ ...chart, type }, 'x');
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).toContain('role="img"');
      expect(svg).not.toContain('<b>');
      expect(svg).toContain('Revenue &lt;b&gt;');
    }
    expect(renderChartSvg(chart, 'x').match(/<rect x=/g)?.length).toBeGreaterThanOrEqual(5 + 2);
  });
  it('round-trips through its table and rejects malformed specs', () => {
    expect(chartFromRows(chartRows(chart), chart)).toEqual(chart);
    expect(parseChart(serializeChart(chart))).toEqual({ chart });
    expect(parseChart('{"type":"radar"}')).toHaveProperty('error');
  });
  it('picks round tick values that include zero', () => {
    expect(niceTicks(0, 30)).toEqual([0, 10, 20, 30]);
    expect(niceTicks(-5, 12)).toEqual(expect.arrayContaining([0]));
  });
});

describe('xlsx', () => {
  it('writes a stored zip whose entries carry correct CRCs, formulas and cached values', () => {
    const bytes = buildXlsx(sheet([['Item', 'Cost'], ['A', '4'], ['B', '=B2*2'], ['', '=SUM(B2:B3)']]), 'Costs');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('<f>SUM(B2:B3)</f><v>12</v>');
    expect(text).toContain('<f>B2*2</f><v>8</v>');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('keeps a table cell that starts with = as text', () => {
    expect(new TextDecoder().decode(buildXlsx(sheet([['=1+1']]), 'T', false))).toContain('<is><t xml:space="preserve">=1+1</t></is>');
  });
});

describe('brief', () => {
  const read: ProvenanceSource = { url: 'https://a.example/x', title: 'A', observedAt: '2026-12-12', status: 'read' };
  const failed: ProvenanceSource = { url: 'https://b.example/', title: 'B', observedAt: null, status: 'failed' };
  const unread: ProvenanceSource = { url: 'https://c.example/', title: 'C', observedAt: null, status: 'unread' };
  it('keeps only read, dated sources as evidence and says what was demoted', () => {
    const out = renderBrief({
      title: 'Practices',
      generatedAt: '2026-12-12T10:00:00Z',
      sources: [read, failed, unread],
      observations: [
        { kind: 'observed', text: 'Has online booking.', sourceUrl: read.url },
        { kind: 'observed', text: 'Charges 40 GBP.', sourceUrl: failed.url },
        { kind: 'observed', text: 'Opens at 8.', sourceUrl: unread.url, observedAt: '2026-12-12' },
        { kind: 'observed', text: 'Made up page.', sourceUrl: 'https://never.example/' },
        { kind: 'judgment', text: 'A fit for a redesign.', basis: [1, 9] },
      ],
    });
    expect(out.evidence).toEqual([read]);
    expect(out.demoted.map((d) => d.text)).toEqual(['Charges 40 GBP.', 'Opens at 8.', 'Made up page.']);
    expect(out.markdown).toContain('1. Has online booking. Source: [A](https://a.example/x), observed 2026-12-12.');
    expect(out.markdown).toContain('## Missing evidence');
    expect(out.markdown).toContain('(source failed)');
    expect(out.markdown).toContain('(source unread)');
    expect(out.markdown).toContain('(no source)');
    expect(out.markdown).toContain('based on observed 1)');
    expect(out.markdown).toContain('- [C](https://c.example/) (not read)');
    expect(out.markdown.split('## Judgments')[0]).not.toContain('Charges');
  });
});

describe('validation and export', () => {
  it('rejects NUL, oversize bodies and malformed structured content', () => {
    expect(validateBody('document', 'a\u0000b').ok).toBe(false);
    expect(validateBody('document', 'x'.repeat(1_048_577)).ok).toBe(false);
    expect(validateBody('chart', '{}').ok).toBe(false);
    expect(validateBody('document', '# fine').ok).toBe(true);
  });
  it('offers a working download for every advertised format of every kind', () => {
    const bodies: Record<string, string> = {
      document: '# Hi\n\ntext',
      table: 'a,b\n1,2\n',
      sheet: JSON.stringify({ v: 1, rows: [['1', '=A1+1']] }),
      slides: '# A\n---\n## B\n- c',
      chart: serializeChart({ v: 1, type: 'line', title: 't', yLabel: '', categories: ['a'], series: [{ name: 's', values: [1] }] }),
      prototype: '<!doctype html><title>x</title><script>1</script>',
    };
    for (const kind of ARTIFACT_KINDS) {
      for (const format of EXPORT_FORMATS[kind]) {
        const file = exportArtifact(kind, 'My Output', bodies[kind] ?? '', format.id);
        expect(file, `${kind}.${format.id}`).not.toBeNull();
        expect(file?.filename).toMatch(/^my-output\.[a-z]+$/);
      }
    }
    expect(exportArtifact('document', 't', 'x', 'pdf')).toBeNull();
  });
  it('gives a prototype no network and a sandbox that never shares Liberty\'s origin', () => {
    expect(INTERACTIVE_CSP).toContain("default-src 'none'");
    expect(INTERACTIVE_CSP).not.toMatch(/connect-src|frame-src|https?:/);
    expect(sandboxFor('prototype')).toBe(INTERACTIVE_SANDBOX);
    for (const flags of [INTERACTIVE_SANDBOX, sandboxFor('document'), PRINT_SANDBOX.replace('allow-same-origin', '')]) expect(flags).not.toMatch(/same-origin|top-navigation|popups|forms/);
    expect(PRINT_SANDBOX).not.toContain('allow-scripts');
    const doc = renderDocument('prototype', 'p', '<button onclick="fetch(1)">x</button>');
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('<button'));
  });
  it('exports a spreadsheet as values, with formulas guarded in CSV', () => {
    const file = exportArtifact('sheet', 'S', JSON.stringify({ v: 1, rows: [['2', '=A1*3'], ['="=x"', '']] }), 'csv');
    expect(file?.data).toBe("2,6\r\n'=x,\r\n");
  });
  it('renders document HTML with refined typography, 550/600 headings, -0.015em tracking, and #f3f4f6 dividers', () => {
    const html = renderDocument('document', 'Brief', '# Brief\n\n| A | B |\n| - | - |\n| 1 | 2 |');
    expect(html).toContain('-apple-system');
    expect(html).toContain('font-weight:550');
    expect(html).toContain('letter-spacing:-0.015em');
    expect(html).toContain('#f3f4f6');
  });
});
