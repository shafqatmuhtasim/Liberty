import { expect, it } from 'vitest';
import { exportArtifact, parseCsv, parseSlides, renderDocument, toCsv, validateBody } from '../artifacts';

it('exports documents without interpreting embedded markup', () => {
  expect(exportArtifact('document','Note','# Summary','md')?.data).toContain('Summary');
  expect(renderDocument('document','Note','<script>bad()</script>')).not.toContain('<script>bad()');
});
it('round-trips CSV, guards formulas and produces a worksheet', () => {
  const rows = [['Name','Value'],['A, B','42'],...['=','+','-','@'].map(prefix=>[prefix+'test','1'])];
  const body = toCsv(rows);
  expect(parseCsv(body)).toEqual(rows);
  const csv = String(exportArtifact('table','Costs',body,'csv')?.data);
  for (const prefix of ['=','+','-','@']) expect(csv).toContain(`'${prefix}test`);
  const bytes = exportArtifact('table','Costs',body,'xlsx')!.data as Uint8Array;
  expect(Array.from(bytes.subarray(0,4))).toEqual([80,75,3,4]);
  expect(new TextDecoder().decode(bytes)).toContain('<worksheet');
});
it('keeps formulas in JSON, values in CSV and rejects cycles', () => {
  const body = JSON.stringify({v:1,rows:[['Item','Qty','Price','Cost'],['A','2','3','=B2*C2'],['','','','=SUM(D2:D2)']]});
  expect(validateBody('sheet',body).ok).toBe(true);
  expect(String(exportArtifact('sheet','Costs',body,'csv')?.data).match(/,6/g)).toHaveLength(2);
  expect(exportArtifact('sheet','Costs',body,'json')?.data).toContain('=B2*C2');
  expect(exportArtifact('sheet','Costs',body,'xlsx')?.data).toBeInstanceOf(Uint8Array);
  expect(validateBody('sheet',JSON.stringify({v:1,rows:[['=B1','=A1']]})).ok).toBe(false);
});
it('separates speaker notes from rendered slides', () => {
  const body = '# One\n---\n# Two\nNote: private';
  expect(parseSlides(body)).toMatchObject([{}, {notes:'private'}]);
  expect(renderDocument('slides','Deck',body)).toContain('Two');
});
it.each(['bar','line','pie'])('escapes %s SVG and handles gaps', type => {
  const body = JSON.stringify({v:1,type,title:'<script>',yLabel:'',categories:['<script>','b'],series:[{name:'Test',values:[2,null]}]});
  const svg = String(exportArtifact('chart','<script>',body,'svg')?.data);
  expect(svg).toContain('<svg');
  expect(svg).not.toMatch(/<script>|NaN/);
});
it('allows an offline calculator but refuses network and storage APIs', () => {
  const calculator = `<html><body><input id="fee" type="number" value="20"><select id="currency"><option>USD</option><option>GBP</option></select><output id="price"></output><script>function update(){price.value=currency.value+' '+(500+12*Number(fee.value))}fee.oninput=currency.onchange=update;update()</script></body></html>`;
  expect(validateBody('prototype',calculator).ok).toBe(true);
  expect(renderDocument('prototype','Pricing',calculator)).toContain("default-src 'none'");
  for (const code of ['<script src="outside.js">','fetch(','XMLHttpRequest','localStorage']) expect(validateBody('prototype',code).ok).toBe(false);
});
