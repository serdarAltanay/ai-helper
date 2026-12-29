// Sohbet ekleri (görsel/belge), görsel destekli model seçimi, mesaj düzenleme/silme, belge bağlamı, dosya dönüştürme ve
// görsel üretimi (sahte sd-cli ile). Gerçek model gerekmez.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChatMessage, Conversation, EkBilgisi, GorselUretimDurumu, SecilebilirModel } from '@yonga/protocol';
import { extractDocument, formatExtracted } from '@yonga/documents';
import { startMockLlm, type MockLlm } from '../dev/mock-llm.ts';
import { pngYaz, sseOlaylari, startGateway, waitFor, type TestGateway } from './yardimci.ts';
import { GorselUretici } from '../src/gorsel-uretim.ts';

const BURASI = path.dirname(fileURLToPath(import.meta.url));

let gorselli: MockLlm; // router: mock-model görsel görür
let gorselsiz: MockLlm; // tek model: görsel yok
let gw: TestGateway;
let idGorselli: number;
let idGorselsiz: number;

const sohbetIstekleri = (m: MockLlm) => m.istekler.filter((r) => r.yol === '/v1/chat/completions').map((r) => r.govde!);

async function yukle(ad: string, veri: Buffer | string, sohbet?: string): Promise<{ status: number; json: EkBilgisi & { error?: string } }> {
  const res = await fetch(`${gw.url}/api/ekler?ad=${encodeURIComponent(ad)}${sohbet ? `&sohbet=${sohbet}` : ''}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: typeof veri === 'string' ? Buffer.from(veri, 'utf8') : veri,
  });
  return { status: res.status, json: (await res.json()) as EkBilgisi & { error?: string } };
}

async function yeniSohbet(profileId = 'sohbet'): Promise<string> {
  const r = await gw.admin<{ id: string }>('POST', '/api/conversations', { profileId });
  assert.equal(r.status, 201);
  return r.json.id;
}

async function gonder(sohbet: string, govde: Record<string, unknown>, yol = 'messages'): Promise<{ status: number; olaylar: Record<string, unknown>[]; metin: string }> {
  const res = await fetch(`${gw.url}/api/conversations/${sohbet}/${yol}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(govde),
  });
  const metin = await res.text();
  return { status: res.status, olaylar: sseOlaylari(metin), metin };
}

async function sohbetiAl(id: string): Promise<Conversation> {
  return (await gw.admin<Conversation>('GET', `/api/conversations/${id}`)).json;
}

before(async () => {
  gorselli = await startMockLlm({ tokenDelayMs: 1, sessiz: true, mod: 'router', nCtx: 32768, gorsel: ['mock-model'] });
  gorselsiz = await startMockLlm({ tokenDelayMs: 1, sessiz: true, mod: 'tek', nCtx: 8192, gorsel: false });
  gw = await startGateway();
  idGorselsiz = await gw.addBackend('metin-modeli', `${gorselsiz.url}/v1`, { etiket: 'Metin modeli' });
  idGorselli = await gw.addBackend('gorsel-modeli', `${gorselli.url}/v1`, { etiket: 'Görsel model' });
  // sohbet/hızlı: görselsiz model önce; ajan: görselli (seçilebilir modellerde ikisi de var)
  await gw.setChain('sohbet', [idGorselsiz]);
  await gw.setChain('hizli', [idGorselsiz]);
  await gw.setChain('ajan', [idGorselli]);
  await gw.setChain('yuksek', [idGorselli]);
  await gw.setChain('derin', [idGorselli]);
  // Görsel bilgisi önbelleğe girsin
  await fetch(`${gw.url}/api/modeller`);
  await waitFor(
    async () => ((await (await fetch(`${gw.url}/api/modeller`)).json()) as SecilebilirModel[]).every((m) => m.gorsel !== null),
    5000,
    'görsel bilgisi',
  );
});

after(async () => {
  await gw?.close();
  await gorselli?.close();
  await gorselsiz?.close();
});

describe('ek yükleme', () => {
  test('görsel: türü ve boyutu okunur, dosya geri alınır; okunamayan biçimler anlaşılır hatayla reddedilir', async () => {
    const png = pngYaz(40, 30);
    const r = await yukle('kart.png', png);
    assert.equal(r.status, 201);
    assert.equal(r.json.tur, 'gorsel');
    assert.equal(r.json.mime, 'image/png');
    assert.deepEqual([r.json.genislik, r.json.yukseklik], [40, 30]);
    const geri = await fetch(`${gw.url}/api/ekler/${r.json.id}`);
    assert.equal(geri.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await geri.arrayBuffer()), png);

    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(20)]);
    const w = await yukle('foto.webp', webp);
    assert.equal(w.status, 415);
    assert.match(w.json.error!, /WebP.*tarayıcı PNG\/JPEG'e çevirir/);
    const doc = await yukle('eski.doc', Buffer.from('xxxx'));
    assert.equal(doc.status, 415);
    assert.match(doc.json.error!, /\.docx olarak kaydedip/);
    const bilinmeyen = await yukle('arsiv.7z', Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 1, 2]));
    assert.equal(bilinmeyen.status, 415);
    // gönderilmemiş ek silinebilir
    const sil = await fetch(`${gw.url}/api/ekler/${r.json.id}`, { method: 'DELETE' });
    assert.equal(sil.status, 200);
    assert.equal((await fetch(`${gw.url}/api/ekler/${r.json.id}`)).status, 404);
  });

  test('belgeler: CSV, XML, HTML, C++ ve DOCX okunur; modelin gördüğü metin alınabilir', async () => {
    const csv = await yukle('olcum.csv', 'zaman;sicaklik\n0;21.5\n1;22.0\n');
    assert.equal(csv.status, 201);
    assert.equal(csv.json.tur, 'belge');
    assert.equal(csv.json.mime, 'text/csv');
    const xml = await yukle('ayar.xml', '<?xml version="1.0"?><cihaz><uart hiz="115200"/></cihaz>');
    assert.equal(xml.json.mime, 'application/xml');
    const html = await yukle(
      'rapor.html',
      '<html><head><title>Rapor</title><script>alert(1)</script></head><body><h2>Sonuç</h2><table><tr><th>Pin</th><th>İşlev</th></tr><tr><td>PA9</td><td>TX</td></tr></table></body></html>',
    );
    assert.equal(html.status, 201);
    const metin = (await (await fetch(`${gw.url}/api/ekler/${html.json.id}/metin`)).json()) as { metin: string };
    assert.match(metin.metin, /## Sonuç/);
    assert.match(metin.metin, /\| PA9 \| TX \|/);
    assert.doesNotMatch(metin.metin, /alert/);
    const cpp = await yukle('surucu.cpp', 'int topla(int a, int b) { return a + b; }\n');
    assert.equal(cpp.json.tur, 'belge');
    assert.ok(cpp.json.karakter! > 10);
    // DOCX: /api/donustur ile üretip geri yükle (yazma + okuma)
    const docx = await fetch(`${gw.url}/api/donustur`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bicim: 'docx', icerik: '# Başlık\n\nUART **115200** baud.\n\n| A | B |\n|---|---|\n| 1 | 2 |', ad: 'not' }),
    });
    assert.equal(docx.status, 200);
    assert.match(docx.headers.get('content-disposition') ?? '', /not\.docx/);
    const d = await yukle('not.docx', Buffer.from(await docx.arrayBuffer()));
    assert.equal(d.status, 201);
    const dm = (await (await fetch(`${gw.url}/api/ekler/${d.json.id}/metin`)).json()) as { metin: string };
    assert.match(dm.metin, /UART \*\*115200\*\* baud|UART 115200 baud/);
  });

  test('dönüştürme: CSV ve Markdown tablosu Excel dosyasına yazılır', async () => {
    const csv = await fetch(`${gw.url}/api/donustur`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bicim: 'xlsx', kaynak: 'csv', icerik: 'ad,deger\n"a,b",12\nc,3.5\n', ad: 'veri' }),
    });
    assert.equal(csv.status, 200);
    const x = await extractDocument(Buffer.from(await csv.arrayBuffer()), 'veri.xlsx');
    const xm = formatExtracted(x);
    assert.match(xm, /\| a,b \| 12 \|/);
    const md = await fetch(`${gw.url}/api/donustur`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bicim: 'xlsx', icerik: 'Tablo:\n\n| Pin | İşlev |\n|---|---|\n| PA9 | TX |\n' }),
    });
    assert.equal(md.status, 200);
    const bos = await fetch(`${gw.url}/api/donustur`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bicim: 'xlsx', icerik: 'tablo yok' }),
    });
    assert.equal(bos.status, 400);
  });
});

describe('görselli mesaj', () => {
  test('seçili efor modeli görsel göremiyorsa görsel destekli model kullanılır ve kullanıcıya not düşülür', async () => {
    const modeller = (await (await fetch(`${gw.url}/api/modeller`)).json()) as SecilebilirModel[];
    assert.equal(modeller.find((m) => m.ad === 'gorsel-modeli')?.gorsel, true);
    assert.equal(modeller.find((m) => m.ad === 'metin-modeli')?.gorsel, false);

    const sohbet = await yeniSohbet();
    const ek = await yukle('devre.png', pngYaz(16, 16));
    const once = sohbetIstekleri(gorselli).length;
    const r = await gonder(sohbet, { content: 'Bu devrede ne var?', profileId: 'sohbet', ekler: [ek.json.id] });
    assert.equal(r.status, 200);
    assert.ok(r.olaylar.some((e) => e.type === 'not' && /görsel destekli model kullanılıyor: Görsel model/.test(String(e.message))));
    assert.ok(r.olaylar.some((e) => e.type === 'done'));
    const istek = sohbetIstekleri(gorselli).at(-1)!;
    assert.equal(sohbetIstekleri(gorselli).length, once + 1);
    const sonMesaj = (istek.messages as { role: string; content: string }[]).at(-1)!;
    // Mock içerik parçalarını metne indirger; görsel sayısı yanıtta görünür
    assert.match(String(sonMesaj.content), /Bu devrede ne var\?/);
    const metin = r.olaylar.filter((e) => e.type === 'delta').map((e) => e.text).join('');
    assert.match(metin, /\[1 görsel\]/);
    // Sohbet geri yüklenince ek mesajda görünür
    const c = await sohbetiAl(sohbet);
    const kullanici = c.messages.find((m) => m.role === 'user')!;
    assert.equal(kullanici.ekler.length, 1);
    assert.equal(kullanici.ekler[0]!.ad, 'devre.png');
    // Aynı ek ikinci kez gönderilemez
    const tekrar = await gonder(sohbet, { content: 'tekrar', ekler: [ek.json.id] });
    assert.equal(tekrar.status, 400);
  });

  test('hiçbir model görsel göremiyorsa anlaşılır hata; seçilen görselsiz modele görsel giderse sunucu düşmüş sayılmaz', async () => {
    await gw.admin('PATCH', `/api/admin/backends/${idGorselli}`, { enabled: false });
    try {
      const sohbet = await yeniSohbet();
      const ek = await yukle('foto.png', pngYaz(8, 8));
      const r = await gonder(sohbet, { content: 'Nedir?', profileId: 'sohbet', ekler: [ek.json.id] });
      assert.equal(r.status, 400);
      assert.match(r.metin, /hiçbiri görsel girdiyi desteklemiyor/);
    } finally {
      await gw.admin('PATCH', `/api/admin/backends/${idGorselli}`, { enabled: true });
    }
    // Görsel bilgisi bilinmeyen sunucu (eski llama-server) görsel reddederse: hata iletisi, sunucu "down" olmaz
    const bilinmeyen = await startMockLlm({ tokenDelayMs: 1, sessiz: true, mod: 'tek', gorsel: false, gorselBilgisiGizli: true });
    const id = await gw.addBackend('eski-sunucu', `${bilinmeyen.url}/v1`);
    try {
      await gw.setChain('hizli', [id]);
      await gw.admin('PATCH', `/api/admin/backends/${idGorselli}`, { enabled: false });
      const sohbet = await yeniSohbet('hizli');
      const ek = await yukle('foto2.png', pngYaz(8, 8));
      const r = await gonder(sohbet, { content: 'Nedir?', profileId: 'hizli', ekler: [ek.json.id] });
      assert.equal(r.status, 400);
      assert.match(r.metin, /görsel girdiyi desteklemiyor/);
      const be = (await gw.admin<{ id: number; status: string }[]>('GET', '/api/admin/backends')).json.find((b) => b.id === id)!;
      assert.notEqual(be.status, 'down', 'yetenek hatası sunucuyu düşmüş saydırmamalı');
      // Artık biliniyor: ikinci denemede istek sunucuya gitmeden reddedilir
      const n = bilinmeyen.istekler.filter((x) => x.yol === '/v1/chat/completions').length;
      const ek2 = await yukle('foto3.png', pngYaz(8, 8));
      assert.equal((await gonder(sohbet, { content: 'Yine?', profileId: 'hizli', ekler: [ek2.json.id] })).status, 400);
      assert.equal(bilinmeyen.istekler.filter((x) => x.yol === '/v1/chat/completions').length, n);
    } finally {
      await gw.admin('PATCH', `/api/admin/backends/${idGorselli}`, { enabled: true });
      await gw.setChain('hizli', [idGorselsiz]);
      await gw.admin('DELETE', `/api/admin/backends/${id}`);
      await bilinmeyen.close();
    }
  });
});

describe('mesaj düzenleme, yeniden üretme, silme', () => {
  test('düzenleme sonrakileri siler ve yeniden yanıtlar; yeniden üretme eski metni kullanır; silme soru-yanıt çiftini siler', async () => {
    const sohbet = await yeniSohbet();
    await gonder(sohbet, { content: 'Birinci soru', profileId: 'sohbet' });
    await gonder(sohbet, { content: 'İkinci soru', profileId: 'sohbet' });
    await gonder(sohbet, { content: 'Üçüncü soru', profileId: 'sohbet' });
    let c = await sohbetiAl(sohbet);
    assert.equal(c.messages.length, 6);
    assert.equal(c.title, 'Birinci soru');
    const ikinci = c.messages.find((m) => m.content === 'İkinci soru')!;

    // Düzenleme: ikinci soru değişir, üçüncü soru ve yanıtları silinir
    const d = await gonder(sohbet, { content: 'İkinci soru (düzeltilmiş)', profileId: 'sohbet', yerineGec: ikinci.id });
    assert.equal(d.status, 200);
    c = await sohbetiAl(sohbet);
    assert.deepEqual(
      c.messages.filter((m) => m.role === 'user').map((m) => m.content),
      ['Birinci soru', 'İkinci soru (düzeltilmiş)'],
    );
    assert.equal(c.messages.length, 4);
    const sonIstek = sohbetIstekleri(gorselsiz).at(-1)!;
    const icerikler = (sonIstek.messages as { role: string; content: string }[]).map((m) => m.content);
    assert.ok(!icerikler.some((x) => /Üçüncü soru/.test(x)), 'silinen mesaj modele gitmemeli');

    // Yeniden üretme: içerik verilmez, aynı soru yeniden yanıtlanır
    const yeniSoru = c.messages.find((m) => m.content === 'İkinci soru (düzeltilmiş)')!;
    const eskiYanit = c.messages.at(-1)!;
    const y = await gonder(sohbet, { yerineGec: yeniSoru.id, profileId: 'sohbet' });
    assert.equal(y.status, 200);
    c = await sohbetiAl(sohbet);
    assert.equal(c.messages.length, 4);
    assert.equal(c.messages.at(-2)!.content, 'İkinci soru (düzeltilmiş)');
    assert.notEqual(c.messages.at(-1)!.id, eskiYanit.id);

    // İlk soru düzenlenince başlık da değişir
    const ilk = c.messages[0]!;
    await gonder(sohbet, { content: 'Yeni ilk soru', profileId: 'sohbet', yerineGec: ilk.id });
    c = await sohbetiAl(sohbet);
    assert.equal(c.title, 'Yeni ilk soru');
    assert.equal(c.messages.length, 2);

    // Silme: soru + yanıt
    await gonder(sohbet, { content: 'Silinecek soru', profileId: 'sohbet' });
    c = await sohbetiAl(sohbet);
    const silinecek = c.messages.find((m) => m.content === 'Silinecek soru')!;
    const sil = await gw.admin<{ silinen: number[] }>('DELETE', `/api/conversations/${sohbet}/messages/${silinecek.id}`);
    assert.equal(sil.status, 200);
    assert.equal(sil.json.silinen.length, 2);
    c = await sohbetiAl(sohbet);
    assert.equal(c.messages.length, 2);
    assert.equal((await gw.admin('DELETE', `/api/conversations/${sohbet}/messages/999999`)).status, 404);
    // olmayan mesajı düzenleme
    assert.equal((await gonder(sohbet, { content: 'x', yerineGec: 999999 })).status, 404);
  });

  test('düzenlemede ekler korunur; mesaj silinince ekleri de silinir', async () => {
    const sohbet = await yeniSohbet();
    const belge = await yukle('notlar.txt', 'PA9 pini USART1_TX olarak kullanılır.');
    await gonder(sohbet, { content: 'PA9 ne için?', profileId: 'sohbet', ekler: [belge.json.id] });
    let c = await sohbetiAl(sohbet);
    const soru = c.messages[0]!;
    assert.equal(soru.ekler.length, 1);
    await gonder(sohbet, { content: 'PA9 hangi çevre birimi?', profileId: 'sohbet', yerineGec: soru.id });
    c = await sohbetiAl(sohbet);
    assert.equal(c.messages[0]!.ekler.length, 1, 'düzenlenen mesajın eki korunmalı');
    const sistem = (sohbetIstekleri(gorselsiz).at(-1)!.messages as { role: string; content: string }[])[0]!.content;
    assert.match(sistem, /<belge ad="notlar.txt">\nPA9 pini USART1_TX olarak kullanılır.\n<\/belge>/);
    await gw.admin('DELETE', `/api/conversations/${sohbet}/messages/${c.messages[0]!.id}`);
    assert.equal((await fetch(`${gw.url}/api/ekler/${belge.json.id}`)).status, 404);
  });
});

describe('belge bağlamı', () => {
  test('bağlama sığmayan belgeden soruyla ilgili bölümler verilir ve kullanıcıya not düşülür', async () => {
    // ~120 bölümlük uzun "kılavuz": yalnızca birinde CRC hesaplama anlatılıyor
    const bolumler: string[] = [];
    for (let i = 1; i <= 120; i++) {
      bolumler.push(`## Bölüm ${i}: Zamanlayıcı ${i}\n\n${`Zamanlayıcı ${i} genel amaçlı sayaçtır ve kesme üretebilir. `.repeat(30)}`);
    }
    bolumler[77] = `## Bölüm 78: CRC birimi\n\nCRC hesaplama birimi polinom 0x04C11DB7 kullanır. CRC_DR registeri 0x40023000 adresindedir. ${'Ek açıklama. '.repeat(100)}`;
    const ek = await yukle('kilavuz.md', `# Kılavuz\n\n${bolumler.join('\n\n')}`);
    assert.equal(ek.status, 201);
    assert.ok(ek.json.karakter! > 200_000);
    const sohbet = await yeniSohbet();
    const r = await gonder(sohbet, { content: 'CRC birimi hangi polinomu kullanıyor ve CRC_DR adresi nedir?', profileId: 'sohbet', ekler: [ek.json.id] });
    assert.equal(r.status, 200);
    assert.ok(r.olaylar.some((e) => e.type === 'not' && /kilavuz\.md.*sığmayacak kadar uzun/.test(String(e.message))));
    const sistem = (sohbetIstekleri(gorselsiz).at(-1)!.messages as { role: string; content: string }[])[0]!.content;
    assert.match(sistem, /kisaltildi="evet"/);
    assert.match(sistem, /0x04C11DB7/);
    assert.ok(sistem.length < 8192 * 3, `bağlama sığmalı (${sistem.length})`);
  });
});

describe('görsel üretimi', () => {
  const kayit = () => path.join(gw.dir, 'sahte-sd.json');

  test('kurulu değilse nedeni söylenir', async () => {
    const d = (await (await fetch(`${gw.url}/api/gorsel-uretim`)).json()) as GorselUretimDurumu;
    assert.equal(d.kullanilabilir, false);
    assert.match(d.neden ?? '', /kurulu değil/);
    const sohbet = await yeniSohbet();
    const r = await gonder(sohbet, { istem: 'kedi' }, 'gorsel');
    assert.equal(r.status, 503);
  });

  test('tarif istemine çevrilir, GPU dil modelinden boşaltılır, ilerleme akar, görsel ek olarak saklanır', async () => {
    const modelDir = path.join(gw.dir, 'gorsel-model');
    mkdirSync(modelDir, { recursive: true });
    for (const f of ['z.gguf', 'te.gguf', 'ae.safetensors']) writeFileSync(path.join(modelDir, f), 'x');
    mkdirSync(path.dirname(gw.gw.deps.cfg.gorselPlan), { recursive: true });
    writeFileSync(
      gw.gw.deps.cfg.gorselPlan,
      JSON.stringify({
        bicim: 1,
        gorsel: {
          modelId: 'sahte',
          modelAdi: 'Sahte Görsel',
          program: process.execPath,
          onArgumanlar: [path.join(BURASI, 'sahte-sd.mjs')],
          dosyalar: { model: path.join(modelDir, 'z.gguf'), metinKodlayici: path.join(modelDir, 'te.gguf'), vae: path.join(modelDir, 'ae.safetensors') },
          varsayilan: { adim: 4, cfg: 1 },
          gerekenVramMiB: 6000,
        },
      }),
    );
    process.env.SAHTE_SD_KAYIT = kayit();
    const d = (await (await fetch(`${gw.url}/api/gorsel-uretim`)).json()) as GorselUretimDurumu;
    assert.equal(d.kullanilabilir, true, d.neden ?? '');
    assert.equal(d.model, 'Sahte Görsel');

    const sohbet = await yeniSohbet();
    const once = gorselli.istekler.length;
    const r = await gonder(sohbet, { istem: 'Gün batımında deniz feneri', boyut: 'yatay' }, 'gorsel');
    assert.equal(r.status, 200, r.metin);
    const tipler = r.olaylar.map((e) => e.type);
    assert.equal(tipler[0], 'start');
    assert.ok(r.olaylar.some((e) => e.type === 'gorsel-ilerleme' && e.asama === 'istem'));
    assert.ok(r.olaylar.some((e) => e.type === 'gorsel-ilerleme' && e.asama === 'uretim' && e.adim === 4 && e.toplam === 4));
    const g = r.olaylar.find((e) => e.type === 'gorsel') as { ek: EkBilgisi; istem: string } | undefined;
    assert.ok(g, r.metin);
    assert.equal(g.ek.uretilen, true);
    assert.equal(g.ek.genislik, 19); // sahte program 1216/64
    // İstem dil modelinden geldi (mock yanıtı), sahte programa o verildi
    const k = JSON.parse(readFileSync(kayit(), 'utf8')) as { args: string[]; prompt: string };
    assert.match(k.prompt, /mock-llm/);
    assert.equal(g.istem, k.prompt);
    assert.deepEqual(k.args.slice(k.args.indexOf('-W'), k.args.indexOf('-W') + 4), ['-W', '1216', '-H', '832']);
    assert.ok(k.args.includes('--offload-to-cpu'));
    assert.equal(k.args[k.args.indexOf('--backend') + 1], 'Vulkan1', 'ayrık GPU seçilmeli');
    // GPU boş bellek bilinmiyor (nvidia-smi yok): yerel router'daki model boşaltılıp sonra yeniden yüklenir
    const yeni = gorselli.istekler.slice(once);
    assert.ok(yeni.some((x) => x.yol === '/models/unload' && x.govde?.model === 'mock-model'));
    await waitFor(() => gorselli.istekler.slice(once).some((x) => x.yol === '/models/load' && x.govde?.model === 'mock-model'), 3000, 'model yeniden yüklenmedi');
    // Ek indirilebilir, sohbette asistan mesajının eki
    const png = await fetch(`${gw.url}/api/ekler/${g.ek.id}`);
    assert.equal(png.headers.get('content-type'), 'image/png');
    const c = await sohbetiAl(sohbet);
    const asistan = c.messages.find((m) => m.role === 'assistant') as ChatMessage;
    assert.equal(asistan.ekler[0]?.id, g.ek.id);
    assert.match(asistan.content, /Görsel oluşturuldu — 1216×832, 4 adım/);
    const kullanici = c.messages.find((m) => m.role === 'user') as ChatMessage;
    assert.deepEqual(kullanici.gorselIstegi, { boyut: 'yatay', iyilestir: true });

    // Yeniden üretme: aynı ayarlar, iyileştirmesiz istek tarifin kendisini kullanır
    const y = await gonder(sohbet, { yerineGec: kullanici.id, iyilestir: false }, 'gorsel');
    assert.equal(y.status, 200);
    const k2 = JSON.parse(readFileSync(kayit(), 'utf8')) as { prompt: string; args: string[] };
    assert.equal(k2.prompt, 'Gün batımında deniz feneri');
    assert.ok(k2.args.includes('1216'));
    const c2 = await sohbetiAl(sohbet);
    assert.equal(c2.messages.length, 2);
    assert.equal((await fetch(`${gw.url}/api/ekler/${g.ek.id}`)).status, 404, 'eski görsel silinmeli');
  });

  test('motor klasörü: denetleyici vermezse kurulum düzeninden (motor\\aktif) bulunur', () => {
    const kok = path.join(gw.dir, 'kurulum-kok');
    const sunucu = path.join(kok, 'sunucu');
    const plan = path.join(sunucu, 'motor', 'plan.json');
    const md = path.join(kok, 'modeller', 'z');
    mkdirSync(md, { recursive: true });
    for (const f of ['z.gguf', 'te.gguf', 'ae.safetensors']) writeFileSync(path.join(md, f), 'x');
    mkdirSync(path.dirname(plan), { recursive: true });
    writeFileSync(
      plan,
      JSON.stringify({
        bicim: 1,
        gorsel: {
          modelId: 'z',
          modelAdi: 'Z',
          program: '${motor}\\gorsel\\sd-cli.exe',
          dosyalar: { model: path.join(md, 'z.gguf'), metinKodlayici: path.join(md, 'te.gguf'), vae: path.join(md, 'ae.safetensors') },
          varsayilan: { adim: 8, cfg: 1 },
          gerekenVramMiB: 6500,
        },
      }),
    );
    const yeni = () => new GorselUretici({ ...gw.gw.deps.cfg, motorDir: '', supervisorDir: sunucu, gorselPlan: plan }, gw.gw.deps.registry);
    // Motor kurulu değil: sd-cli bulunamaz
    assert.match(yeni().durum().neden ?? '', /bulunamadı: sd-cli\.exe/);
    // motor\aktif → motor\<sürüm>\gorsel\sd-cli.exe
    mkdirSync(path.join(kok, 'motor', '13007.124.1278', 'gorsel'), { recursive: true });
    writeFileSync(path.join(kok, 'motor', '13007.124.1278', 'gorsel', 'sd-cli.exe'), 'x');
    writeFileSync(path.join(kok, 'motor', 'aktif'), '13007.124.1278\r\n');
    const d = yeni().durum();
    assert.equal(d.kullanilabilir, true, d.neden ?? '');
    // Denetleyicinin verdiği klasör önce gelir
    const verilen = new GorselUretici({ ...gw.gw.deps.cfg, motorDir: path.join(kok, 'baska'), supervisorDir: sunucu, gorselPlan: plan }, gw.gw.deps.registry);
    assert.match(verilen.durum().neden ?? '', /bulunamadı: sd-cli\.exe/);
  });

  test('GPU belleği yetmezse anlaşılır hata', async () => {
    const sohbet = await yeniSohbet();
    const r = await gonder(sohbet, { istem: '[bellek] dev bir görsel', iyilestir: false }, 'gorsel');
    assert.equal(r.status, 200);
    const hata = r.olaylar.find((e) => e.type === 'error');
    assert.match(String(hata?.message), /GPU belleği yetmedi/);
    const c = await sohbetiAl(sohbet);
    assert.equal(c.messages.at(-1)!.incomplete, true);
  });
});

describe('/v1: görsel içeren istek (ajan)', () => {
  const gorselMesaji = [
    { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${pngYaz(8, 8).toString('base64')}` } }, { type: 'text', text: 'bu nedir' }] },
  ];
  // Sahte sunucu görseli kayda metin olarak geçirir ve yanıtında sayısını yazar; görsel okumayan sahte model görselde 500 döner.
  const yanitMetni = async (r: Response) =>
    (sseOlaylari(await r.text()) as { choices?: { delta?: { content?: string } }[] }[]).map((o) => o.choices?.[0]?.delta?.content ?? '').join('');
  const iste = (url: string, messages: unknown, headers: Record<string, string> = {}) =>
    fetch(`${url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ model: 'sohbet', messages, stream: true }),
    });

  test('görseli okuyabilen modele yönlendirilir (elle seçilen model göremese de); görselsiz istek yerinde kalır', async () => {
    const basliklar: Record<string, string>[] = [{}, { 'x-yonga-model': 'metin-modeli' }];
    for (const h of basliklar) {
      const once = [sohbetIstekleri(gorselli).length, sohbetIstekleri(gorselsiz).length];
      const r = await iste(gw.url, gorselMesaji, h);
      assert.equal(r.status, 200);
      assert.match(await yanitMetni(r), /1 görsel/);
      assert.deepEqual([sohbetIstekleri(gorselli).length, sohbetIstekleri(gorselsiz).length], [once[0]! + 1, once[1]!]);
    }
    const once = sohbetIstekleri(gorselsiz).length;
    await (await iste(gw.url, [{ role: 'user', content: 'merhaba' }])).text();
    assert.equal(sohbetIstekleri(gorselsiz).length, once + 1);
  });

  test('görsel okuyan model yoksa istek düşmez: görselin yerine not konur', async () => {
    const g2 = await startGateway();
    try {
      const id = await g2.addBackend('yalniz-metin', `${gorselsiz.url}/v1`);
      await g2.setChain('sohbet', [id]);
      const r = await iste(g2.url, gorselMesaji);
      assert.equal(r.status, 200, await r.text());
      const son = JSON.stringify(sohbetIstekleri(gorselsiz).at(-1));
      assert.match(son, /Görsel verilemedi/);
      assert.match(son, /bu nedir/);
    } finally {
      await g2.close();
    }
  });
});
