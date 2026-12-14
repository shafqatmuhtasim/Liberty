import { describe, expect, it } from 'vitest';
import { buildXlsx } from '@liberty/domain';
import type { Engine } from '@liberty/engine';
import type { Liber } from '@liberty/liber';
import { createServerApp } from '../app';
import { extractDocumentBuffer } from '../chat/extract';
import { imagesOf } from '../chat/input';

/** Builds a minimal store-only ZIP archive (method 0) for testing real DOCX parsing. */
function makeStoreZip(entries: readonly { readonly name: string; readonly data: string }[]): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.data, 'utf8');
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    locals.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function makeMinimalDocx(paragraph: string): Uint8Array {
  return makeStoreZip([
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: 'word/document.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p></w:body></w:document>`,
    },
  ]);
}

function makeMinimalPdf(text: string): Uint8Array {
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${text}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefPos)}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}

describe('imagesOf validation', () => {
  const onePxPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  it('accepts valid images and rejects unsupported mimes, malformed base64, or >4 images', () => {
    const valid = imagesOf([{ name: ' shot.png ', mime: 'image/png', data: onePxPng, size: 68, caption: '  UI  ' }]);
    expect(valid).toEqual([{ name: 'shot.png', mime: 'image/png', data: onePxPng, size: 68, caption: 'UI' }]);

    expect(() => imagesOf([{ name: 'x.svg', mime: 'image/svg+xml', data: onePxPng }])).toThrow(/PNG, JPEG, GIF or WebP/);
    expect(() => imagesOf([{ name: 'x.png', mime: 'image/png', data: 'not!base64' }])).toThrow(/valid base64/);
    expect(() =>
      imagesOf(Array.from({ length: 5 }, (_, i) => ({ name: `${String(i)}.png`, mime: 'image/png', data: onePxPng }))),
    ).toThrow(/at most 4/);
  });
});

describe('extractDocumentBuffer & POST /api/v1/chat/extract', () => {
  it('extracts text cleanly from real XLSX, DOCX, and PDF buffers', async () => {
    const xlsxBytes = buildXlsx(
      { v: 1, rows: [['Item', 'Cost'], ['Hosting', '120'], ['Search', '0']] },
      'Budget',
      false,
    );
    const xlsx = await extractDocumentBuffer(xlsxBytes, 'budget.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(xlsx.ok).toBe(true);
    if (xlsx.ok) {
      expect(xlsx.format).toBe('xlsx');
      expect(xlsx.detail).toBe('1 sheet');
      expect(xlsx.text).toContain('Hosting');
      expect(xlsx.text).toContain('120');
    }

    const docx = await extractDocumentBuffer(makeMinimalDocx('Quarterly onboarding checklist ready'), 'notes.docx', '');
    expect(docx).toEqual({
      ok: true,
      format: 'docx',
      text: 'Quarterly onboarding checklist ready',
      truncated: false,
    });

    const pdf = await extractDocumentBuffer(makeMinimalPdf('Hello Liberty PDF'), 'brief.pdf', 'application/pdf');
    expect(pdf.ok).toBe(true);
    if (pdf.ok) {
      expect(pdf.format).toBe('pdf');
      expect(pdf.detail).toBe('1 page');
      expect(pdf.text).toContain('Hello Liberty PDF');
    }
  });

  it('turns away legacy .doc/.xls and corrupted files cleanly', async () => {
    const oldDoc = await extractDocumentBuffer(Buffer.from('dummy'), 'legacy.doc', 'application/msword');
    expect(oldDoc).toMatchObject({ ok: false });
    if (!oldDoc.ok) expect(oldDoc.error).toContain('.docx');

    const corrupt = await extractDocumentBuffer(Buffer.from('not a real zip'), 'broken.docx', '');
    expect(corrupt).toMatchObject({ ok: false });
    if (!corrupt.ok) expect(corrupt.error).toContain('DOCX');
  });

  it('serves POST /api/v1/chat/extract cleanly', async () => {
    const stubEngine = {
      user: () => ({}),
      liber: () => ({}),
      proactiveDue: async () => [],
      lockdown: async () => ({ lock: { state: 'open' }, strictness: 'normal' }),
      digest: async () => ({ items: [] }),
    } as unknown as Engine;
    const stubLiber = {
      respond: async function* () {},
      quarantined: () => [],
    } as unknown as Liber;
    const app = createServerApp({ engine: stubEngine, liber: stubLiber });

    const docxBytes = makeMinimalDocx('Extracted via HTTP route');
    const res = await app.request('/api/v1/chat/extract?name=hello.docx', {
      method: 'POST',
      headers: { 'x-liberty-device': 'web-test', 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
      body: Buffer.from(docxBytes),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      format: 'docx',
      text: 'Extracted via HTTP route',
      truncated: false,
    });

    const emptyRes = await app.request('/api/v1/chat/extract?name=empty.pdf', {
      method: 'POST',
      headers: { 'x-liberty-device': 'web-test' },
      body: Buffer.alloc(0),
    });
    expect(emptyRes.status).toBe(400);
  });
});
