// "hiz" komutu sahte sunucuya karşı: llama.cpp kipi (/props, /tokenize, timings) ve düz OpenAI uyumlu uç.
// Ayrıca ortam ayrıştırıcıları (pil durumu, nvidia-smi CSV) ve CLI çıkış kodları.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli.ts';
import { hizMarkdown, hizOlc, type HizSonucu } from '../src/hiz.ts';
import { sahteModelBaslat, type SahteSunucu } from '../src/sahte.ts';
import { gpuOzetle, gpuSatirlariniAyristir, pilDurumuKaynak } from '../src/sistem.ts';

const KAYNAK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

describe('hiz (sahte sunucu)', () => {
  const sunucular: SahteSunucu[] = [];
  after(async () => {
    for (const s of sunucular) await s.kapat();
  });
  const temel = (hedef: string, cikti: string) => ({
    hedef,
    model: 'sahte',
    baglamlar: [1024, 4096],
    eszamanli: [1, 2],
    tekrar: 2,
    uretim: 32,
    cikti,
    kaynak: [KAYNAK],
    zamanAsimiMs: 30_000,
    log: () => {},
  });

  it('llama.cpp kipi: /tokenize ile istem boyu, timings, eşzamanlı verim, dosyalar', async () => {
    const s = await sahteModelBaslat({ llama: true, parcaGecikmeMs: 1 });
    sunucular.push(s);
    const cikti = mkdtempSync(path.join(os.tmpdir(), 'olcum-hiz-'));
    const { sonuc, jsonDosyasi, mdDosyasi } = await hizOlc(temel(s.url, cikti));
    assert.equal(sonuc.sunucu.tur, 'llama.cpp');
    assert.equal(sonuc.sunucu.bilgi.n_ctx, 65536);
    assert.equal(sonuc.ayarlar.tokenSayimi, 'llama.cpp /tokenize');
    assert.equal(sonuc.sonuclar.length, 4);
    for (const h of sonuc.sonuclar) {
      assert.equal(h.hata, null);
      assert.equal(h.tekrarlar.length, 2);
      assert.equal(h.tekrarlar[0]!.istekler.length, h.eszamanli);
      // İstem boyu hedefe yakın: bağlam − üretim − pay; sahte sunucu 4 karakter = 1 token sayar.
      const hedef = h.baglam - 32 - 64;
      assert.ok(Math.abs(h.istemToken! - hedef) / hedef < 0.15, `${h.baglam}: istem ${h.istemToken} ≉ ${hedef}`);
      assert.ok(h.ortanca.uretimHizi! > 0);
      assert.ok(h.ortanca.llamaUretimHizi! > 0);
      assert.ok(h.ortanca.toplamVerim! > 0);
    }
    // Her istek farklı önekle başlar (sunucu istem önbelleği tekrarları ucuzlatmasın).
    const sistemler = s.istekler.map((b) => (b.messages as { content: string }[])[0]!.content.slice(0, 80));
    assert.equal(new Set(sistemler).size, sistemler.length);
    assert.ok(s.istekler.every((b) => b.model === 'sahte' && b.stream === true));
    assert.ok(existsSync(jsonDosyasi) && existsSync(mdDosyasi));
    const j = JSON.parse(readFileSync(jsonDosyasi, 'utf8')) as HizSonucu;
    assert.ok(j.ortam.gucBaslangic, 'güç durumu kaydedildi');
    const md = readFileSync(mdDosyasi, 'utf8');
    assert.match(md, /\| 1K \| \d+ \| 1 \|/);
    assert.match(md, /\| 4K \| \d+ \| 2 \|/);
    assert.match(md, /- Güç: /);
    assert.match(md, /\*\*Adil kıyas:\*\*/);
    assert.ok(!sonuc.uyarilar.some((x) => x.includes('yuva')), 'sahte sunucu 4 yuva bildirir; 2 eşzamanlı için uyarı yok');
  });

  it('düz OpenAI uyumlu uç: usage ile ayar; n_ctx bilinmiyor; usage yoksa uyarı', async () => {
    const s = await sahteModelBaslat({});
    sunucular.push(s);
    const cikti = mkdtempSync(path.join(os.tmpdir(), 'olcum-hiz-'));
    const { sonuc } = await hizOlc({ ...temel(`${s.url}/v1`, cikti), baglamlar: [2048], eszamanli: [1], tekrar: 1 });
    assert.equal(sonuc.ayarlar.tokenSayimi, 'usage ile ayar');
    assert.equal(sonuc.sonuclar[0]!.ortanca.llamaUretimHizi, null);
    assert.ok(Math.abs(sonuc.sonuclar[0]!.istemToken! - (2048 - 96)) / 1952 < 0.2);

    const u = await sahteModelBaslat({ usageYok: true });
    sunucular.push(u);
    const r = await hizOlc({ ...temel(u.url, cikti), baglamlar: [1024], eszamanli: [1], tekrar: 1 });
    assert.ok(r.sonuc.uyarilar.some((x) => x.includes('usage')));
    assert.ok(r.sonuc.sonuclar[0]!.tekrarlar[0]!.istekler[0]!.tahmini);
  });

  it('sunucu bağlamından büyük hücre atlanır; uç hata verirse ısınmada durur', async () => {
    const s = await sahteModelBaslat({ llama: true });
    sunucular.push(s);
    const cikti = mkdtempSync(path.join(os.tmpdir(), 'olcum-hiz-'));
    const { sonuc } = await hizOlc({ ...temel(s.url, cikti), baglamlar: [1024, 131072], eszamanli: [1, 5], tekrar: 1 });
    assert.match(sonuc.sonuclar.find((h) => h.baglam === 131072)!.hata!, /n_ctx 65536/);
    assert.ok(sonuc.uyarilar.some((x) => x.includes('4 yuva')), 'eşzamanlı > yuva uyarısı');
    const h = await sahteModelBaslat({ senaryo: [{ hata: { durum: 503, mesaj: 'yükleniyor' } }] });
    sunucular.push(h);
    await assert.rejects(hizOlc(temel(h.url, cikti)), /Isınma isteği başarısız/);
  });
});

describe('ortam ayrıştırma', () => {
  it('pil durumu', () => {
    assert.equal(pilDurumuKaynak(1), 'pil');
    assert.equal(pilDurumuKaynak(2), 'priz');
    assert.equal(pilDurumuKaynak(6), 'priz');
    assert.equal(pilDurumuKaynak(null), 'bilinmiyor');
  });
  it('nvidia-smi CSV ve özet', () => {
    const a = gpuSatirlariniAyristir('0, NVIDIA GeForce RTX 4060 Laptop GPU, 610.91, 8188, 7900, 2400, 3105, 8001, 78.50, [N/A], 71, P0, 97\r\n');
    assert.equal(a[0]!.gucSiniriW, null);
    assert.equal(a[0]!.smMhz, 2400);
    const b = gpuSatirlariniAyristir('0, NVIDIA GeForce RTX 4060 Laptop GPU, 610.91, 8188, 7950, 1800, 3105, 8001, 60.0, [N/A], 75, P0, 99');
    const oz = gpuOzetle([a, b])[0]!;
    assert.deepEqual(oz.smMhz, { min: 1800, ortanca: 2100, maks: 2400 });
    assert.equal(oz.bellekKullanilanMaksMb, 7950);
    assert.equal(oz.sicaklikMaksC, 75);
    assert.deepEqual(oz.pDurumlari, ['P0']);
  });
  it('eski sonuç dosyası (ortam alanı yok) markdown üretir', () => {
    const md = hizMarkdown({
      arac: 'yonga-olcum hiz',
      tarih: 't',
      hedef: 'h',
      model: 'm',
      sunucu: { tur: 'bilinmiyor', bilgi: {} },
      ayarlar: { baglamlar: [], eszamanli: [], tekrar: 1, uretim: 1, govdeEk: null, tokenSayimi: 'x' },
      makine: { platform: 'p', cpu: 'c', ramGb: 1 },
      isinma: null,
      sonuclar: [],
      uyarilar: [],
    } as unknown as HizSonucu);
    assert.match(md, /# Hız ölçümü: m/);
  });
});

describe('CLI', () => {
  it('kullanım hataları 2, karşılaştırma dosyası yoksa 1', async () => {
    const yaz = process.stdout.write.bind(process.stdout);
    const hyaz = process.stderr.write.bind(process.stderr);
    process.stdout.write = (() => true) as typeof process.stdout.write;
    process.stderr.write = (() => true) as typeof process.stderr.write;
    try {
      assert.equal(await main([]), 2);
      assert.equal(await main(['yardim']), 0);
      assert.equal(await main(['bilinmez']), 2);
      assert.equal(await main(['hiz']), 2);
      assert.equal(await main(['gorev', '--hedef', 'x:y']), 1);
      assert.equal(await main(['hiz', '--hedef']), 2);
      assert.equal(await main(['karsilastir', path.join(os.tmpdir(), 'yok-boyle-kosu')]), 1);
    } finally {
      process.stdout.write = yaz;
      process.stderr.write = hyaz;
    }
  });
});
