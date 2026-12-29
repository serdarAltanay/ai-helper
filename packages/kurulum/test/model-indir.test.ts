// modelleri-indir.bat: katalogdaki indirme adresleri, depodaki küçük modeller ve indirici (yerel HTTP sunucusuyla;
// internete çıkılmaz). Kopma, zaman aşımı, Range'i yok sayan sunucu, yanlış içerik ve yönlendirme denenir.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { bundledKatalog, findModel } from '../src/katalog.ts';
import { listeOku, PARCA_KLASORU, parcaYolu } from '../src/parcalar.ts';
import { depoRolu } from '../src/tek-rol.ts';
import { DEPO_MODELLERI, dosyaIndir, durumlar, indirmeListesi, secenekler, type IndirilecekDosya } from '../../../scripts/modelleri-indir.ts';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const gecici = () => mkdtempSync(path.join(tmpdir(), 'model-indir-'));
const hizli = { bekleme: () => 5, deneme: 4 };

// ------------------------------------------------------------------ katalog

test('katalog: indirme adresleri sabit Hugging Face sürümünde, dosya adıyla biter, boyut ve özet kesin', () => {
  const k = bundledKatalog();
  const adressiz: string[] = [];
  for (const m of k.modeller) {
    for (const d of m.dosyalar) {
      if (!d.url) {
        adressiz.push(`${m.id}/${d.ad}`);
        continue;
      }
      assert.match(d.url, /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/\S+$/, `${m.id}/${d.ad}`);
      assert.equal(decodeURIComponent(d.url.split('/').at(-1)!), d.ad, `${m.id}: adresteki dosya adı (büyük/küçük harf dahil)`);
      assert.match(d.sha256 ?? '', /^[0-9a-f]{64}$/, `${m.id}/${d.ad}: özet`);
      assert.notEqual(m.boyutYaklasik, true, `${m.id}: adresi olan modelin boyutu kesin olmalı`);
    }
  }
  assert.deepEqual(adressiz, ['qwen3-reranker-4b-q8/Qwen3-Reranker-4B-Q8_0.gguf'], 'resmî GGUF\'u olmayan tek model');
});

test('katalog: her katmanın bütün dosyaları indirilebilir (resmî GGUF\'u olmayan Qwen3-Reranker-4B dışında)', () => {
  const k = bundledKatalog();
  for (const t of k.katmanlar) {
    const adressiz = indirmeListesi(k, t.ad).filter((d) => !d.url).map((d) => d.ad);
    assert.deepEqual(adressiz, t.ad === 'K4' ? ['Qwen3-Reranker-4B-Q8_0.gguf'] : [], t.ad);
  }
});

test('indirmeListesi: K1.5 dosyaları ve --gorsel-yok', () => {
  const k = bundledKatalog();
  const l = indirmeListesi(k, 'K1.5');
  const adlar = l.map((d) => d.ad);
  for (const a of ['Qwen3.6-35B-A3B-UD-Q4_K_M.gguf', 'Qwen3.6-27B-Q4_K_M.gguf', 'gpt-oss-20b-MXFP4.gguf', 'Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf', 'Qwen3-Embedding-0.6B-Q8_0.gguf', 'ae.safetensors']) {
    assert.ok(adlar.includes(a), a);
  }
  assert.equal(new Set(l.map((d) => `${d.modelId}/${d.ad}`)).size, l.length, 'aynı dosya iki kez yok');
  const gorselsiz = indirmeListesi(k, 'K1.5', { gorselYok: true });
  assert.ok(gorselsiz.every((d) => !d.gorsel && d.modelId !== 'z-image-turbo-q4k'));
  assert.equal(l.length - gorselsiz.length, 3);
  // --atla: ana model elle başka modele verildiyse katmanın kendi ana modeli ve eldeki model indirilmez
  const atlanan = indirmeListesi(k, 'K1.5', { atla: ['qwen3.6-35b-a3b-q4km', 'QWEN4-35B-A3B-Q4KM'] });
  assert.ok(atlanan.every((d) => !d.modelId.startsWith('qwen3.6-35b') && !d.modelId.startsWith('qwen4')));
  assert.equal(l.length - atlanan.length, 2 + 3, '35B-A3B (model + mmproj) ve Qwen4 (iki parça + mmproj)');
  assert.ok(atlanan.some((d) => d.modelId === 'qwen3.6-27b-q4km') && atlanan.some((d) => d.modelId === 'gpt-oss-20b'));
  assert.throws(() => indirmeListesi(k, 'K1.5', { atla: ['qwen-yok'] }), (e: Error) => /katalogda "qwen-yok" kimlikli model yok/.test(e.message) && e.message.includes('qwen3.6-27b-q4km'));
});

/** client dalı model taşımaz (sunucuda çalışırlar) */
const modelsizDal = depoRolu(path.resolve(import.meta.dirname, '..', '..', '..')) === 'istemci';

test('depodaki küçük modeller: parçalar katalogla aynı dosyayı oluşturur (boyut, özet, parça sayısı)', { skip: modelsizDal }, () => {
  const liste = listeOku(DEPO_MODELLERI);
  const k = bundledKatalog();
  assert.deepEqual(liste.dosyalar.map((d) => d.yol).sort(), ['qwen3-embedding-0.6b-q8/Qwen3-Embedding-0.6B-Q8_0.gguf', 'qwen3-reranker-0.6b-q8/qwen3-reranker-0.6b-q8_0.gguf']);
  for (const d of liste.dosyalar) {
    const [id, ad] = d.yol.split('/') as [string, string];
    const kd = findModel(k, id).dosyalar.find((x) => x.ad === ad)!;
    assert.equal(d.boyut, kd.boyut, d.yol);
    assert.equal(d.sha256, kd.sha256, d.yol);
    // Parçalar sırayla okunup özetlenir (diske birleştirilmeden): depoya konan baytlar katalogdaki dosyanın aynısı
    let toplam = 0;
    const h = createHash('sha256');
    for (let i = 0; i < d.parca; i++) {
      const p = path.join(DEPO_MODELLERI, PARCA_KLASORU, ...parcaYolu(d.yol, i).split('/'));
      const b = readFileSync(p);
      assert.ok(b.length <= 50 * 1024 * 1024, `${p}: GitHub 50 MB uyarısının altında`);
      h.update(b);
      toplam += b.length;
    }
    assert.equal(toplam, d.boyut, `${d.yol}: parçaların toplamı`);
    assert.equal(h.digest('hex'), d.sha256, `${d.yol}: parçaların özeti`);
  }
});

test('modelleri-indir seçenekleri', () => {
  const s = secenekler(['--katman', 'K1.5', '--hedef=E:\\m', '--gorsel-yok', '--dene', '--dogrula', '--evet', '--atla', 'Qwen4-35B-A3B-Q4KM, gpt-oss-20b', '--atla=z-image-turbo-q4k']);
  assert.deepEqual([s.katman, s.hedef, s.gorselYok, s.dene, s.dogrula, s.evet], ['K1.5', 'E:\\m', true, true, true, true]);
  assert.deepEqual(s.atla, ['qwen4-35b-a3b-q4km', 'gpt-oss-20b', 'z-image-turbo-q4k']);
  assert.throws(() => secenekler(['--atla']), /değer ister/);
  assert.throws(() => secenekler(['--katmn', 'K1']), /Bilinmeyen seçenek/);
  assert.throws(() => secenekler(['--katman']), /değer ister/);
  assert.equal(secenekler(['/?']).yardim, true);
});

// ------------------------------------------------------------------ durum

test('durumlar: var, düz yerleşimde var, depoda, yarım, indirilecek, adres yok', () => {
  const h = gecici();
  try {
    const dosya = (modelId: string, ad: string, boyut: number, url: string | null = 'https://x/y'): IndirilecekDosya => ({ modelId, modelAdi: modelId, ad, boyut, sha256: 'a'.repeat(64), url, gorsel: false });
    const yaz = (rel: string, n: number) => {
      mkdirSync(path.dirname(path.join(h, rel)), { recursive: true });
      writeFileSync(path.join(h, rel), Buffer.alloc(n));
    };
    yaz('m1/a.gguf', 10);
    yaz('b.gguf', 20);
    yaz('m3/c.gguf.part', 7);
    yaz('m4/d.gguf', 3); // boyutu yanlış
    const depo = { bicim: 1 as const, parcaBoyutu: 1, dosyalar: [{ yol: 'm5/e.gguf', boyut: 50, sha256: 'a'.repeat(64), parca: 1 }] };
    const d = durumlar([dosya('m1', 'a.gguf', 10), dosya('m2', 'b.gguf', 20), dosya('m3', 'c.gguf', 30), dosya('m4', 'd.gguf', 40), dosya('m5', 'e.gguf', 50), dosya('m6', 'f.gguf', 60, null)], h, depo);
    assert.deepEqual(d.map((x) => x.durum), ['var', 'var', 'yarim', 'indirilecek', 'depoda', 'adres-yok']);
    assert.equal(d[1]!.yol, path.join(h, 'b.gguf'));
    assert.equal(d[2]!.inen, 7);
    assert.equal(d[3]!.bozuk, true);
  } finally {
    rmSync(h, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ indirme (yerel sunucu)

type Davranis = (n: number, req: IncomingMessage, res: ServerResponse) => boolean;

async function sunucu(icerik: Buffer, davranis: Davranis = () => false) {
  const istekler: { yol: string; range: string | undefined }[] = [];
  const srv = createServer((req, res) => {
    istekler.push({ yol: req.url!, range: req.headers.range });
    if (davranis(istekler.length, req, res)) return;
    if (req.url === '/yonlen') {
      res.writeHead(302, { location: '/dosya' });
      res.end();
      return;
    }
    if (req.url !== '/dosya') {
      res.writeHead(404);
      res.end();
      return;
    }
    const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
    const bas = m ? Number(m[1]) : 0;
    if (bas >= icerik.length) {
      res.writeHead(416, { 'content-range': `bytes */${icerik.length}` });
      res.end();
      return;
    }
    res.writeHead(m ? 206 : 200, { 'content-length': icerik.length - bas, ...(m ? { 'content-range': `bytes ${bas}-${icerik.length - 1}/${icerik.length}` } : {}) });
    res.end(icerik.subarray(bas));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const adres = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  return {
    adres,
    istekler,
    kapat: () =>
      new Promise<void>((r) => {
        srv.closeAllConnections();
        srv.close(() => r());
      }),
  };
}

async function deneme(fn: (o: { h: string; icerik: Buffer; hedef: string }) => Promise<void>, boyut = 300_000) {
  const h = gecici();
  try {
    await fn({ h, icerik: randomBytes(boyut), hedef: path.join(h, 'model-x', 'x.gguf') });
  } finally {
    rmSync(h, { recursive: true, force: true });
  }
}

test('indir: baştan indirir, yönlendirmeyi izler, doğrulayıp yerine koyar', () =>
  deneme(async ({ icerik, hedef }) => {
    const s = await sunucu(icerik);
    try {
      let son = 0;
      await dosyaIndir(`${s.adres}/yonlen`, hedef, { boyut: icerik.length, sha256: sha(icerik) }, { ...hizli, ilerleme: (n) => (son = n) });
      assert.ok(readFileSync(hedef).equals(icerik));
      assert.ok(!existsSync(`${hedef}.part`));
      assert.equal(son, icerik.length);
      assert.deepEqual(s.istekler.map((x) => x.yol), ['/yonlen', '/dosya']);
    } finally {
      await s.kapat();
    }
  }));

test('indir: yarım dosyadan (.part) Range ile sürer; yönlendirmede de Range korunur', () =>
  deneme(async ({ icerik, hedef }) => {
    const s = await sunucu(icerik);
    try {
      mkdirSync(path.dirname(hedef), { recursive: true });
      writeFileSync(`${hedef}.part`, icerik.subarray(0, 123_456));
      await dosyaIndir(`${s.adres}/yonlen`, hedef, { boyut: icerik.length, sha256: sha(icerik) }, hizli);
      assert.ok(readFileSync(hedef).equals(icerik));
      assert.deepEqual(s.istekler.map((x) => x.range), ['bytes=123456-', 'bytes=123456-']);
    } finally {
      await s.kapat();
    }
  }));

test('indir: bağlantı ortada koparsa kaldığı yerden yeniden dener', () =>
  deneme(async ({ icerik, hedef }) => {
    const s = await sunucu(icerik, (n, _req, res) => {
      if (n !== 1) return false;
      res.writeHead(200, { 'content-length': icerik.length });
      res.write(icerik.subarray(0, 100_000), () => setTimeout(() => res.socket?.destroy(), 20));
      return true;
    });
    try {
      const notlar: string[] = [];
      await dosyaIndir(`${s.adres}/dosya`, hedef, { boyut: icerik.length, sha256: sha(icerik) }, { ...hizli, log: (x) => notlar.push(x) });
      assert.ok(readFileSync(hedef).equals(icerik));
      assert.equal(s.istekler.length, 2);
      assert.match(s.istekler[1]!.range ?? '', /^bytes=\d+-$/);
      assert.ok(Number(/\d+/.exec(s.istekler[1]!.range!)![0]) > 0, 'ikinci istek baştan değil');
      assert.match(notlar.join('\n'), /kaldığı yerden/);
    } finally {
      await s.kapat();
    }
  }));

test('indir: veri gelmezse zaman aşımıyla keser, yeniden dener', () =>
  deneme(async ({ icerik, hedef }) => {
    const s = await sunucu(icerik, (n, _req, res) => {
      if (n !== 1) return false;
      res.writeHead(200, { 'content-length': icerik.length });
      res.write(icerik.subarray(0, 50_000)); // sonra susar
      return true;
    });
    try {
      await dosyaIndir(`${s.adres}/dosya`, hedef, { boyut: icerik.length, sha256: sha(icerik) }, { ...hizli, zamanAsimiMs: 300 });
      assert.ok(readFileSync(hedef).equals(icerik));
      assert.equal(s.istekler.length, 2);
    } finally {
      await s.kapat();
    }
  }));

test('indir: Range\'i yok sayan sunucuda (200) baştan yazar', () =>
  deneme(async ({ icerik, hedef }) => {
    const s = await sunucu(icerik, (_n, req, res) => {
      if (req.url !== '/dosya') return false;
      res.writeHead(200, { 'content-length': icerik.length });
      res.end(icerik);
      return true;
    });
    try {
      mkdirSync(path.dirname(hedef), { recursive: true });
      writeFileSync(`${hedef}.part`, randomBytes(1000)); // yanlış başlangıç: baştan yazılınca özet tutar
      await dosyaIndir(`${s.adres}/dosya`, hedef, { boyut: icerik.length, sha256: sha(icerik) }, hizli);
      assert.ok(readFileSync(hedef).equals(icerik));
    } finally {
      await s.kapat();
    }
  }));

test('indir: özet tutmazsa hata verir, inen dosyayı siler, yerine koymaz', () =>
  deneme(async ({ icerik, hedef }) => {
    const s = await sunucu(icerik);
    try {
      await assert.rejects(dosyaIndir(`${s.adres}/dosya`, hedef, { boyut: icerik.length, sha256: 'b'.repeat(64) }, hizli), /SHA-256 tutmuyor/);
      assert.ok(!existsSync(hedef));
      assert.ok(!existsSync(`${hedef}.part`));
    } finally {
      await s.kapat();
    }
  }));

test('indir: 404 ve boyutu katalogdan farklı dosyada yeniden denemeden durur', () =>
  deneme(async ({ icerik, hedef }) => {
    const s = await sunucu(icerik);
    try {
      await assert.rejects(dosyaIndir(`${s.adres}/yok`, hedef, { boyut: 10, sha256: null }, hizli), /HTTP 404/);
      assert.equal(s.istekler.length, 1);
      await assert.rejects(dosyaIndir(`${s.adres}/dosya`, hedef, { boyut: icerik.length + 1, sha256: null }, hizli), /katalogda/);
      assert.equal(s.istekler.length, 2);
    } finally {
      await s.kapat();
    }
  }));

test('indir: tamamı inmiş .part (taşınmadan kesilmiş) yeniden indirilmeden doğrulanıp yerine konur', () =>
  deneme(async ({ icerik, hedef }) => {
    mkdirSync(path.dirname(hedef), { recursive: true });
    writeFileSync(`${hedef}.part`, icerik);
    await dosyaIndir('http://127.0.0.1:9/hic-istenmez', hedef, { boyut: icerik.length, sha256: sha(icerik) }, hizli);
    assert.ok(readFileSync(hedef).equals(icerik));
  }));

// ------------------------------------------------------------------ komut satırı (uçtan uca, yerel katalogla)

test('modelleri-indir: deneme katalogla listeler, eksikleri indirir, var olana dokunmaz, sonraki adımı yazar', async () => {
  const h = gecici();
  const a = randomBytes(200_000);
  const ek = new Map([
    ['/b', randomBytes(150_000)],
    ['/e', randomBytes(70_000)],
    ['/r', randomBytes(60_000)],
  ]);
  const s = await sunucu(a, (_n, req, res) => {
    const b = ek.get(req.url!);
    if (!b) return false;
    res.writeHead(200, { 'content-length': b.length });
    res.end(b);
    return true;
  });
  try {
    // Deneme katalog: uygulamanın kataloğu, K0 dosyaları yerel sunucudaki küçük dosyalarla değiştirilmiş hâli (depodaki
    // küçük modellerle boyutları tutmadığı için onlar da indirilir; parçalardan birleştirme parcalar testlerinde)
    const k = JSON.parse(readFileSync(new URL('../src/katalog.json', import.meta.url), 'utf8')) as ReturnType<typeof bundledKatalog>;
    const dosya = (ad: string, rol: 'model' | 'mmproj', b: Buffer, yol: string) => ({ ad, rol, boyut: b.length, sha256: sha(b), url: `${s.adres}${yol}` });
    k.modeller.find((x) => x.id === 'qwen3.5-9b-q4km')!.dosyalar = [dosya('Qwen3.5-9B-Q4_K_M.gguf', 'model', a, '/dosya'), dosya('mmproj-F16.gguf', 'mmproj', ek.get('/b')!, '/b')];
    k.modeller.find((x) => x.id === 'qwen3-embedding-0.6b-q8')!.dosyalar = [dosya('Qwen3-Embedding-0.6B-Q8_0.gguf', 'model', ek.get('/e')!, '/e')];
    k.modeller.find((x) => x.id === 'qwen3-reranker-0.6b-q8')!.dosyalar = [dosya('qwen3-reranker-0.6b-q8_0.gguf', 'model', ek.get('/r')!, '/r')];
    const katalog = path.join(h, 'katalog.json');
    writeFileSync(katalog, JSON.stringify(k));
    const hedef = path.join(h, 'modeller');
    const betik = path.resolve(import.meta.dirname, '..', '..', '..', 'scripts', 'modelleri-indir.ts');
    // Eşzamansız: yerel sunucu bu süreçte çalışıyor, spawnSync onu da durdururdu
    const calis = (...ek: string[]) =>
      new Promise<{ status: number | null; stdout: string; stderr: string }>((r) => {
        execFile(process.execPath, [betik, '--katalog', katalog, '--katman', 'K0', '--hedef', hedef, '--gorsel-yok', '--evet', ...ek], { encoding: 'utf8', timeout: 120_000 }, (e, stdout, stderr) =>
          r({ status: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout, stderr }),
        );
      });

    const liste = await calis('--dene');
    assert.equal(liste.status, 0, liste.stderr);
    assert.match(liste.stdout, /Qwen3-Embedding-0\.6B-Q8_0\.gguf.*indirilecek/);
    assert.match(liste.stdout, /Qwen3\.5-9B-Q4_K_M\.gguf.*indirilecek/);
    assert.match(liste.stdout, /\(4 dosya\)/);
    assert.ok(!existsSync(hedef), '--dene hiçbir şey yazmaz');

    const r = await calis();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(readFileSync(path.join(hedef, 'qwen3.5-9b-q4km', 'Qwen3.5-9B-Q4_K_M.gguf')).equals(a));
    assert.ok(readFileSync(path.join(hedef, 'qwen3.5-9b-q4km', 'mmproj-F16.gguf')).equals(ek.get('/b')!));
    assert.ok(readFileSync(path.join(hedef, 'qwen3-embedding-0.6b-q8', 'Qwen3-Embedding-0.6B-Q8_0.gguf')).equals(ek.get('/e')!));
    assert.match(r.stdout, /kur\.bat --katman K0 --model-yolu/);

    const tekrar = await calis();
    assert.equal(tekrar.status, 0, tekrar.stderr);
    assert.match(tekrar.stdout, /indirilecek 0\.00 GB \(0 dosya\)/);
    assert.equal(s.istekler.length, 4, 'var olan dosya yeniden indirilmez');
  } finally {
    await s.kapat();
    rmSync(h, { recursive: true, force: true });
  }
});
