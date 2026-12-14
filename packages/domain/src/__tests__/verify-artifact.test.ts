import { describe, expect, it } from 'vitest';
import { verifyPureArtifact, serializeChart } from '../index';
import type { ProvenanceSource } from '../index';

const src = (n: number): ProvenanceSource => ({
  url: `https://example.com/page-${String(n)}`,
  title: `Page ${String(n)}`,
  observedAt: '2026-12-14T00:00:00Z',
  status: 'read',
});

describe('verifyPureArtifact', () => {
  it('accepts valid spreadsheets and catches #DIV/0!, #REF!, #NAME?, #CYCLE! with exact A1 locations', () => {
    const clean = JSON.stringify({ v: 1, rows: [['10', '2', '=A1/B1'], ['=SUM(A1:C1)', '', '']] });
    expect(verifyPureArtifact({ kind: 'sheet', body: clean })).toEqual({ ok: true });

    const broken = JSON.stringify({
      v: 1,
      rows: [
        ['10', '0', '=A1/B1', '=UNKNOWN(1)'],
        ['=Z999+1', '=B2', '=A2', 'ok'],
      ],
    });
    const out = verifyPureArtifact({ kind: 'sheet', body: broken });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.issues.some((i) => i.code === 'sheet_formula_error' && i.location === 'C1')).toBe(true);
      expect(out.issues.some((i) => i.code === 'sheet_formula_error' && i.location === 'D1')).toBe(true);
      expect(out.issues.some((i) => i.code === 'sheet_formula_error' && i.location === 'A2')).toBe(true);
      expect(out.issues.some((i) => i.code === 'sheet_cycle' && i.location === 'B2')).toBe(true);
    }
  });

  it('validates chart and table schemas cleanly', () => {
    const okChart = serializeChart({
      v: 1,
      type: 'bar',
      title: 'MRR',
      yLabel: 'USD',
      categories: ['Jan', 'Feb'],
      series: [{ name: 'Actual', values: [100, 200] }],
    });
    expect(verifyPureArtifact({ kind: 'chart', body: okChart })).toEqual({ ok: true });

    const badChart = verifyPureArtifact({ kind: 'chart', body: '{"v":1,"type":"bar","categories":[],"series":[]}' });
    expect(badChart.ok).toBe(false);
    if (!badChart.ok) expect(badChart.issues[0]?.code).toBe('chart_schema');

    expect(verifyPureArtifact({ kind: 'table', body: 'col1,col2\n1,2\n' })).toEqual({ ok: true });
    const emptyTable = verifyPureArtifact({ kind: 'table', body: '   \n  ' });
    expect(emptyTable.ok).toBe(false);
    if (!emptyTable.ok) expect(emptyTable.issues[0]?.code).toBe('table_schema');
  });

  it('rejects external network and unbalanced <script> tags in prototypes', () => {
    expect(
      verifyPureArtifact({
        kind: 'prototype',
        body: '<!doctype html><html><body><div id="a"></div><script>a.textContent="ok"</script></body></html>',
      }),
    ).toEqual({ ok: true });

    const net = verifyPureArtifact({
      kind: 'prototype',
      body: '<html><script>fetch("https://evil.test")</script></html>',
    });
    expect(net.ok).toBe(false);
    if (!net.ok) expect(net.issues.some((i) => i.code === 'html_external_network')).toBe(true);

    const unclosed = verifyPureArtifact({
      kind: 'prototype',
      body: '<html><script>const x = 1;</html>',
    });
    expect(unclosed.ok).toBe(false);
    if (!unclosed.ok) expect(unclosed.issues.some((i) => i.code === 'html_structure')).toBe(true);
  });

  it('validates grounded vs ungrounded [n] citations on documents and slides when sources are attached', () => {
    const sources = [src(1), src(2)];
    expect(
      verifyPureArtifact({
        kind: 'document',
        body: '# Report\n\nFact one [1] and fact two [2].\n\n```ts\nconst x = arr[9];\n```\n\nInline `[8]` stays code.',
        sources,
      }),
    ).toEqual({ ok: true });

    const badDoc = verifyPureArtifact({
      kind: 'slides',
      body: '# Slide\n\nClaim [1] vs hallucinated [3].',
      sources,
    });
    expect(badDoc.ok).toBe(false);
    if (!badDoc.ok) {
      expect(badDoc.issues).toEqual([
        expect.objectContaining({ code: 'ungrounded_citation', location: '[3]' }),
      ]);
    }
  });
});
