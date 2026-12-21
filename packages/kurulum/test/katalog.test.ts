// Model kataloğu, motor planı (router ön ayarı + motor.json + Gateway rolleri), donanım ayrıştırma, katman önerisi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { bundledKatalog, findTier, istemOnbellegiMiB, motorPlani, parseKatalog, parseYerelAyar, profileChains, suggestTier, type Katalog } from '../src/katalog.ts';
import { cudaAtLeast, parseCudaVersion, parseNvidiaSmi, type Donanim, type Gpu } from '../src/donanim.ts';
import { parseMotorDosyasi } from '../src/motor.ts';

const MD = 'C:\\Yonga\\modeller';
const iniOf = (ini: string) => {
  // [bölüm] → { anahtar: değer }
  const out: Record<string, Record<string, string>> = {};
  let cur = '';
  for (const line of ini.split('\n')) {
    const sec = /^\[(.+)\]$/.exec(line);
    if (sec) out[(cur = sec[1]!)] = {};
    else if (line.includes(' = ')) {
      const [k, v] = line.split(' = ', 2) as [string, string];
      (out[cur] ??= {})[k] = v;
    }
  }
  return out;
};

test('uygulamayla gelen katalog geçerli ve her katman plan üretiyor', () => {
  const k = bundledKatalog();
  assert.deepEqual(k.katmanlar.map((t) => t.ad), ['K0', 'K1', 'K1.5', 'K2', 'K3', 'K4']);
  for (const t of k.katmanlar) {
    const p = motorPlani(k, t.ad, { modelDir: MD, cekirdek: 16 });
    // motor.json, denetleyicinin doğrulamasından geçmeli
    const defs = parseMotorDosyasi(JSON.stringify(p.motorDosyasi));
    assert.deepEqual(defs.map((d) => d.ad), ['router', 'embedding', 'rerank'], t.ad);
    assert.ok(defs[0]!.router);
    assert.ok(p.toplamBoyut > 0);
    // Lisans kuralı: yalnızca Apache-2.0 / MIT
    for (const d of p.dosyalar) assert.match(k.modeller.find((m) => m.id === d.modelId)!.lisans, /^(Apache-2\.0|MIT)$/);
    // Her dosya kendi model klasöründe
    for (const d of p.dosyalar) assert.equal(d.yol, path.join(MD, d.modelId, d.ad));
  }
});

test('K0 planı: tek sohbet modeli, derin = ana, CPU\'da embedding/rerank', () => {
  const k = bundledKatalog();
  const p = motorPlani(k, 'k0', { modelDir: MD, cekirdek: 20, ramMiB: 16077 });
  const ini = iniOf(p.ini);
  assert.ok(p.ini.startsWith('version = 1\n'));
  assert.deepEqual(Object.keys(ini), ['', '*', 'ana']);
  assert.deepEqual(ini[''], { version: '1' });
  // fit-target: 8 GB kartta llama.cpp'nin 1024 MiB varsayılan payı modelin bir kısmını işlemciye itiyor (denendi)
  // cache-ram: llama.cpp'nin 8192 MiB varsayılanı 16 GB RAM'de RAM'in yarısına kadar büyüyebilir; RAM'in sekizde biri
  assert.deepEqual(ini['*'], { jinja: 'true', 'flash-attn': 'on', fit: 'on', 'fit-target': '256', 'cache-ram': '2048', offline: 'true' });
  assert.deepEqual(ini.ana, {
    model: 'C:/Yonga/modeller/qwen3.5-9b-q4km/Qwen3.5-9B-Q4_K_M.gguf',
    mmproj: 'C:/Yonga/modeller/qwen3.5-9b-q4km/mmproj-F16.gguf',
    'ctx-size': '32768',
    parallel: '1',
    'cache-type-k': 'q8_0',
    'cache-type-v': 'q8_0',
    temp: '0.6',
    'top-p': '0.95',
    'top-k': '20',
    'min-p': '0',
    'reasoning-budget': '-1',
    'load-on-startup': 'true',
  });
  assert.equal(p.roller.derin!.model, 'ana');
  assert.equal(p.roller.derin!.rol, 'derin');
  assert.equal(p.roller.yedek, undefined);
  assert.deepEqual(profileChains(p), {
    hizli: ['ana'],
    sohbet: ['ana'],
    ajan: ['ana'],
    yuksek: ['ana'],
    derin: ['ana'],
    embedding: ['embedding'],
    rerank: ['rerank'],
  });
  const [router, emb, rr] = p.motorDosyasi.motorlar;
  assert.deepEqual(router!.args, [
    '--models-preset', '{sunucu}\\motor\\modeller.ini', '--models-max', '1', '--host', '127.0.0.1', '--port', '8800', '--no-webui', '--offline',
  ]);
  assert.equal(router!.exe, '{motor}\\llama-server.exe');
  assert.deepEqual(emb!.args!.slice(0, 6), ['-m', path.join(MD, 'qwen3-embedding-0.6b-q8', 'Qwen3-Embedding-0.6B-Q8_0.gguf'), '--alias', 'embedding', '--embedding', '--pooling']);
  assert.ok(emb!.args!.includes('-ngl') && emb!.args!.join(' ').includes('-t 5'), 'CPU: 20 çekirdek / 4 = 5 iş parçacığı');
  assert.ok(rr!.args!.includes('--reranking'));
  assert.equal(p.roller.embedding!.baseUrl, 'http://127.0.0.1:8801/v1');
  assert.equal(p.roller.rerank!.baseUrl, 'http://127.0.0.1:8802/v1');
  // + görsel üretimi (Z-Image Turbo: model, metin kodlayıcı, VAE)
  assert.equal(p.dosyalar.length, 7);
  assert.equal(p.toplamBoyut, 5680522464 + 918166080 + 639150592 + 639153184 + 3864250304 + 2497281120 + 335304388);
  assert.deepEqual(p.gorsel, {
    modelId: 'z-image-turbo-q4k',
    modelAdi: 'Z-Image Turbo (Q4_K)',
    program: '${motor}\\gorsel\\sd-cli.exe',
    dosyalar: {
      model: path.join(MD, 'z-image-turbo-q4k', 'z_image_turbo-Q4_K.gguf'),
      metinKodlayici: path.join(MD, 'z-image-turbo-q4k', 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf'),
      vae: path.join(MD, 'z-image-turbo-q4k', 'ae.safetensors'),
    },
    varsayilan: { adim: 8, cfg: 1, genislik: 1024, yukseklik: 1024 },
    gerekenVramMiB: 6500,
    ek: [],
  });
  assert.deepEqual(p.gorselEksik, []);
});

test('görsel üretimi isteğe bağlı: dosyası eksikse ya da yerel ayarla kapatılınca plan sohbetle aynı kalır', () => {
  const k = bundledKatalog();
  const tam = motorPlani(k, 'K0', { modelDir: MD });
  // VAE yok: görsel üretimi kapalı, dosyaları pakete/plana girmez, sohbet modelleri etkilenmez
  const vaeYok = motorPlani(k, 'K0', { modelDir: MD, dosyaVar: (d) => d.ad !== 'ae.safetensors' });
  assert.equal(vaeYok.gorsel, null);
  assert.deepEqual(vaeYok.gorselEksik, ['z-image-turbo-q4k\\ae.safetensors']);
  assert.ok(vaeYok.notlar.some((n) => /görsel üretimi kapalı: Z-Image Turbo \(Q4_K\) dosyaları yok/.test(n)), vaeYok.notlar.join('\n'));
  assert.deepEqual(vaeYok.eksik, [], 'görsel üretimi eksik rol sayılmaz');
  assert.ok(!vaeYok.dosyalar.some((d) => d.modelId === 'z-image-turbo-q4k'));
  assert.equal(vaeYok.ini, tam.ini);
  assert.deepEqual(vaeYok.motorDosyasi, tam.motorDosyasi);
  // Yerel ayar: gorselUretim false
  const kapali = motorPlani(k, 'K0', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"gorselUretim":false}') });
  assert.equal(kapali.gorsel, null);
  assert.deepEqual(kapali.gorselEksik, []);
  assert.ok(kapali.notlar.some((n) => n.includes('yerel ayarla kapatıldı')));
  assert.throws(() => parseYerelAyar('{"bicim":1,"gorselUretim":"hayir"}'), /gorselUretim true ya da false/);
  // Katalog denetimi: görsel üretim modeli sohbet rolüne verilemez; katman yalnızca görsel üretim modeli gösterebilir
  const j = JSON.parse(JSON.stringify(k));
  j.katmanlar[0].gorselUretim = { model: 'qwen3.5-9b-q4km' };
  assert.throws(() => parseKatalog(JSON.stringify(j)), /K0.gorselUretim: katalogda görsel üretim modeli yok/);
  const j2 = JSON.parse(JSON.stringify(k));
  j2.katmanlar[0].roller.ana.model = 'z-image-turbo-q4k';
  assert.throws(() => parseKatalog(JSON.stringify(j2)), /gorsel-uretim modeli; bu rol sohbet ister/);
  const j3 = JSON.parse(JSON.stringify(k));
  delete j3.modeller.find((m: { id: string }) => m.id === 'z-image-turbo-q4k').uretim;
  assert.throws(() => parseKatalog(JSON.stringify(j3)), /uretim \{ adim, cfg, genislik, yukseklik, gerekenVramMiB \} gerekli/);
  // .safetensors yalnızca görsel üretim modelinde
  const j4 = JSON.parse(JSON.stringify(k));
  j4.modeller[0].dosyalar[0].ad = 'model.safetensors';
  assert.throws(() => parseKatalog(JSON.stringify(j4)), /geçersiz dosya adı "model.safetensors"/);
});

test('K1.5 planı (20 GB, RTX 4000 Ada): efor başına model — hızlı 9B, normal 35B-A3B, yüksek Qwen4, derin yoğun 27B', () => {
  const k = bundledKatalog();
  const p = motorPlani(k, 'k1.5', { modelDir: MD });
  const ini = iniOf(p.ini);
  assert.equal(p.katman.ad, 'K1.5');
  assert.deepEqual(Object.keys(ini), ['', '*', 'ana', 'hizli', 'yuksek', 'derin', 'yedek']);
  assert.equal(ini.hizli!.model, 'C:/Yonga/modeller/qwen3.5-9b-q4km/Qwen3.5-9B-Q4_K_M.gguf');
  assert.equal(ini.hizli!.mmproj, undefined);
  assert.equal(ini.hizli!['load-on-startup'], 'false');
  // Qwen4: bölünmüş GGUF'un ilk parçası yüklenir, ikinci parça ve mmproj pakete girer
  assert.equal(ini.yuksek!.model, 'C:/Yonga/modeller/qwen4-35b-a3b-q4km/Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf');
  assert.equal(ini.yuksek!.mmproj, 'C:/Yonga/modeller/qwen4-35b-a3b-q4km/mmproj-F16.gguf');
  assert.equal(ini.yuksek!.temp, '1');
  assert.deepEqual(
    p.dosyalar.filter((d) => d.modelId === 'qwen4-35b-a3b-q4km').map((d) => d.ad),
    ['Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf', 'Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf', 'mmproj-F16.gguf'],
  );
  assert.equal(p.roller.yuksek!.modelAdi, 'Qwen4-35B-A3B UD-Q4_K_M');
  assert.deepEqual(profileChains(p).hizli, ['hizli', 'ana']);
  assert.deepEqual(profileChains(p).yuksek, ['yuksek', 'ana', 'yedek']);
  assert.deepEqual(profileChains(p).sohbet, ['ana', 'yedek']);
  assert.equal(ini['*']!['fit-target'], '512');
  assert.equal(ini.ana!.model, 'C:/Yonga/modeller/qwen3.6-35b-a3b-q4km/Qwen3.6-35B-A3B-UD-Q4_K_M.gguf');
  assert.equal(ini.ana!.mmproj, 'C:/Yonga/modeller/qwen3.6-35b-a3b-q4km/mmproj-F16.gguf');
  assert.equal(ini.ana!['ctx-size'], '131072');
  assert.equal(ini.ana!['load-on-startup'], 'true');
  assert.equal(ini.derin!.model, 'C:/Yonga/modeller/qwen3.6-27b-q4km/Qwen3.6-27B-Q4_K_M.gguf');
  assert.equal(ini.derin!.mmproj, undefined, 'derin görselsiz: 27B mmproj paketlenmez');
  assert.equal(ini.derin!['reasoning-budget'], '-1');
  assert.equal(ini.derin!['load-on-startup'], 'false');
  assert.equal(p.motorDosyasi.motorlar[0]!.args![p.motorDosyasi.motorlar[0]!.args!.indexOf('--models-max') + 1], '1');
  assert.deepEqual(profileChains(p).derin, ['derin', 'ana']);
  assert.deepEqual(profileChains(p).ajan, ['ana', 'yedek']);
  assert.deepEqual(p.dosyalar.map((d) => d.modelId), [
    'qwen3.6-35b-a3b-q4km', 'qwen3.6-35b-a3b-q4km', // model + mmproj
    'qwen3.5-9b-q4km', // hızlı görselsiz: mmproj paketlenmez
    'qwen4-35b-a3b-q4km', 'qwen4-35b-a3b-q4km', 'qwen4-35b-a3b-q4km', // 2 parça + mmproj
    'qwen3.6-27b-q4km', 'gpt-oss-20b', 'qwen3-embedding-0.6b-q8', 'qwen3-reranker-0.6b-q8',
    'z-image-turbo-q4k', 'z-image-turbo-q4k', 'z-image-turbo-q4k', // görsel üretimi: model + metin kodlayıcı + VAE
  ]);
});

test('K2 ve K4 planları: ayrı derin model, paralel slot, bellek payı', () => {
  const k = bundledKatalog();
  const k2 = motorPlani(k, 'K2', { modelDir: MD, portlar: { router: 9800, embedding: 9801, rerank: 9802 } });
  const ini2 = iniOf(k2.ini);
  assert.deepEqual(Object.keys(ini2), ['', '*', 'ana', 'derin', 'yedek']);
  assert.equal(ini2.ana!['load-on-startup'], 'true');
  assert.equal(ini2.derin!['load-on-startup'], 'false');
  assert.equal(ini2.derin!['reasoning-budget'], undefined, 'Coder-Next düşünmesiz');
  assert.equal(ini2.derin!['ctx-size'], '262144');
  assert.equal(ini2.yedek!.mmproj, undefined);
  assert.equal(k2.roller.ana!.baseUrl, 'http://127.0.0.1:9800/v1');
  assert.deepEqual(profileChains(k2).derin, ['derin', 'ana']);
  assert.deepEqual(profileChains(k2).ajan, ['ana', 'yedek']);
  // Aynı mmproj adı iki kez sayılmaz; görselsiz modellerin mmproj'u indirilmez
  assert.equal(k2.dosyalar.filter((d) => d.ad === 'mmproj-F16.gguf').length, 1);

  const k4 = motorPlani(k, 'K4', { modelDir: MD });
  const ini4 = iniOf(k4.ini);
  assert.equal(ini4.ana!['ctx-size'], String(262144 * 2));
  assert.equal(ini4.ana!.parallel, '2');
  assert.equal(ini4.ana!['kv-unified'], 'false');
  assert.equal(k4.roller.ana!.baglam, 262144);
  assert.equal(k4.roller.ana!.paralel, 2);
  const args = k4.motorDosyasi.motorlar[0]!.args!;
  assert.deepEqual(args.slice(args.indexOf('--models-max'), args.indexOf('--models-max') + 4), ['--models-max', '2', '--models-memory-margin', '2048']);
  // K4'te embedding GPU'da (yerleşim otomatik): -ngl yok
  assert.ok(!k4.motorDosyasi.motorlar[1]!.args!.includes('-ngl'));
});

test('hatalı katalog reddedilir', () => {
  const base = bundledKatalog();
  const mutate = (f: (k: Katalog) => void) => {
    const k = structuredClone(base);
    f(k);
    return JSON.stringify(k);
  };
  assert.throws(() => parseKatalog(mutate((k) => (k.katmanlar[0]!.roller.ana!.model = 'qwen3-embedding-0.6b-q8'))), /sohbet ister/);
  assert.throws(() => parseKatalog(mutate((k) => (k.katmanlar[0]!.roller.ana!.baglam = 10_000_000))), /baglam/);
  assert.throws(() => parseKatalog(mutate((k) => (k.katmanlar[2]!.roller.yedek!.gorsel = true))), /mmproj/);
  assert.throws(() => parseKatalog(mutate((k) => ((k.katmanlar[1]!.roller as Record<string, unknown>).yedek = { ayni: 'ana' }))), /ayni/);
  assert.throws(() => parseKatalog(mutate((k) => (k.katmanlar[0]!.roller.ana!.model = 'yok'))), /olmayan model/);
  assert.throws(() => parseKatalog(mutate((k) => k.modeller.push(structuredClone(k.modeller[0]!)))), /iki kez/);
  assert.throws(() => parseKatalog(mutate((k) => (k.modeller[0]!.dosyalar[0]!.ad = '../x.gguf'))), /dosya adı/);
  assert.throws(() => parseKatalog(mutate((k) => (k.modeller[0]!.dosyalar[0]!.sha256 = 'abc'))), /sha256/);
  assert.throws(() => parseKatalog(mutate((k) => (k.katmanlar[0]!.fitPayiMiB = -1))), /fitPayiMiB/);
  assert.throws(() => parseKatalog(mutate((k) => (k.katmanlar[0]!.ad = 'K1.55'))), /geçersiz katman adı/);
  assert.throws(() => findTier(base, 'K9'), /Bilinmeyen katman/);
  // Pay verilmeyen katmanda varsayılan 512
  const k = JSON.parse(mutate((k) => delete k.katmanlar[0]!.fitPayiMiB)) as Katalog;
  assert.match(motorPlani(parseKatalog(JSON.stringify(k)), 'K0', { modelDir: MD }).ini, /\nfit-target = 512\n/);
});

test('nvidia-smi ve CUDA sürümü ayrıştırma', () => {
  const gpus = parseNvidiaSmi(
    '0, NVIDIA GeForce RTX 4060 Laptop GPU, 8188, 6532, 610.91, 42, 23, 3.62\r\n' +
      '1, NVIDIA RTX PRO 6000 Blackwell, Workstation Edition, 97887, [N/A], 610.91, [N/A], 0, [Not Supported]\n\n',
  );
  assert.equal(gpus.length, 2);
  assert.deepEqual(gpus[0], { sira: 0, ad: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramMiB: 8188, kullanilanMiB: 6532, surucu: '610.91', sicaklikC: 42, kullanimYuzde: 23, gucW: 3.62 });
  assert.equal(gpus[1]!.ad, 'NVIDIA RTX PRO 6000 Blackwell, Workstation Edition');
  assert.equal(gpus[1]!.kullanilanMiB, null);
  assert.equal(gpus[1]!.gucW, null);
  assert.equal(parseCudaVersion('| NVIDIA-SMI 610.91   KMD Version: 610.91   CUDA UMD Version: 13.3 |'), '13.3');
  assert.equal(parseCudaVersion('| NVIDIA-SMI 551.86   Driver Version: 551.86   CUDA Version: 12.4 |'), '12.4');
  assert.equal(parseCudaVersion('yok'), null);
  assert.ok(cudaAtLeast('13.3', '12.4'));
  assert.ok(cudaAtLeast('12.4', '12.4'));
  assert.ok(!cudaAtLeast('12.2', '12.4'));
  assert.ok(!cudaAtLeast(null, '12.4'));
});

test('katman önerisi donanıma göre', () => {
  const k = bundledKatalog();
  const gpu = (vramMiB: number): Gpu => ({ sira: 0, ad: 'GPU', vramMiB, kullanilanMiB: 0, surucu: '610', sicaklikC: null, kullanimYuzde: null, gucW: null });
  const hw = (vram: number[], ramMiB: number): Donanim => ({
    gpular: vram.map(gpu),
    cuda: '13.3',
    ramMiB,
    ramBosMiB: ramMiB / 2,
    cpu: { ad: 'cpu', mantiksal: 16 },
    disk: null,
  });
  assert.equal(suggestTier(k, hw([8188], 16077)).katman.ad, 'K0'); // bu dizüstü
  assert.equal(suggestTier(k, hw([16376], 65200)).katman.ad, 'K1');
  assert.equal(suggestTier(k, hw([20475], 65200)).katman.ad, 'K1.5'); // RTX 4000 Ada (hedef PC)
  assert.equal(suggestTier(k, hw([20475], 32500)).katman.ad, 'K1.5');
  assert.ok(suggestTier(k, hw([20475], 65200)).nedenler.some((n) => n.includes('K2 için gereken: 22 GB GPU')));
  assert.equal(suggestTier(k, hw([24564], 65200)).katman.ad, 'K2');
  assert.equal(suggestTier(k, hw([32607], 130800)).katman.ad, 'K3');
  assert.equal(suggestTier(k, hw([97887], 261000)).katman.ad, 'K4');

  const lowRam = suggestTier(k, hw([24564], 32000));
  assert.equal(lowRam.katman.ad, 'K1.5');
  assert.ok(lowRam.nedenler.some((n) => n.includes('K2 için gereken: 60 GB RAM')));
  const lowRam16 = suggestTier(k, hw([16376], 32000));
  assert.equal(lowRam16.katman.ad, 'K0');
  assert.ok(lowRam16.nedenler.some((n) => n.includes('K1 için gereken: 60 GB RAM')));

  const twoGpus = suggestTier(k, hw([24564, 24564], 130800));
  assert.equal(twoGpus.katman.ad, 'K3');
  assert.ok(twoGpus.uyarilar.some((u) => u.includes('2 GPU')));

  const none = suggestTier(k, hw([], 65200));
  assert.equal(none.katman.ad, 'K0');
  assert.ok(none.uyarilar.some((u) => u.includes('GPU bulunamadı')));
  assert.ok(suggestTier(k, hw([24564], 65200)).uyarilar.some((u) => u.includes('ölçülmedi')));
});

test('yerel motor ayarı (yerel-ayar.json): katmanın üstüne bağlam, KV, fit payı, örnekleme ve ek llama-server ayarları', () => {
  const k = bundledKatalog();
  const yerel = parseYerelAyar(
    JSON.stringify({
      bicim: 1,
      fitPayiMiB: 768,
      genel: { threads: 12, 'flash-attn': 'auto' },
      roller: {
        ana: { baglam: 98304, ornekleme: { temp: 0.7, 'presence-penalty': 1.5 }, ek: { 'n-cpu-moe': 10, 'ubatch-size': 1024, mlock: true } },
        derin: { baglam: 65536, kv: 'q4_0' },
        embedding: { ek: { threads: 8, 'cont-batching': true, 'no-x': false } },
      },
    }),
  );
  const p = motorPlani(k, 'K1.5', { modelDir: MD, yerel });
  const ini = iniOf(p.ini);
  assert.equal(ini['*']!['fit-target'], '768');
  assert.equal(ini['*']!.threads, '12');
  assert.equal(ini['*']!['flash-attn'], 'auto', 'aynı anahtar yerinde değişir');
  assert.equal(p.ini.match(/^flash-attn = /gm)!.length, 1);
  assert.equal(ini.ana!['ctx-size'], '98304');
  assert.equal(ini.ana!.temp, '0.7');
  assert.equal(ini.ana!['top-p'], '0.95', 'katalogdaki diğer örnekleme değerleri kalır');
  assert.equal(ini.ana!['presence-penalty'], '1.5');
  assert.equal(ini.ana!['n-cpu-moe'], '10');
  assert.equal(ini.ana!.mlock, 'true');
  assert.equal(ini.ana!['load-on-startup'], 'true');
  assert.equal(ini.derin!['ctx-size'], '65536');
  assert.equal(ini.derin!['cache-type-k'], 'q4_0');
  // Gateway'e bildirilen bağlam da değişir
  assert.equal(p.roller.ana!.baglam, 98304);
  assert.equal(p.roller.derin!.baglam, 65536);
  const emb = p.motorDosyasi.motorlar[1]!.args!;
  assert.deepEqual(emb.slice(emb.indexOf('--threads'), emb.indexOf('--threads') + 3), ['--threads', '8', '--cont-batching']);
  assert.ok(!emb.includes('--no-x'), 'false: bayrak eklenmez');
  // Katalog değişmedi
  assert.equal(findTier(k, 'K1.5').fitPayiMiB, 512);
  assert.equal(findTier(k, 'K1.5').roller.ana!.baglam, 131072);

  // Hatalı ayarlar açık mesajla reddedilir
  const bad = (y: unknown) => () => parseYerelAyar(JSON.stringify(y));
  assert.throws(bad({ roller: {} }), /"bicim": 1/);
  assert.throws(bad({ bicim: 1, roller: { ana: { ek: { model: 'x.gguf' } } } }), /"model" kurulumun yönettiği/);
  assert.throws(bad({ bicim: 1, roller: { ana: { ek: { 'ctx-size': 4096 } } } }), /"baglam" alanını kullanın/);
  assert.throws(bad({ bicim: 1, roller: { ana: { ek: { '--n-cpu-moe': 4 } } } }), /geçersiz anahtar/);
  assert.throws(bad({ bicim: 1, genel: { 'chat-template': 'a\nb' } }), /tek satır/);
  assert.throws(bad({ bicim: 1, roller: { ana: { kv: 'q2' } } }), /kv f16 \| q8_0 \| q4_0/);
  assert.throws(bad({ bicim: 1, roller: { orta: {} } }), /bilinmeyen rol "orta"/);
  assert.throws(bad({ bicim: 1, roller: { ana: { ornekleme: { temp: 'sıcak' } } } }), /sayı olmalı/);
  assert.throws(bad({ bicim: 1, fitPayiMiB: -5 }), /fitPayiMiB/);
  // Rolde model değişikliği: K1.5'te ana = 27B (zaten kurulu; görsel kapanır, mmproj istenmez, örnekleme 27B'nin)
  const p2 = motorPlani(k, 'K1.5', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"ana":{"model":"qwen3.6-27b-q4km"}}}') });
  const ini2 = iniOf(p2.ini);
  assert.match(ini2.ana!.model!, /qwen3\.6-27b-q4km/);
  assert.equal(ini2.ana!.mmproj, undefined);
  assert.equal(p2.roller.ana!.modelId, 'qwen3.6-27b-q4km');
  assert.ok(!p2.dosyalar.some((d) => d.modelId === 'qwen3.6-35b-a3b-q4km'), '35B dosyaları artık gerekmez');
  // derin de 27B: aynı model ikinci kez yüklenmez, derin ana'nın bölümünü kullanır
  assert.equal(ini2.derin, undefined);
  assert.equal(p2.roller.derin!.sunucuAdi, 'yerel-ana');
  assert.deepEqual(profileChains(p2).derin, ['ana', 'yedek']);

  // Eforun modeli yerel ayarla: yüksek = ana modeli (bölüm yok, zincir ana) · K2'ye hızlı eforun kendi modeli eklenir
  const p3 = motorPlani(k, 'K1.5', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"yuksek":{"model":"qwen3.6-35b-a3b-q4km"}}}') });
  assert.equal(iniOf(p3.ini).yuksek, undefined);
  assert.deepEqual(profileChains(p3).yuksek, ['ana', 'yedek']);
  assert.ok(!p3.dosyalar.some((d) => d.modelId === 'qwen4-35b-a3b-q4km'));
  const p4 = motorPlani(k, 'K2', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"hizli":{"model":"qwen3.5-9b-q4km","baglam":32768}}}') });
  assert.equal(iniOf(p4.ini).hizli!['ctx-size'], '32768');
  assert.deepEqual(profileChains(p4).hizli, ['hizli', 'ana']);
  assert.throws(() => motorPlani(k, 'K2', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"yuksek":{"baglam":8192}}}') }), /"yuksek" rolü yok \(eklemek için "model" verin\)/);
  assert.throws(() => motorPlani(k, 'K1.5', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"ana":{"model":"yok-boyle-model"}}}') }), /katalogda olmayan model yok-boyle-model/);
  assert.throws(() => motorPlani(k, 'K1.5', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"ana":{"model":"qwen3-embedding-0.6b-q8"}}}') }), /embedding modeli; bu rol sohbet ister/);
  assert.throws(() => motorPlani(k, 'K1.5', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"yedek":{"gorsel":true}}}') }), /gpt-oss-20b için mmproj dosyası yok/);
  assert.throws(bad({ bicim: 1, roller: { ana: { model: 'Büyük Model' } } }), /geçersiz model kimliği/);

  // Modelin desteklediğinden uzun bağlam, katmanda olmayan rol, derin = ana iken derin ayarı
  assert.throws(() => motorPlani(k, 'K1.5', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"yedek":{"baglam":262144}}}') }), /en çok 131072/);
  assert.throws(() => motorPlani(k, 'K0', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"yedek":{"baglam":8192}}}') }), /K0 katmanında "yedek" rolü yok/);
  assert.throws(() => motorPlani(k, 'K0', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"derin":{"baglam":8192}}}') }), /"ana" altına yazın/);
});

test('eksik modeller: dosyası olmayan rol atlanır, ana yerine eldeki en güçlü model geçer, zincirler eldekilere düşer', () => {
  const k = bundledKatalog();
  const varOlan = (ids: string[], mmprojYok = false) => (d: { modelId: string; ad: string }) => ids.includes(d.modelId) && !(mmprojYok && d.ad.startsWith('mmproj'));

  // Hepsi var: dosyaVar verilmemiş gibi
  const tam = motorPlani(k, 'K1.5', { modelDir: MD, dosyaVar: () => true });
  assert.deepEqual([tam.eksik, tam.notlar], [[], []]);
  assert.equal(tam.ini, motorPlani(k, 'K1.5', { modelDir: MD }).ini);

  // K1.5'te yalnızca Qwen4 (yüksek) var: ana olur, bütün eforlar ona düşer; embedding/rerank yok → motorlar yalnızca router
  const q4 = motorPlani(k, 'K1.5', { modelDir: MD, dosyaVar: varOlan(['qwen4-35b-a3b-q4km']) });
  assert.equal(q4.roller.ana!.modelId, 'qwen4-35b-a3b-q4km');
  assert.equal(q4.roller.yuksek!.sunucuAdi, 'yerel-ana', 'aynı model ikinci kez yüklenmez');
  assert.deepEqual(q4.eksik.map((e) => e.rol).sort(), ['ana', 'derin', 'embedding', 'hizli', 'rerank', 'yedek']);
  assert.ok(q4.eksik.find((e) => e.rol === 'ana')!.dosyalar[0]!.startsWith('qwen3.6-35b-a3b-q4km\\'));
  assert.ok(q4.notlar.some((n) => n.includes('ana: kendi modeli yok; yerine yuksek')));
  assert.ok(q4.notlar.some((n) => n.includes('belge araması (RAG) çalışmaz')));
  assert.deepEqual(q4.motorDosyasi.motorlar.map((m) => m.ad), ['router']);
  assert.deepEqual(Object.keys(iniOf(q4.ini)).filter((s) => s && s !== '*'), ['ana']);
  assert.deepEqual(profileChains(q4), { hizli: ['ana'], sohbet: ['ana'], ajan: ['ana'], yuksek: ['ana'], derin: ['ana'], embedding: [], rerank: [] });
  assert.deepEqual([...new Set(q4.dosyalar.map((d) => d.modelId))], ['qwen4-35b-a3b-q4km']);

  // Parçası eksik model yok sayılır (yarım bölünmüş GGUF yüklenemez)
  const parcasiz = motorPlani(k, 'K1.5', { modelDir: MD, dosyaVar: (d) => !d.ad.includes('00002-of-00002') });
  assert.ok(!parcasiz.roller.yuksek, 'Qwen4 ikinci parçası olmadan plana girmez');
  assert.deepEqual(profileChains(parcasiz).yuksek, ['ana', 'yedek']);

  // mmproj yoksa model çalışır, yalnızca görsel girdi kapanır
  const gorselsiz = motorPlani(k, 'K1.5', { modelDir: MD, dosyaVar: (d) => !d.ad.startsWith('mmproj') });
  assert.equal(iniOf(gorselsiz.ini).ana!.mmproj, undefined);
  assert.ok(gorselsiz.notlar.some((n) => n.startsWith('ana: görsel girdi kapalı')));
  assert.ok(!gorselsiz.dosyalar.some((d) => d.ad.startsWith('mmproj')));
  assert.equal(gorselsiz.eksik.length, 0);

  // Hiç sohbet modeli yok: router çalışmaz, embedding/rerank çalışır; sohbet zincirleri boş
  const yalnizRag = motorPlani(k, 'K0', { modelDir: MD, dosyaVar: varOlan(['qwen3-embedding-0.6b-q8', 'qwen3-reranker-0.6b-q8']) });
  assert.equal(yalnizRag.roller.ana, undefined);
  assert.deepEqual(yalnizRag.motorDosyasi.motorlar.map((m) => m.ad), ['embedding', 'rerank']);
  assert.ok(yalnizRag.notlar.some((n) => n.startsWith('Hiç sohbet modeli yok')));
  assert.deepEqual(profileChains(yalnizRag), { hizli: [], sohbet: [], ajan: [], yuksek: [], derin: [], embedding: ['embedding'], rerank: ['rerank'] });

  // Hiçbiri yok: boş motor listesi (Gateway, web ve belgeler yine açılır)
  const bos = motorPlani(k, 'K0', { modelDir: MD, dosyaVar: () => false });
  assert.deepEqual([bos.motorDosyasi.motorlar, bos.dosyalar, Object.keys(bos.roller)], [[], [], []]);

  // Ana yoksa yedek sırası: yüksek → derin → hızlı → yedek
  const derinVar = motorPlani(k, 'K1.5', { modelDir: MD, dosyaVar: varOlan(['qwen3.6-27b-q4km', 'qwen3.5-9b-q4km', 'gpt-oss-20b']) });
  assert.equal(derinVar.roller.ana!.modelId, 'qwen3.6-27b-q4km');
  assert.deepEqual(profileChains(derinVar).hizli, ['hizli', 'ana']);
  assert.deepEqual(profileChains(derinVar).sohbet, ['ana', 'yedek']);
  const yalnizYedek = motorPlani(k, 'K1.5', { modelDir: MD, dosyaVar: varOlan(['gpt-oss-20b']) });
  assert.equal(yalnizYedek.roller.ana!.modelId, 'gpt-oss-20b');
  assert.deepEqual(profileChains(yalnizYedek).sohbet, ['ana'], 'yedek ana olduysa zincirde iki kez geçmez');
});

test('yerel ayar: K0\'da derin (ayni: ana) ve yedek rolüne model verilebilir', () => {
  const k = bundledKatalog();
  const p = motorPlani(k, 'K0', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"derin":{"model":"qwen3.6-27b-q4km","baglam":32768},"yedek":{"model":"gpt-oss-20b"}}}') });
  assert.equal(p.roller.derin!.modelId, 'qwen3.6-27b-q4km');
  assert.equal(iniOf(p.ini).derin!['ctx-size'], '32768');
  assert.deepEqual(profileChains(p).derin, ['derin', 'ana']);
  assert.deepEqual(profileChains(p).sohbet, ['ana', 'yedek']);
  assert.throws(() => motorPlani(k, 'K0', { modelDir: MD, yerel: parseYerelAyar('{"bicim":1,"roller":{"derin":{"baglam":8192}}}') }), /ayrı model için "model" verin/);
});

test('yerel ayar motorPortu: üç ardışık port, plan ve motor tanımları onu kullanır; geçersiz değer reddedilir', () => {
  const k = bundledKatalog();
  const yerel = parseYerelAyar(JSON.stringify({ bicim: 1, motorPortu: 18800 }));
  const p = motorPlani(k, 'K1', { modelDir: MD, yerel });
  assert.equal(p.roller.ana!.baseUrl, 'http://127.0.0.1:18800/v1');
  assert.ok(p.roller.embedding!.baseUrl.startsWith('http://127.0.0.1:18801/'));
  assert.ok(p.roller.rerank!.baseUrl.startsWith('http://127.0.0.1:18802/'));
  const portlar = p.motorDosyasi.motorlar.map((m) => m.port).sort();
  assert.deepEqual(portlar, [18800, 18801, 18802]);
  // Verilmezse varsayılanlar
  assert.equal(motorPlani(k, 'K1', { modelDir: MD }).roller.ana!.baseUrl, 'http://127.0.0.1:8800/v1');
  for (const bad of [80, 65534, 1.5, '8800']) {
    assert.throws(() => parseYerelAyar(JSON.stringify({ bicim: 1, motorPortu: bad })), /motorPortu/);
  }
});

test('İstem önbelleği (cache-ram) RAM\'e göre: sekizde bir, 512–16384 MiB; yerel-ayar.json genel ile değişir', () => {
  assert.deepEqual([4096, 8192, 16077, 32768, 65536, 131072, 262144].map(istemOnbellegiMiB), [512, 1024, 2048, 4096, 8192, 16384, 16384]);
  const k = bundledKatalog();
  const ini = (o: Parameters<typeof motorPlani>[2]) => iniOf(motorPlani(k, 'K0', o).ini)['*']!['cache-ram'];
  assert.equal(ini({ modelDir: MD, ramMiB: 32768 }), '4096');
  assert.equal(ini({ modelDir: MD, ramMiB: 32768, yerel: parseYerelAyar(JSON.stringify({ bicim: 1, genel: { 'cache-ram': 0 } })) }), '0');
  assert.match(ini({ modelDir: MD }) ?? '', /^\d+$/, 'verilmezse bu bilgisayarın RAM\'inden');
});
