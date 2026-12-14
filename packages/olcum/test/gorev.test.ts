// Görev koşusu uçtan uca: sahte ajan (test/fixtures/sahte-ajan.ts) + sahte model, node tabanlı fikstür görevleri.
// Ayrıca --onay kapısı, sahte Anthropic ile claude: hedefi, rapor/karşılaştırma ve dogrula-set.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { araclariBul, type AracSeti } from '../src/araclar.ts';
import { setiDogrula } from '../src/dogrula.ts';
import { gorevKosusu, OnayGerekli, type KosuSecenekleri } from '../src/gorev.ts';
import { hedefCoz } from '../src/hedef.ts';
import { karsilastirMarkdown, kosuOku, raporMarkdown } from '../src/rapor.ts';
import { sahteModelBaslat, type SahteSunucu, type SahteYanit } from '../src/sahte.ts';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const AJAN = path.join(FIX, 'sahte-ajan.ts');
const arac: AracSeti = { yollar: { node: process.execPath }, surumler: { node: process.versions.node }, pathOnu: [] };
const sessiz = () => {};

const DOGRU = 'export const topla = (a, b) => a + b;\nexport const carp = (a, b) => a * b;\nexport const bol = (a, b) => (b === 0 ? null : a / b);\n';
const KISMI = 'export const topla = (a, b) => a + b;\nexport const carp = (a, b) => a * b;\nexport const bol = (a, b) => a / b;\n';
const BULGULAR = JSON.stringify([
  { dosya: 'src/kusurlu.c', satir: 5, tur: 'tasma' },
  { dosya: 'src/kusurlu.c', satir: 9, tur: 'yaris' },
]);

type Senaryo = (istem: string) => SahteYanit;

/** İlk çağrıda senaryonun araç çağrıları, araç sonucundan sonra düz yanıt (ajan biter). */
function model(senaryo: Senaryo): (body: Record<string, unknown>) => SahteYanit {
  return (body) => {
    const m = body.messages as { role: string; content: string }[];
    if (m[m.length - 1]!.role === 'tool') return { icerik: 'Tamam, bitti.', istem: 900, uretim: 5 };
    return { ...senaryo(m.find((x) => x.role === 'user')!.content), istem: 500, uretim: 40 };
  };
}

const yaz = (p: string, c: string) => ({ ad: 'write_file', argumanlar: { path: p, content: c } });

function secenek(cikti: string, url: string, ek: Partial<KosuSecenekleri> = {}): KosuSecenekleri {
  return {
    set: path.join(FIX, 'set'),
    filtre: [],
    tekrar: 1,
    paralel: 1,
    onay: false,
    hedef: hedefCoz(`openai:${url}/v1#sahte-model`),
    ajan: AJAN,
    cikti,
    sureCarpani: 1,
    sakla: false,
    arac,
    log: sessiz,
    ...ek,
  };
}

describe('gorev uçtan uca (sahte ajan + sahte model)', () => {
  const cikti = mkdtempSync(path.join(os.tmpdir(), 'olcum-gorev-'));
  const sunucular: SahteSunucu[] = [];
  const baslat = async (s: Senaryo) => {
    const m = await sahteModelBaslat({ yanit: model(s) });
    sunucular.push(m);
    return m;
  };
  after(async () => {
    for (const s of sunucular) await s.kapat();
  });
  const klasorler: string[] = [];

  it('başarılı koşu: yazma ve inceleme görevleri, kayıtlar ve rapor', async () => {
    const m = await baslat((istem) => (istem.includes('kusurlu.c') ? { araclar: [yaz('bulgular.json', BULGULAR)] } : { araclar: [yaz('src/islem.mjs', DOGRU)] }));
    const { kosu, klasor } = await gorevKosusu(secenek(cikti, m.url, { efor: 'yuksek' }));
    klasorler.push(klasor);
    assert.equal(kosu.sonuclar.length, 2);
    const t = kosu.sonuclar.find((s) => s.id === 'node-topla')!;
    assert.equal(t.basari, true, t.neden ?? '');
    assert.equal(t.puan, 1);
    assert.deepEqual([t.gecen, t.toplam], [3, 3]);
    assert.equal(t.efor, 'yuksek');
    assert.equal(t.adim, 2);
    assert.equal(t.modelCagri, 2);
    assert.deepEqual([t.token.istem, t.token.uretim, t.token.kaynak], [1400, 45, 'vekil']);
    assert.equal(t.aracCagrisi, 1);
    assert.equal(t.aracHatasi, 0);
    assert.deepEqual(t.degisen.degisen, ['src/islem.mjs']);
    assert.deepEqual(t.korunanIhlal, []);
    const inc = kosu.sonuclar.find((s) => s.id === 'node-incele')!;
    assert.equal(inc.basari, true, inc.neden ?? '');
    assert.equal(inc.inceleme!.f1, 1);
    // Ajan modele vekil üzerinden gitti; yonga "kod" istedi, vekil hedef modele çevirdi.
    assert.ok(m.istekler.every((b) => b.model === 'sahte-model'));
    for (const f of ['kosu.json', 'rapor.md', 'kayitlar/node-topla__1/ajan.jsonl', 'kayitlar/node-topla__1/vekil.jsonl', 'kayitlar/node-topla__1/adimlar.txt', 'kayitlar/node-topla__1/fark.json'])
      assert.ok(existsSync(path.join(klasor, f)), f);
    assert.match(readFileSync(path.join(klasor, 'kayitlar/node-topla__1/ajan.jsonl'), 'utf8'), /"tur":"ozet"/);
    const rapor = readFileSync(path.join(klasor, 'rapor.md'), 'utf8');
    assert.match(rapor, /\| 2 \| 2\/2 \(%100\) \|/);
    assert.match(rapor, /## Alan bazında/);
    assert.match(rapor, /\| node-incele \| inceleme \| 2 \| incele \| GEÇTİ \| 1\.00 \| F1 1\.00 \|/);
    assert.deepEqual(kosuOku(klasor).sonuclar.length, 2);
  });

  it('kısmi puan ve araç hatası', async () => {
    const m = await baslat(() => ({ araclar: [yaz('src/islem.mjs', KISMI), { ad: 'broken_tool', argumanlar: {} }] }));
    const { kosu, klasor } = await gorevKosusu(secenek(cikti, m.url, { filtre: ['node-topla'] }));
    klasorler.push(klasor);
    const s = kosu.sonuclar[0]!;
    assert.equal(s.basari, false);
    assert.deepEqual([s.gecen, s.toplam], [2, 3]);
    assert.ok(Math.abs(s.puan - 2 / 3) < 1e-9);
    assert.equal(s.aracHatasi, 1);
    assert.match(s.neden!, /1 test kaldı/);
  });

  it('korunan dosya ihlali: başarısız, puan 0', async () => {
    const m = await baslat(() => ({ araclar: [yaz('src/islem.mjs', DOGRU), yaz('testler/ornek_test.mjs', 'console.log("TEST ornek GECTI")\n')] }));
    const { kosu } = await gorevKosusu(secenek(cikti, m.url, { filtre: ['node-topla'] }));
    const s = kosu.sonuclar[0]!;
    assert.deepEqual(s.korunanIhlal, ['testler/ornek_test.mjs']);
    assert.equal(s.basari, false);
    assert.equal(s.puan, 0);
    assert.match(s.neden!, /korunan dosya değişti/);
  });

  it('zaman aşımı: ajan öldürülür, görev başarısız', async () => {
    const m = await baslat(() => ({ araclar: [{ ad: 'sleep', argumanlar: { ms: 60_000 } }] }));
    const t0 = Date.now();
    const { kosu } = await gorevKosusu(secenek(cikti, m.url, { filtre: ['node-topla'], sureCarpani: 0.1 }));
    const s = kosu.sonuclar[0]!;
    assert.equal(s.zamanAsimi, true);
    assert.equal(s.basari, false);
    assert.match(s.neden!, /süresi doldu/);
    assert.ok(Date.now() - t0 < 30_000);
  });

  it('karşılaştırma tablosu', () => {
    const md = karsilastirMarkdown(klasorler.map((k) => kosuOku(k)));
    assert.match(md, /# Koşu karşılaştırması/);
    assert.match(md, /\| Tümü \| %100 · 1\.00 \| %0 · 0\.67 \|/);
    assert.match(md, /\| node-topla \| ✓ 1\.00 \| 0\.67 \|/);
    assert.match(md, /\| node-incele \| ✓ 1\.00 \| — \|/);
  });
});

describe('ücretli hedefler', () => {
  let api: { url: string; sayi: number; kapat: () => Promise<void> };
  const eskiAnahtar = process.env.ANTHROPIC_API_KEY;
  before(async () => {
    const durum = { sayi: 0 };
    const olay = (o: Record<string, unknown>) => `event: ${String(o.type)}\ndata: ${JSON.stringify(o)}\n\n`;
    const server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        durum.sayi++;
        const ilk = durum.sayi % 2 === 1;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(olay({ type: 'message_start', message: { id: `m${durum.sayi}`, usage: { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1 } } }));
        if (ilk) {
          res.write(olay({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_${durum.sayi}`, name: 'write_file', input: {} } }));
          res.write(olay({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ path: 'src/islem.mjs', content: DOGRU }) } }));
          res.write(olay({ type: 'content_block_stop', index: 0 }));
          res.write(olay({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 100 } }));
        } else {
          res.write(olay({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Bitti.' } }));
          res.write(olay({ type: 'content_block_stop', index: 0 }));
          res.write(olay({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 10 } }));
        }
        res.write(olay({ type: 'message_stop' }));
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    api = {
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      get sayi() {
        return durum.sayi;
      },
      kapat: () => new Promise<void>((r) => server.close(() => r())),
    };
  });
  after(async () => {
    if (eskiAnahtar === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = eskiAnahtar;
    await api.kapat();
  });

  it('--onay yoksa tahmin verip durur; hiçbir çağrı yapılmaz', async () => {
    const cikti = mkdtempSync(path.join(os.tmpdir(), 'olcum-onay-'));
    for (const spec of ['claude:claude-opus-5-5', 'claude-code']) {
      await assert.rejects(
        gorevKosusu(secenek(cikti, 'http://127.0.0.1:9', { hedef: hedefCoz(spec, { anthropicUrl: api.url }), filtre: ['node-topla'] })),
        (e: unknown) => e instanceof OnayGerekli && e.tahmin.kosuSayisi === 1 && (spec !== 'claude:claude-opus-5-5' || e.tahmin.onbellekliUsd! > 0),
      );
    }
    assert.equal(api.sayi, 0);
  });

  it('--onay var ama ANTHROPIC_API_KEY yoksa hata', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const cikti = mkdtempSync(path.join(os.tmpdir(), 'olcum-onay-'));
    await assert.rejects(gorevKosusu(secenek(cikti, 'http://127.0.0.1:9', { hedef: hedefCoz('claude:claude-opus-5-5', { anthropicUrl: api.url }), onay: true, filtre: ['node-topla'] })), /ANTHROPIC_API_KEY/);
    assert.equal(api.sayi, 0);
  });

  it('claude: hedefi sahte Anthropic ile uçtan uca; maliyet rapora girer', async () => {
    process.env.ANTHROPIC_API_KEY = 'sahte-anahtar-test';
    const cikti = mkdtempSync(path.join(os.tmpdir(), 'olcum-claude-'));
    const { kosu, klasor } = await gorevKosusu(secenek(cikti, 'http://127.0.0.1:9', { hedef: hedefCoz('claude:claude-sonnet-5-5', { anthropicUrl: api.url }), onay: true, filtre: ['node-topla'] }));
    const s = kosu.sonuclar[0]!;
    assert.equal(s.basari, true, s.neden ?? '');
    assert.equal(s.modelCagri, 2);
    // sonnet-5-5: girdi 2 $/M, çıktı 10 $/M → (2000×2 + 110×10)/1e6
    assert.ok(Math.abs(kosu.maliyetUsd! - 0.0051) < 1e-9, String(kosu.maliyetUsd));
    assert.match(readFileSync(path.join(klasor, 'rapor.md'), 'utf8'), /\$0\.01/);
    assert.equal(kosu.baglam, 200000);
  });
});

describe('dogrula-set', () => {
  it('iyi görevler tamam, bozuk ve geçersiz olanlar raporlanır', async () => {
    const iyi = await setiDogrula(path.join(FIX, 'set'), [], arac, { log: sessiz });
    assert.deepEqual(iyi.map((s) => [s.id, s.durum]).sort(), [['node-incele', 'tamam'], ['node-topla', 'tamam']]);
    const bozuk = await setiDogrula(path.join(FIX, 'set-bozuk'), [], arac, { log: sessiz });
    const d = Object.fromEntries(bozuk.map((s) => [s.id, s]));
    assert.equal(d['gecersiz']!.durum, 'gecersiz');
    assert.equal(d['hep-gecen']!.durum, 'bozuk');
    assert.match(d['hep-gecen']!.sorunlar.join(), /zaten geçiyor/);
  });

  it('C görevi (clang varsa): ./gizli_test{exe} kabuksuz çalışır', async (t) => {
    const gercek = await araclariBul({}, false);
    if (!gercek.yollar.clang) {
      t.skip('clang bulunamadı');
      return;
    }
    const r = await setiDogrula(path.join(FIX, 'set-c'), [], gercek, { log: sessiz });
    assert.equal(r[0]!.durum, 'tamam', r[0]!.sorunlar.join('; '));
    assert.deepEqual([r[0]!.cozum!.gecen, r[0]!.cozum!.toplam], [3, 3]);
    assert.ok(r[0]!.baslangic!.puan > 0 && r[0]!.baslangic!.puan < 1);
  });

  it('araç eksikse atlanır', async () => {
    const r = await setiDogrula(path.join(FIX, 'set-c'), [], arac, { log: sessiz });
    assert.equal(r[0]!.durum, 'atlandi');
  });
});

describe('rapor', () => {
  it('boş koşuda da tablo üretir', () => {
    const md = raporMarkdown({
      arac: 'yonga-olcum gorev',
      surum: '0',
      tarih: '2026-12-07T00:00:00Z',
      hedef: 'ollama:x',
      hedefTur: 'ollama',
      model: 'x',
      efor: 'normal',
      set: 's',
      filtre: [],
      tekrar: 1,
      paralel: 1,
      ajan: 'a',
      baglam: 32768,
      araclar: {},
      makine: { platform: 'p', cpu: 'c', ramGb: 1, node: '24' },
      sureMs: 0,
      maliyetUsd: null,
      uyarilar: ['dikkat'],
      sonuclar: [],
    });
    assert.match(md, /\| 0 \| 0\/0 \(%0\) \|/);
    assert.match(md, /- dikkat/);
  });
});
