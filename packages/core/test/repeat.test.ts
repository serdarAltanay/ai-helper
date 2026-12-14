// Tekrar döngüsü algılayıcının birim testleri: gerçek döngüler yakalanır, meşru tekrarlar (kod, ayraç, tablo) yakalanmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RepeatDetector, type RepeatHit } from '../src/repeat.ts';

/** Metni modelin akışı gibi küçük parçalar hâlinde verir; ilk bulguyu ve o ana kadar verilen uzunluğu döndürür. */
function feed(text: string, size = 7, d = new RepeatDetector()): { hit: RepeatHit | null; at: number } {
  for (let i = 0; i < text.length; i += size) {
    const hit = d.push(text.slice(i, i + size));
    if (hit) return { hit, at: Math.min(text.length, i + size) };
  }
  return { hit: null, at: text.length };
}

/** Tekrarsız, okunur sözde metin (sabit tohumlu). */
function prose(chars: number, seed = 7): string {
  const words = ['derleme', 'kesme', 'tampon', 'saat', 'register', 'sürücü', 'bayrak', 'okunur', 'yazılır', 'zamanlayıcı', 'DMA', 'kanal', 'çevre', 'birimi', 've', 'ile', 'için', 'önce', 'sonra', 'değer', 'adres', 'maske', 'bit', 'hata', 'durum', 'test', 'dosya', 'satır', 'fonksiyon', 'çağrı', 'yığın', 'bellek'];
  let x = seed;
  let s = '';
  while (s.length < chars) {
    x = (x * 1103515245 + 12345) % 2147483648;
    s += words[(x >>> 16) % words.length] + ((x >>> 8) % 11 === 0 ? '. ' : ' ');
  }
  return s.slice(0, chars);
}

const count = (s: string, sub: string) => s.split(sub).length - 1;

test('kısa ifade döngüsü yakalanır; döngüden önceki metin ve bir tekrar tutulur', () => {
  const prefix = 'Derleme başarılı. Şimdi testlerdeki karşılaştırmaya bakıyorum: ';
  const unit = '`tests[i]` yerine ';
  const text = prefix + unit.repeat(300);
  const { hit, at } = feed(text);
  assert.ok(hit, 'döngü bulunmalı');
  assert.equal(hit.period, unit.length);
  assert.ok(hit.repeats >= 80);
  assert.ok(at <= prefix.length + 1500 + 200 + unit.length, `erken yakalanmalı (${at})`);
  const kept = text.slice(0, hit.keep);
  assert.ok(kept.startsWith(prefix.slice(0, -2)), 'döngüden önceki metin korunur');
  assert.equal(count(kept, '`tests[i]` yerine'), 1, 'yalnızca bir tekrar kalır');
  assert.match(hit.sample, /tests\[i\]/);
});

test('uzun paragraf döngüsü (yüzlerce karakterlik periyot) yakalanır', () => {
  const para = prose(420, 3) + '\n\n';
  const text = prose(900, 11) + '\n\n' + para.repeat(8);
  const { hit } = feed(text, 23);
  assert.ok(hit);
  assert.equal(hit.period, para.length);
  assert.ok(hit.repeats >= 4);
  assert.ok(hit.keep >= 900 && hit.keep <= 900 + 2 + para.length);
});

test('boşluk/yeni satır döngüsü yakalanır', () => {
  const { hit } = feed('Sonuç:' + '\n'.repeat(4000));
  assert.ok(hit);
  assert.equal(hit.period, 1);
});

test('meşru tekrarlar döngü sayılmaz: kod, ayraçlar, küçük tablo, üç kez yinelenen paragraf', () => {
  // Benzer ama aynı olmayan kod satırları
  let code = 'const char* toString(Status s) {\n  switch (s) {\n';
  for (let i = 0; i < 120; i++) code += `    case Status::Durum${i}: return "Durum${i}";\n`;
  code += '  }\n  return "?";\n}\n';
  assert.equal(feed(code).hit, null, 'kod');

  // Ayraçlar ve başlıklar
  let doc = '';
  for (let i = 0; i < 12; i++) doc += `${'='.repeat(60)}\n## Bölüm ${i}\n${prose(200, i + 1)}\n`;
  assert.equal(feed(doc).hit, null, 'ayraçlı belge');

  // Kısa sıfır tablosu (1500 karakterin altında)
  assert.equal(feed(`static const uint8_t tablo[100] = { ${'0x00, '.repeat(100)}};\n` + prose(3000)).hit, null, 'küçük tablo');

  // Uzun periyot ama yalnızca 3 tekrar (en az 4 gerekir)
  const para = prose(600, 5) + '\n';
  assert.equal(feed(prose(500, 9) + para.repeat(3) + prose(2000, 13)).hit, null, 'üç tekrar');

  // Uzun, tekrarsız metin
  assert.equal(feed(prose(40_000)).hit, null, 'düz metin');
});

test('pencere kayar: uzun metnin sonunda başlayan döngünün konumu tüm akışa göre verilir', () => {
  const head = prose(30_000, 21);
  const unit = 'Bunu bir kez daha kontrol edeyim. ';
  const { hit } = feed(head + unit.repeat(120), 50);
  assert.ok(hit);
  assert.equal(hit.period, unit.length);
  assert.ok(hit.keep > 30_000 && hit.keep <= 30_000 + unit.length + 1, `keep=${hit.keep}`);
});
