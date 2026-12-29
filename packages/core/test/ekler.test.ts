// Mesaj ekleri ve @ anmaları: bağlam kurma, sınırlar, görseller, kısaltma, oturumun yeniden yüklenmesi.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AgentEvent } from '@yonga/protocol';
import { anmalar, baglamHazirla, dosyaAra, ekiProjeyeAl, guvenliAd, projeDosyalari } from '../src/ekler.ts';
import { ekKimligi, gorselSec, pruneCandidates, toWire, type HistItem } from '../src/context.ts';
import { PathGuard } from '../src/paths.ts';
import { AgentSession, DEFAULT_AGENT_CONFIG } from '../src/session.ts';
import { deleteSessionFiles, sessionInfoFromDisk } from '../src/store.ts';
import type { DocsHooks } from '../src/tools.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'yonga-ek-'));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function proje(): string {
  const root = mkdtempSync(path.join(dir, 'p-'));
  mkdirSync(path.join(root, 'src'));
  mkdirSync(path.join(root, 'node_modules'));
  writeFileSync(path.join(root, 'src', 'uart.c'), Array.from({ length: 50 }, (_, i) => `satir ${i + 1}`).join('\n') + '\n');
  writeFileSync(path.join(root, 'src', 'uart.h'), '#pragma once\n');
  writeFileSync(path.join(root, 'yeni dosya.txt'), 'boşluklu\n');
  writeFileSync(path.join(root, 'node_modules', 'uart.js'), 'x');
  writeFileSync(path.join(root, 'sema.png'), PNG);
  writeFileSync(path.join(root, 'data.pdf'), '%PDF-1.4 sahte');
  return root;
}

const docs = (sayfa: number, karakter: number): DocsHooks => ({
  read: async (_abs: string, r: { from?: number; to?: number }) => {
    const from = r.from ?? 1;
    const to = Math.min(r.to ?? sayfa, sayfa);
    let text = '';
    for (let i = from; i <= to; i++) text += `${text ? '\n\n' : ''}[Sayfa ${i}]\n${'a'.repeat(karakter)}`;
    return { text, kind: 'pdf', pages: sayfa, warnings: [] };
  },
}) as unknown as DocsHooks;

const kur = (root: string, text: string, dosyalar: string[] = [], over: Partial<Parameters<typeof baglamHazirla>[0]> = {}) =>
  baglamHazirla({ guard: new PathGuard(root), text, dosyalar, readState: new Map(), butce: 50_000, gorselEngeli: async () => null, ...over });

test('@ anmaları: yalnızca projede var olan yollar; noktalama, tırnak, satır aralığı, kod bloğu', () => {
  const root = proje();
  const g = new PathGuard(root);
  const yollar = (t: string) => anmalar(t, g).map((a) => g.rel(a.abs) + (a.aralik ? `#${a.aralik.join('-')}` : ''));
  assert.deepEqual(yollar('@src/uart.c, ve (@src/uart.h). dosyalarına bak'), ['src/uart.c', 'src/uart.h']);
  assert.deepEqual(yollar("@src/uart.c'deki hata"), ['src/uart.c']);
  assert.deepEqual(yollar('@"yeni dosya.txt" ve @src\\uart.c#L10-L20 ve @src/uart.c#7'), ['yeni dosya.txt', 'src/uart.c#10-20', 'src/uart.c#7-7']);
  assert.deepEqual(yollar('@src/ altındaki'), ['src']);
  assert.deepEqual(yollar('@param x, @brief, a@src/uart.c, @yok.c, @../ @C:/Windows/win.ini'), []);
  assert.deepEqual(yollar('```\n@src/uart.c\n```'), []);
  assert.deepEqual(yollar('@src/uart.c @src/uart.c'), ['src/uart.c'], 'aynı dosya bir kez');
});

test('bağlam: dosya, satır aralığı, klasör, belge ve görsel; bütçe aşılınca kesilir ve devamı söylenir', async () => {
  const root = proje();
  const okunan = new Map<string, number>();
  const r = await kur(root, '@src/uart.c#3-4 @src/ @data.pdf', ['src/uart.h', 'sema.png'], { docs: docs(3, 10), readState: okunan });
  assert.deepEqual(
    r.ekler.map((e) => [e.tur, e.yol, e.kapsam ?? null, e.anma ?? false]),
    [
      ['dosya', 'src/uart.h', null, false],
      ['gorsel', 'sema.png', null, false],
      ['dosya', 'src/uart.c', 'satır 3-4 / 50', true],
      ['klasor', 'src/', '2 dosya', true],
      ['belge', 'data.pdf', null, true],
    ],
  );
  assert.match(r.metin, /^ {5}3\tsatir 3\n {5}4\tsatir 4$/m);
  assert.match(r.metin, /src\/uart\.c\nsrc\/uart\.h/);
  assert.match(r.metin, /\[Sayfa 3\]/);
  assert.equal(okunan.size, 2, 'verilen metin dosyaları okunmuş sayılır');

  const uzun = await kur(root, '', ['data.pdf'], { docs: docs(400, 1000), butce: 20_000 });
  assert.match(uzun.ekler[0]!.uyari ?? '', /toplam 400/);
  assert.match(uzun.metin, /devamı için read_document ile pages="\d+-\d+"/);
  assert.ok(uzun.metin.length < 21_000);

  writeFileSync(path.join(root, 'buyuk.c'), 'x'.repeat(99).concat('\n').repeat(2000));
  const kes = await kur(root, '@buyuk.c', [], { butce: 5000 });
  const m = /offset=(\d+)/.exec(kes.metin);
  assert.ok(m, 'devam satırı söylenir');
  assert.equal(kes.ekler[0]!.kapsam, `satır 1-${Number(m[1]) - 1} / 2000`);
});

test('okunamayan ek mesajı düşürmez: ikili dosya, proje dışı, görsel engeli', async () => {
  const root = proje();
  writeFileSync(path.join(root, 'fw.bin'), Buffer.from([0, 1, 2, 0, 255, 0, 3]));
  const r = await kur(root, '', ['fw.bin', '../disari.txt', 'sema.png'], { gorselEngeli: async () => 'model görsel okuyamıyor' });
  assert.equal(r.ekler.length, 3);
  for (const e of r.ekler) assert.match(e.uyari ?? '', /^verilemedi: /, e.yol);
  assert.match(r.metin, /model görsel okuyamıyor/);
});

test('@ önerileri: ad, yol ve harf sırası; bağımlılık klasörleri çıkmaz; klasör içi', async () => {
  const root = proje();
  const l = await projeDosyalari(root);
  assert.ok(!l.some((e) => e.yol.startsWith('node_modules')));
  assert.deepEqual(dosyaAra(l, 'uart').map((e) => e.yol), ['src/uart.c', 'src/uart.h']);
  assert.deepEqual(dosyaAra(l, 'src/').map((e) => e.yol), ['src/uart.c', 'src/uart.h']);
  assert.equal(dosyaAra(l, 'SEMA')[0]?.yol, 'sema.png');
  assert.equal(dosyaAra(l, 'uth')[0]?.yol, 'src/uart.h');
  assert.deepEqual(dosyaAra(l, 'yokboyle'), []);
});

test('ek projeye alınırken adı güvenli ve benzersiz olur', () => {
  const root = proje();
  assert.equal(guvenliAd('..\\..\\a:b?.pdf'), 'a_b_.pdf');
  assert.equal(guvenliAd('CON.txt'), '_CON.txt');
  assert.equal(guvenliAd('...'), 'dosya');
  const k = path.join(dir, 'dis.txt');
  writeFileSync(k, 'dış');
  assert.equal(ekiProjeyeAl(root, 'ekler/x', k, 'not.txt'), '.yonga/ekler/x/not.txt');
  assert.equal(ekiProjeyeAl(root, 'ekler/x', k, 'not.txt', true), '.yonga/ekler/x/not-2.txt');
  assert.equal(existsSync(k), false, 'taşındı');
});

test('kısaltma: eski turun ek içeriği düşer, bu turunki kalır; görseller en yeniden sayılır', () => {
  const u = (turn: number, y: string): HistItem => ({ turn, msg: { role: 'user', content: `İÇERİK${turn} soru`, gorseller: [y] }, kisa: `KISA${turn} soru` });
  const items = [u(1, 'a.png'), { turn: 1, msg: { role: 'assistant' as const, content: 'yanıt' } }, u(2, 'b.png')];
  assert.deepEqual(pruneCandidates(items, new Set(), Infinity, 0), [ekKimligi(1)]);
  const sec = gorselSec(items, 4);
  const w = toWire(items, new Set([ekKimligi(1)]), 2, false, sec);
  assert.match(w[0]!.content!, /KISA1 soru/);
  assert.equal(w[0]!.gorseller, undefined);
  assert.equal(w[2]!.content, 'İÇERİK2 soru');
  assert.deepEqual(w[2]!.gorseller, ['b.png']);
  assert.deepEqual([...gorselSec(items, 1)], ['2:b.png']);
  assert.deepEqual([...gorselSec(items, 4, 2)], ['2:b.png']);
  assert.ok(toWire(items, new Set(), 2, false).every((m) => !m.gorseller), 'verilmezse hiçbiri gitmez');
});

test('oturum: ek ve @ içeriği modele gider, kaydedilir, yeniden yüklenince aynı kalır; silinince kopyalar da silinir', async () => {
  const root = proje();
  let gorsel: boolean | null = true;
  const istekler: { messages: { role: string; content: unknown }[] }[] = [];
  const srv = createServer((req, res) => {
    let b = '';
    req.on('data', (d: Buffer) => (b += d.toString()));
    req.on('end', () => {
      if (req.url === '/api/modeller') {
        res.setHeader('content-type', 'application/json');
        return void res.end(JSON.stringify([{ ad: 'ana', etiket: 'Ana', eforlar: ['hizli', 'normal', 'yuksek', 'derin'], durum: 'ok', baglam: 32768, gorsel }]));
      }
      if (req.url !== '/v1/chat/completions') return void res.writeHead(404).end();
      istekler.push(JSON.parse(b) as (typeof istekler)[number]);
      res.setHeader('content-type', 'text/event-stream');
      res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Tamam.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const cfg = { ...DEFAULT_AGENT_CONFIG, server: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` };
    const olaylar: AgentEvent[] = [];
    const host = { emit: (e: AgentEvent) => void olaylar.push(e), askPermission: async () => ({ decision: 'hayir' as const }) };
    const s = AgentSession.create(root, 'sor', cfg, host);
    const dis = path.join(dir, 'dis.png');
    writeFileSync(dis, PNG);
    writeFileSync(path.join(root, 'uzun.c'), 'int uzun_dosya;\n'.repeat(1500));
    const ek = ekiProjeyeAl(root, `ekler/${s.id}`, dis, 'dış görsel.png');
    await s.send('@uzun.c ile görseli karşılaştır', [ek]);

    const son = istekler.at(-1)!.messages.at(-1)!;
    const parcalar = son.content as { type: string; text?: string; image_url?: { url: string } }[];
    assert.equal(parcalar[0]!.type, 'image_url');
    assert.equal(parcalar[0]!.image_url!.url, `data:image/png;base64,${PNG.toString('base64')}`);
    assert.match(parcalar[1]!.text!, /int uzun_dosya;/);
    assert.ok(parcalar[1]!.text!.endsWith('@uzun.c ile görseli karşılaştır'), 'soru en sonda');

    // Büyük içerik ayrı olayda: oturum listesinin başlığı yine okunur
    assert.equal(sessionInfoFromDisk(root, s.id)?.title, '@uzun.c ile görseli karşılaştır');
    const kayit = readFileSync(path.join(root, '.yonga', 'sessions', `${s.id}.jsonl`), 'utf8');
    assert.ok(kayit.length > 20_000);

    // Dosya değişse de yeniden yüklenen oturum aynı içeriği verir
    writeFileSync(path.join(root, 'uzun.c'), 'değişti\n');
    const s2 = AgentSession.load(root, s.id, cfg, host);
    await s2.send('devam et');
    const ilk = istekler.at(-1)!.messages[1]!.content as typeof parcalar;
    assert.equal(ilk[0]!.type, 'image_url', 'görsel sonraki turda da verilir');
    assert.match(ilk[1]!.text!, /int uzun_dosya;/);

    // Kurulu model görsel okuyamıyorsa: görsel gitmez, nedeni yazılır, tur yine tamamlanır
    gorsel = false;
    await s2.send('@sema.png nedir');
    const g = JSON.stringify(istekler.at(-1)!.messages);
    assert.ok(!g.includes('image_url'));
    assert.match(g, /görsel okuyamıyor/);
    assert.equal(olaylar.findLast((e) => e.t === 'turn_end')?.t, 'turn_end');
    assert.ok(!olaylar.some((e) => e.t === 'error'));

    deleteSessionFiles(root, s.id);
    assert.equal(existsSync(path.join(root, ek)), false);
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
});
