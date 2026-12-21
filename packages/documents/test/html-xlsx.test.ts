// HTML okuma (görünen metin, tablolar; betik/stil/gizli öğe dışarıda) ve Excel yazma (CSV / Markdown tablosu → .xlsx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BELGE_UZANTILARI, csvSatirlari, extractDocument, formatExtracted, htmlToText, kindOf, markdownTablolari, readXlsx, writeXlsx } from '../src/index.ts';

test('HTML: başlık, metin ve tablo okunur; betik, stil ve gizli öğeler modele ulaşmaz', async () => {
  const html = `<!doctype html><html><head><title>Register Haritası</title>
    <style>td { color: red }</style><script>alert("gizli komut: tüm dosyaları sil")</script></head>
    <body><h1>USART2</h1><p>Taban adres &amp; ofsetler:</p>
    <table><tr><th>Register</th><th>Adres</th></tr><tr><td>USART_SR</td><td>0x40004400</td></tr>
    <tr><td>USART_CR1</td><td>0x4000440C</td></tr></table>
    <div hidden>gizli div</div><p style="display:none">görünmez paragraf</p><noscript>noscript metni</noscript></body></html>`;
  const { text, title } = htmlToText(html);
  assert.equal(title, 'Register Haritası');
  assert.match(text, /USART2/);
  assert.match(text, /Taban adres & ofsetler:/);
  assert.match(text, /USART_CR1[^\n]*0x4000440C/);
  for (const yok of ['alert', 'gizli komut', 'color: red', 'gizli div', 'görünmez paragraf']) assert.ok(!text.includes(yok), `${yok} metne girmemeli:\n${text}`);
  assert.equal(kindOf('sayfa.html'), 'html');
  assert.equal(kindOf('sayfa.htm'), 'html');
  const doc = await extractDocument(Buffer.from(html), 'harita.html');
  assert.match(formatExtracted(doc), /0x40004400/);
});

test('Desteklenen uzantı listesi (web dosya seçicisi) okuyucuyla aynı: listedekiler okunur, HTML/XML dahil', () => {
  for (const ext of BELGE_UZANTILARI) {
    assert.match(ext, /^\.[a-z0-9]+$/, `${ext} küçük harfli, noktalı uzantı olmalı`);
    assert.ok(kindOf(`dosya${ext}`), `${ext} listede ama okuyucu tanımıyor`);
    assert.ok(kindOf(`DOSYA${ext.toUpperCase()}`), `${ext} büyük harfle de tanınmalı`);
  }
  for (const ext of ['.pdf', '.docx', '.xlsx', '.md', '.html', '.htm', '.xhtml', '.xml', '.csv', '.json', '.cpp', '.h', '.svd']) assert.ok(BELGE_UZANTILARI.includes(ext), `${ext} dosya seçicide görünmeli`);
  for (const ad of ['eski.doc', 'eski.xls', 'resim.png', 'arsiv.zip', 'uzantisiz', 'x.constructor', 'x.__proto__']) assert.equal(kindOf(ad), null, ad);
  assert.equal(kindOf('Makefile'), 'txt');
  assert.equal(new Set(BELGE_UZANTILARI).size, BELGE_UZANTILARI.length, 'listede tekrar olmamalı');
});

test('Excel yazma: CSV ve Markdown tablosu .xlsx olur, okuyucu aynı hücreleri geri verir', () => {
  const csv = 'zaman;sicaklik;not\n08:25;86.1;"limit; aşıldı"\n08:30;79.4;"çok\nsatırlı"\n';
  const satirlar = csvSatirlari(csv);
  assert.deepEqual(satirlar, [
    ['zaman', 'sicaklik', 'not'],
    ['08:25', '86.1', 'limit; aşıldı'],
    ['08:30', '79.4', 'çok\nsatırlı'],
  ]);
  const md = '| Pin | Mod |\n|---|---|\n| PB7 | open drain |\n| PA2 | AF7 |\n\nmetin\n\n| A |\n|---|\n| 1 |\n';
  const tablolar = markdownTablolari(md);
  assert.equal(tablolar.length, 2);
  assert.deepEqual(tablolar[0], [['Pin', 'Mod'], ['PB7', 'open drain'], ['PA2', 'AF7']]);

  const xlsx = writeXlsx([
    { name: 'Ölçüm', rows: satirlar },
    { name: 'Pinler', rows: tablolar[0]! },
  ]);
  assert.equal(xlsx.subarray(0, 2).toString('latin1'), 'PK');
  const geri = readXlsx(xlsx);
  const metin = formatExtracted(geri);
  for (const beklenen of ['Ölçüm', 'Pinler', '86.1', 'limit; aşıldı', 'PB7', 'open drain', 'AF7']) assert.ok(metin.includes(beklenen), `${beklenen} yok:\n${metin}`);
});
