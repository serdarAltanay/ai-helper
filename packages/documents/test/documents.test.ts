import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkDocument,
  DocError,
  extractDocument,
  formatExtracted,
  kindOf,
  markdownToDocx,
  readDocx,
  readPdf,
  readXlsx,
  writeZip,
  ZipReader,
  type Extracted,
} from '../src/index.ts';
import { makePdf, xlsxParts } from './helpers.ts';

test('zip: yazılan arşiv okunur (deflate + store, UTF-8 adlar)', () => {
  const big = 'tekrar '.repeat(500);
  const zip = writeZip([
    { name: 'a.txt', data: big },
    { name: 'klasör/ş.bin', data: Buffer.from([1, 2, 3]) },
  ]);
  const r = new ZipReader(zip);
  assert.equal(r.text('a.txt'), big);
  assert.deepEqual([...r.read('klasör/ş.bin')!], [1, 2, 3]);
  assert.equal(r.read('yok'), null);
  assert.throws(() => new ZipReader(Buffer.from('zip değil')), /ZIP/);
});

test('docx: Markdown → DOCX → metin; başlık, liste, tablo, kod ve tanımlayıcılar korunur', () => {
  const md = [
    '# UART Sürücüsü',
    '',
    'USART_CR1 içindeki **UE** biti *etkinleştirme* içindir; `HAL_UART_Init()` çağrılır.',
    '',
    '## Adımlar',
    '',
    '1. Saati aç',
    '2. Baud hızını ayarla',
    '   - BRR = fck / baud',
    '3. UE=1',
    '',
    '- madde A',
    '- madde B',
    '',
    '| Bit | Ad | Açıklama |',
    '|---|---|---|',
    '| 13 | UE | USART etkin \\| kapalı |',
    '| 3 | TE | Verici |',
    '',
    '```c',
    'USART2->CR1 |= USART_CR1_UE;',
    '  // girinti korunur',
    '```',
    '',
    'Kaynak: [RM0090](https://example.invalid/rm0090.pdf)',
  ].join('\n');
  const buf = markdownToDocx(md, { title: 'Test Belgesi' });
  const zip = new ZipReader(buf);
  assert.ok(zip.has('word/document.xml') && zip.has('word/numbering.xml') && zip.has('[Content_Types].xml'));
  assert.match(zip.text('word/_rels/document.xml.rels')!, /TargetMode="External"/);

  const doc = readDocx(buf);
  const text = doc.parts[0]!.text;
  assert.equal(doc.title, 'Test Belgesi');
  assert.match(text, /^# Test Belgesi/m);
  assert.match(text, /^# UART Sürücüsü$/m);
  assert.match(text, /^## Adımlar$/m);
  assert.match(text, /USART_CR1 içindeki UE biti etkinleştirme içindir; HAL_UART_Init\(\) çağrılır\./);
  assert.match(text, /^1\. Saati aç\n2\. Baud hızını ayarla\n {2}- BRR = fck \/ baud\n3\. UE=1$/m);
  assert.match(text, /^- madde A\n- madde B$/m);
  assert.match(text, /^\| Bit \| Ad \| Açıklama \|$/m);
  assert.match(text, /^\| 13 \| UE \| USART etkin \\\| kapalı \|$/m);
  assert.match(text, /USART2->CR1 \|= USART_CR1_UE;\n {2}\/\/ girinti korunur/);
  assert.match(text, /Kaynak: RM0090/);
});

test('xlsx: sayfalar Markdown tablosuna çevrilir; boş satır/sütun atlanır', () => {
  const doc = readXlsx(writeZip(xlsxParts()));
  assert.equal(doc.parts.length, 1, 'boş sayfa atlanır');
  const t = doc.parts[0]!.text;
  assert.match(t, /^## Registerlar/);
  assert.match(t, /\| Ad \| Adres \| Açıklama \|/);
  assert.match(t, /\| USART_CR1 \| 0x4001100C \| UE \\\| TE & RE \|/);
  assert.match(t, /\| BRR \| 8 \| DOĞRU \|/);
});

test('pdf: satırlar, tekrarlayan alt bilgi, yer imlerinden başlık ve sayfa aralığı', async () => {
  const footer = (n: number) => ['', '', `RM0090 Rev 19   ${n}/5`];
  const buf = makePdf(
    [
      { lines: ['Reference manual', 'STM32F405/415', ...footer(1)] },
      { lines: ['28 Universal synchronous asynchronous receiver', 'The USART offers a flexible means.', ...footer(2)] },
      { lines: ['28.6 USART registers', '28.6.4 Control register 1 (USART_CR1)', 'Bit 13 UE: USART enable', ...footer(3)] },
      { lines: ['Bit 3 TE: Transmitter enable', ...footer(4)] },
      { lines: ['29 Serial peripheral interface', 'SPI text', ...footer(5)] },
    ],
    [
      { title: 'Reference manual', page: 1 },
      {
        title: '28 Universal synchronous asynchronous receiver',
        page: 2,
        children: [{ title: '28.6 USART registers', page: 3, children: [{ title: '28.6.4 Control register 1 (USART_CR1)', page: 3 }] }],
      },
      { title: '29 Serial peripheral interface', page: 5 },
    ],
  );
  const doc = await readPdf(buf);
  assert.equal(doc.pages, 5);
  assert.equal(doc.parts.length, 5);
  const all = formatExtracted(doc);
  assert.doesNotMatch(all, /RM0090 Rev 19/, 'tekrarlayan alt bilgi atılır');
  assert.match(doc.parts[1]!.text, /^# 28 Universal synchronous asynchronous receiver$/m);
  assert.match(doc.parts[2]!.text, /^## 28\.6 USART registers$/m);
  assert.match(doc.parts[2]!.text, /^### 28\.6\.4 Control register 1 \(USART_CR1\)$/m);
  assert.deepEqual(doc.parts[3]!.headingPath, ['28 Universal synchronous asynchronous receiver', '28.6 USART registers', '28.6.4 Control register 1 (USART_CR1)']);
  assert.match(all, /\[Sayfa 4 · 28 Universal .* › 28\.6\.4 Control register 1 \(USART_CR1\)\]\nBit 3 TE/);

  const part = await readPdf(buf, { from: 3, to: 4 });
  assert.deepEqual(
    part.parts.map((p) => p.page),
    [3, 4],
  );

  const chunks = chunkDocument(doc, { target: 120, min: 10 });
  const te = chunks.find((c) => c.text.includes('Bit 3 TE'))!;
  assert.match(te.heading, /28\.6\.4 Control register 1/);
  assert.equal(te.pageTo, 4);
});

test('pdf: büyük yazı başlık sayılır (yer imi yoksa); taranmış sayfa uyarısı', async () => {
  const doc = await readPdf(makePdf([{ big: 'Pin Configuration', lines: ['PA2 USART2_TX', 'PA3 USART2_RX'] }, { lines: [] }]));
  assert.match(doc.parts[0]!.text, /^## Pin Configuration$/m);
  assert.match(doc.warnings.join(' '), /1 sayfada metin yok/);
});

test('parçalama: başlık sınırı, bölüm yolu, uzun tablo başlığı tekrar edilir', () => {
  const rows = Array.from({ length: 60 }, (_, i) => `| R${i} | 0x${(0x40011000 + i * 4).toString(16)} | açıklama ${i} |`);
  const doc: Extracted = {
    kind: 'md',
    title: null,
    pages: null,
    warnings: [],
    parts: [
      {
        page: null,
        text: [
          '# Sürücü',
          'Giriş paragrafı. '.repeat(30),
          '## Registerlar',
          '| Ad | Adres | Not |',
          '|---|---|---|',
          ...rows,
          '## Kesmeler',
          'Kesme açıklaması.',
        ].join('\n'),
      },
    ],
  };
  const chunks = chunkDocument(doc, { target: 600, max: 900, min: 100 });
  assert.equal(chunks[0]!.heading, 'Sürücü');
  const tableChunks = chunks.filter((c) => c.heading === 'Sürücü › Registerlar');
  assert.ok(tableChunks.length >= 3, 'uzun tablo bölünür');
  for (const c of tableChunks) assert.match(c.text, /^\| Ad \| Adres \| Not \|\n\|---\|---\|---\|/);
  assert.ok(chunks.every((c) => c.text.length <= 900));
  assert.equal(chunks[chunks.length - 1]!.heading, 'Sürücü › Kesmeler');
  assert.deepEqual(
    chunks.map((c) => c.seq),
    chunks.map((_, i) => i),
  );
});

test('extractDocument: tür tespiti, eski biçim ve metin dosyası', async () => {
  assert.equal(kindOf('a.PDF'), 'pdf');
  assert.equal(kindOf('uart.c'), 'txt');
  assert.equal(kindOf('resim.png'), null);
  await assert.rejects(extractDocument(Buffer.from('x'), 'eski.doc'), DocError);
  await assert.rejects(extractDocument(Buffer.from('x'), 'a.pdf'), /PDF değil/);
  const md = await extractDocument(Buffer.from('﻿# Başlık\r\nmetin', 'utf8'), 'not.md');
  assert.equal(md.title, 'Başlık');
  assert.equal(md.parts[0]!.text, '# Başlık\nmetin');
});
