// Hazır model dosyalarını paketsiz almak (model-yerlestir.ts) ve GGUF başlığı okuma (gguf.ts): katalogdaki modelleri
// tanıma, kopyalama/taşıma, elle rol atama (katalogda olmayan GGUF), eksik rollerle plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ggufOku, parcaAdi } from '../src/gguf.ts';
import { bundledKatalog, type Katalog } from '../src/katalog.ts';
import { Install } from '../src/layout.ts';
import { gerekenAlan, kuruluKatalog, modelleriYerlestir, parseAtamalar } from '../src/model-yerlestir.ts';
import { readSavedPlan } from '../src/paketler.ts';
import { regeneratePlan } from '../src/sunucu-kur.ts';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'yonga-elle-'));
const quiet = () => {};
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const write = (f: string, data: string | Buffer) => {
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, data);
};

function emptyInstall(root: string): Install {
  mkdirSync(root, { recursive: true });
  const inst = new Install(root);
  inst.saveInfo({ bicim: 1, rol: 'tek', kurulma: '', gecmis: [] });
  return inst;
}

// ------------------------------------------------------------------ sahte GGUF

type Deger = { t: number; v: unknown };
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const u64 = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const metin = (s: string) => {
  const d = Buffer.from(s, 'utf8');
  return Buffer.concat([u64(d.length), d]);
};
function deger(t: number, v: unknown): Buffer {
  switch (t) {
    case 2: {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(v as number);
      return b;
    }
    case 4:
      return u32(v as number);
    case 6: {
      const b = Buffer.alloc(4);
      b.writeFloatLE(v as number);
      return b;
    }
    case 7:
      return Buffer.from([v ? 1 : 0]);
    case 8:
      return metin(v as string);
    case 9: {
      const { tur, ogeler } = v as { tur: number; ogeler: unknown[] };
      return Buffer.concat([u32(tur), u64(ogeler.length), ...ogeler.map((o) => deger(tur, o))]);
    }
    default:
      throw new Error(`tür ${t}`);
  }
}
/** GGUF v3 başlığı + rastgele "tensör verisi". */
function ggufYaz(file: string, kv: Record<string, Deger>, veri = 1024): Buffer {
  const parts: Buffer[] = [Buffer.from('GGUF'), u32(3), u64(0), u64(Object.keys(kv).length)];
  for (const [k, { t, v }] of Object.entries(kv)) parts.push(metin(k), u32(t), deger(t, v));
  parts.push(randomBytes(veri));
  const b = Buffer.concat(parts);
  write(file, b);
  return b;
}
const S = (v: string): Deger => ({ t: 8, v });
const U32 = (v: number): Deger => ({ t: 4, v });
const U16 = (v: number): Deger => ({ t: 2, v });

test('GGUF başlığı: mimari, bağlam, düşünme, parçalar, mmproj; büyük diziler atlanır; GGUF olmayan reddedilir', () => {
  const dir = tmp();
  const tokenler = Array.from({ length: 5000 }, (_, i) => `tok${i}`);
  ggufYaz(path.join(dir, 'a.gguf'), {
    'general.architecture': S('qwen3'),
    'general.name': S('Deneme 1B'),
    'general.size_label': S('1B'),
    'qwen3.context_length': U32(40960),
    'tokenizer.ggml.tokens': { t: 9, v: { tur: 8, ogeler: tokenler } },
    'tokenizer.ggml.scores': { t: 9, v: { tur: 6, ogeler: tokenler.map(() => 0.5) } },
    'tokenizer.chat_template': S('{% if enable_thinking %}<think>{% endif %}'),
    'split.count': U16(2),
    'split.no': U16(0),
  });
  const b = ggufOku(path.join(dir, 'a.gguf'));
  assert.deepEqual(
    [b.surum, b.mimari, b.ad, b.boyutEtiketi, b.baglam, b.dusunme, b.mmproj, b.havuzlama, b.parcaSayisi, b.parcaNo],
    [3, 'qwen3', 'Deneme 1B', '1B', 40960, true, false, null, 2, 0],
  );
  ggufYaz(path.join(dir, 'mm.gguf'), { 'general.architecture': S('clip'), 'general.name': S('Deneme 1B') });
  assert.equal(ggufOku(path.join(dir, 'mm.gguf')).mmproj, true);
  ggufYaz(path.join(dir, 'emb.gguf'), { 'general.architecture': S('bert'), 'bert.pooling_type': U32(1), 'bert.context_length': U32(512) });
  assert.deepEqual([ggufOku(path.join(dir, 'emb.gguf')).havuzlama, ggufOku(path.join(dir, 'emb.gguf')).dusunme], [1, false]);
  write(path.join(dir, 'x.gguf'), 'merhaba dünya');
  assert.throws(() => ggufOku(path.join(dir, 'x.gguf')), /GGUF dosyası değil/);
  write(path.join(dir, 'kesik.gguf'), Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(5), metin('general.architecture')]));
  assert.throws(() => ggufOku(path.join(dir, 'kesik.gguf')), /yarım/);
  assert.deepEqual(parcaAdi('Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf'), { kok: 'Qwen4-35B-A3B-UD-Q4_K_M', no: 2, sayi: 2 });
  assert.equal(parcaAdi('Qwen3.5-9B-Q4_K_M.gguf'), null);
});

/**
 * K1.5'in hızlı (9B) ve yüksek (Qwen4, iki parça + mmproj) modelleri küçük sahte dosyalarla; katalog kurulu katalog
 * olarak yazılır (sürümü uygulamanınkinden yeni: o kullanılır).
 */
function sahteKatalog(inst: Install, kaynak: string): { katalog: Katalog; dosyalar: Record<string, Buffer> } {
  const k = structuredClone(bundledKatalog());
  k.surum = '2099.1.1';
  const dosyalar: Record<string, Buffer> = {};
  for (const id of ['qwen3.5-9b-q4km', 'qwen4-35b-a3b-q4km', 'qwen3-embedding-0.6b-q8']) {
    const m = k.modeller.find((x) => x.id === id)!;
    m.boyutYaklasik = false;
    for (const d of m.dosyalar) {
      const data = Buffer.concat([Buffer.from(`${id}/${d.ad}\n`), randomBytes(1000 + Math.floor(Math.random() * 3000))]);
      d.boyut = data.length;
      d.sha256 = sha(data);
      dosyalar[`${id}/${d.ad}`] = data;
      // Qwen4 kimlik adlı klasörde; 9B dosyaları başka bir klasörde (mmproj-F16.gguf boyutla ayırt edilir)
      write(id === 'qwen4-35b-a3b-q4km' ? path.join(kaynak, id, d.ad) : path.join(kaynak, 'karisik', d.ad), data);
    }
  }
  write(path.join(inst.modelsDir, 'katalog.json'), JSON.stringify(k));
  return { katalog: k, dosyalar };
}

test('hazır modeller: katalogdakiler tanınır, kullanılanlar kopyalanır (SHA-256), olmayan roller atlanır, plan eldekilerle', async () => {
  const base = tmp();
  const inst = emptyInstall(path.join(base, 'kok'));
  const kaynak = path.join(base, 'E-modeller');
  const { katalog, dosyalar } = sahteKatalog(inst, kaynak);
  // embedding: boyutu tutmayan (yarım) kopya · katalogda olmayan bir GGUF
  write(path.join(kaynak, 'eski', katalog.modeller.find((m) => m.id === 'qwen3-embedding-0.6b-q8')!.dosyalar[0]!.ad), 'yarim');
  ggufYaz(path.join(kaynak, 'rastgele.gguf'), { 'general.architecture': S('llama') });
  // embedding'in sağlam kopyası da var ama embedding rolü bu kurulumda verilmedi: K1.5 embedding'i kullanır → alınır
  const logs: string[] = [];

  // Deneme: dosyalara dokunulmaz
  const d = await modelleriYerlestir({ inst, kaynaklar: [kaynak], katman: 'K1.5', deneme: true, log: (l) => logs.push(l) });
  assert.deepEqual(d.modeller.map((m) => [m.id, m.roller.join('+'), m.eksik.length]).sort(), [
    ['qwen3-embedding-0.6b-q8', 'embedding', 0],
    ['qwen3.5-9b-q4km', 'hizli', 0],
    ['qwen4-35b-a3b-q4km', 'yuksek', 0],
  ]);
  assert.equal(d.dosyalar.length, 6);
  assert.ok(d.dosyalar.every((x) => x.durum === 'yeni'));
  assert.deepEqual([...d.bosRoller].sort(), ['ana', 'derin', 'rerank', 'yedek']);
  assert.deepEqual(d.taninmayan.map((f) => path.basename(f)), ['rastgele.gguf']);
  assert.equal(d.boyutTutmayan.length, 1);
  assert.ok(logs.some((l) => l.includes('ana: kendi modeli yok; yerine yuksek')), logs.join('\n'));
  assert.equal(gerekenAlan(d, false), Object.values(dosyalar).reduce((s, b) => s + b.length, 0));
  assert.equal(gerekenAlan(d, true), 0, 'aynı diskte taşıma yer kaplamaz');
  assert.equal(existsSync(path.join(inst.modelsDir, 'kurulu.json')), false);

  // Gerçek: kopyalanır, kaynak yerinde kalır; kurulu.json elle, katman K1.5
  const r = await modelleriYerlestir({ inst, kaynaklar: [kaynak], katman: 'K1.5', log: quiet });
  assert.deepEqual(r.sayac, { yerinde: 0, var: 0, kopyalandi: 6, tasindi: 0 });
  for (const [rel, data] of Object.entries(dosyalar)) assert.ok(readFileSync(path.join(inst.modelsDir, ...rel.split('/'))).equals(data), rel);
  assert.ok(existsSync(path.join(kaynak, 'qwen4-35b-a3b-q4km', 'Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf')));
  const kurulu = JSON.parse(readFileSync(path.join(inst.modelsDir, 'kurulu.json'), 'utf8'));
  assert.deepEqual([kurulu.katman, kurulu.kaynak, kurulu.katalog, [...kurulu.modeller].sort()], ['K1.5', 'elle', '2099.1.1', ['qwen3-embedding-0.6b-q8', 'qwen3.5-9b-q4km', 'qwen4-35b-a3b-q4km']]);

  // Plan: Qwen4 ana'nın yerine geçer (yüksek aynı bölüm), hızlı 9B, rerank yok
  const planLog: string[] = [];
  const plan = regeneratePlan(inst, null, (l) => planLog.push(l))!;
  assert.equal(plan.roller.ana!.modelId, 'qwen4-35b-a3b-q4km');
  assert.equal(plan.roller.yuksek!.sunucuAdi, 'yerel-ana');
  assert.equal(plan.roller.hizli!.modelId, 'qwen3.5-9b-q4km');
  assert.deepEqual([plan.zincirler.hizli, plan.zincirler.sohbet, plan.zincirler.rerank], [['hizli', 'ana'], ['ana'], []]);
  assert.deepEqual(readSavedPlan(inst)!.eksik!.map((e) => e.rol).sort(), ['ana', 'derin', 'rerank', 'yedek']);
  assert.ok(planLog.some((l) => /rerank\s+YOK: Qwen3-Reranker/.test(l)), planLog.join('\n'));
  const motorlar = JSON.parse(readFileSync(path.join(inst.serverDir, 'motor', 'motor.json'), 'utf8')).motorlar.map((m: { ad: string }) => m.ad);
  assert.deepEqual(motorlar, ['router', 'embedding']);
  assert.match(readFileSync(path.join(inst.serverDir, 'motor', 'modeller.ini'), 'utf8'), /\[ana\]\nmodel = .*qwen4-35b-a3b-q4km\/Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002\.gguf\nmmproj = /);

  // İkinci kez: hepsi zaten yerinde, kopyalanmaz
  const r2 = await modelleriYerlestir({ inst, kaynaklar: [kaynak], log: quiet });
  assert.deepEqual([r2.katman, r2.sayac.var, r2.sayac.kopyalandi], ['K1.5', 6, 0]);
  // Model klasörünün kendisi kaynak verilirse dosyalar "yerinde"
  const r3 = await modelleriYerlestir({ inst, kaynaklar: [inst.modelsDir], log: quiet });
  assert.equal(r3.sayac.yerinde, 6);

  // İçeriği farklı ama boyutu aynı dosya: SHA-256 tutmaz, yarım dosya kalmaz
  const bozukKaynak = path.join(base, 'bozuk');
  const dokuz = katalog.modeller.find((m) => m.id === 'qwen3.5-9b-q4km')!.dosyalar.find((x) => x.rol === 'model')!;
  write(path.join(bozukKaynak, dokuz.ad), Buffer.alloc(dokuz.boyut, 7));
  const baskaKlasor = path.join(base, 'baska-modeller');
  await assert.rejects(modelleriYerlestir({ inst, kaynaklar: [bozukKaynak], modelDir: baskaKlasor, log: quiet }), /SHA-256 katalogdakiyle tutmuyor/);
  assert.deepEqual(readdirSync(path.join(baskaKlasor, 'qwen3.5-9b-q4km')), []);
});

test('elle rol: katalogda olmayan GGUF (bölünmüş + mmproj) taşınır, yerel model ve rol ataması yazılır, plan onu kullanır', async () => {
  const base = tmp();
  const inst = emptyInstall(path.join(base, 'kok'));
  const elle = path.join(base, 'elle');
  const ortak = { 'general.architecture': S('llama'), 'general.name': S('Benim Model'), 'llama.context_length': U32(16384) };
  ggufYaz(path.join(elle, 'Benim Model-00001-of-00002.gguf'), { ...ortak, 'tokenizer.chat_template': S('<think></think>'), 'split.count': U16(2), 'split.no': U16(0) });
  ggufYaz(path.join(elle, 'Benim Model-00002-of-00002.gguf'), { 'split.count': U16(2), 'split.no': U16(1) });
  ggufYaz(path.join(elle, 'mmproj-benim.gguf'), { 'general.architecture': S('clip'), 'general.name': S('Benim Model') });
  ggufYaz(path.join(elle, 'mmproj-baska.gguf'), { 'general.architecture': S('clip'), 'general.name': S('Başka') });
  ggufYaz(path.join(base, 'emb', 'embed.gguf'), { 'general.architecture': S('bert'), 'bert.pooling_type': U32(1), 'bert.context_length': U32(2048) });

  assert.throws(() => parseAtamalar(['bilinmeyen=x.gguf']), /"<rol>=<dosya>"/);
  assert.throws(() => parseAtamalar(['ana']), /"<rol>=<dosya>"/);
  // İkinci parça verilse de model ilk parçadan tanınır
  const atamalar = parseAtamalar([`ana=${path.join(elle, 'Benim Model-00002-of-00002.gguf')}`, `embedding="${path.join(base, 'emb', 'embed.gguf')}"`]);
  const logs: string[] = [];
  const r = await modelleriYerlestir({ inst, kaynaklar: [], atamalar, katman: 'K0', tasi: true, log: (l) => logs.push(l) });
  assert.deepEqual(r.sayac, { yerinde: 0, var: 0, kopyalandi: 0, tasindi: 4 });
  assert.equal(existsSync(path.join(elle, 'Benim Model-00001-of-00002.gguf')), false, 'taşındı');
  assert.ok(existsSync(path.join(elle, 'mmproj-baska.gguf')), 'adı tutmayan mmproj alınmadı');
  // Dosya adındaki boşluk katalog kuralına uygun hâle gelir; parça adlandırması korunur
  assert.deepEqual(readdirSync(path.join(inst.modelsDir, 'yerel-benim-model')).sort(), ['Benim_Model-00001-of-00002.gguf', 'Benim_Model-00002-of-00002.gguf', 'mmproj-benim.gguf']);

  const k = kuruluKatalog(inst)!;
  const m = k.modeller.find((x) => x.id === 'yerel-benim-model')!;
  assert.deepEqual([m.ad, m.aile, m.tur, m.yerelBaglam, m.dusunme, m.gorsel, m.dosyalar.map((x) => x.rol)], ['Benim Model', 'llama', 'sohbet', 16384, true, true, ['model', 'parca', 'mmproj']]);
  assert.equal(k.modeller.find((x) => x.id === 'yerel-embed')!.tur, 'embedding');
  const yerel = JSON.parse(readFileSync(path.join(inst.serverDir, 'motor', 'yerel-ayar.json'), 'utf8'));
  // K0 ana bağlamı modelin desteklediğine (16384), embedding 8192 → 2048 indirilir
  assert.deepEqual(yerel.roller, { ana: { model: 'yerel-benim-model', baglam: 16384, gorsel: true }, embedding: { model: 'yerel-embed', baglam: 2048 } });

  const plan = regeneratePlan(inst, null, quiet)!;
  assert.equal(plan.roller.ana!.modelId, 'yerel-benim-model');
  assert.equal(plan.roller.embedding!.modelId, 'yerel-embed');
  assert.equal(plan.roller.rerank, undefined);
  const ini = readFileSync(path.join(inst.serverDir, 'motor', 'modeller.ini'), 'utf8');
  assert.match(ini, /\[ana\]\nmodel = .*yerel-benim-model\/Benim_Model-00001-of-00002\.gguf\nmmproj = .*mmproj-benim\.gguf\nctx-size = 16384\n/);
  assert.match(ini, /reasoning-budget = -1/);

  // Aynı dosya yeniden verilirse (artık model klasöründe) kimlik korunur, dosyalar yerinde
  const r2 = await modelleriYerlestir({
    inst,
    kaynaklar: [],
    atamalar: parseAtamalar([`ana=${path.join(inst.modelsDir, 'yerel-benim-model', 'Benim_Model-00001-of-00002.gguf')}`]),
    log: quiet,
  });
  assert.deepEqual([r2.katman, r2.sayac.yerinde], ['K0', 3]);
  assert.deepEqual(kuruluKatalog(inst)!.modeller.filter((x) => x.id.startsWith('yerel-')).map((x) => x.id).sort(), ['yerel-benim-model', 'yerel-embed']);

  // Rolün türüyle uyuşmayan katalog modeli reddedilir; olmayan dosya reddedilir
  await assert.rejects(modelleriYerlestir({ inst, kaynaklar: [], atamalar: parseAtamalar([`ana=${path.join(base, 'yok.gguf')}`]), log: quiet }), /dosya yok/);
});

test('görsel üretim modeli: GGUF + safetensors VAE tanınır, rolü olmadan alınır, plan görsel bölümünü yazar; eksikse ya da kapatıldıysa alınmaz', async () => {
  const base = tmp();
  const inst = emptyInstall(path.join(base, 'kok'));
  const kaynak = path.join(base, 'E-modeller');
  const k = structuredClone(bundledKatalog());
  k.surum = '2099.1.1';
  const z = k.modeller.find((m) => m.id === 'z-image-turbo-q4k')!;
  assert.deepEqual(z.dosyalar.map((d) => d.rol), ['model', 'metin-kodlayici', 'vae']);
  for (const d of z.dosyalar) {
    const data = Buffer.concat([Buffer.from(`${z.id}/${d.ad}\n`), randomBytes(500)]);
    d.boyut = data.length;
    d.sha256 = sha(data);
    write(path.join(kaynak, z.id, d.ad), data);
  }
  write(path.join(inst.modelsDir, 'katalog.json'), JSON.stringify(k));
  // Katalogda olmayan safetensors (başka bir görsel modeli) sessizce atlanır
  write(path.join(kaynak, 'baska', 'sdxl.safetensors'), 'x');

  const logs: string[] = [];
  const d = await modelleriYerlestir({ inst, kaynaklar: [kaynak], katman: 'K0', deneme: true, log: (l) => logs.push(l) });
  assert.deepEqual(d.modeller.map((m) => [m.id, m.roller.length, m.gorselUretim, m.eksik.length]), [['z-image-turbo-q4k', 0, true, 0]]);
  assert.deepEqual(d.dosyalar.map((x) => path.basename(x.hedef)).sort(), ['Qwen3-4B-Instruct-2507-Q4_K_M.gguf', 'ae.safetensors', 'z_image_turbo-Q4_K.gguf']);
  assert.deepEqual(d.taninmayan, []);
  assert.ok(logs.some((l) => l.includes('Z-Image Turbo') && l.includes('→ görsel üretimi')), logs.join('\n'));

  const r = await modelleriYerlestir({ inst, kaynaklar: [kaynak], katman: 'K0', log: quiet });
  assert.equal(r.sayac.kopyalandi, 3);
  assert.ok(existsSync(path.join(inst.modelsDir, z.id, 'ae.safetensors')));
  assert.deepEqual(JSON.parse(readFileSync(path.join(inst.modelsDir, 'kurulu.json'), 'utf8')).modeller, ['z-image-turbo-q4k']);
  regeneratePlan(inst, null, quiet);
  const g = readSavedPlan(inst)!.gorsel!;
  assert.equal(g.modelId, 'z-image-turbo-q4k');
  assert.equal(g.dosyalar.vae, path.join(inst.modelsDir, z.id, 'ae.safetensors'));
  assert.match(g.program, /^\$\{motor\}\\gorsel\\sd-cli\.exe$/);

  // VAE yoksa model eksik: hiçbir dosyası alınmaz
  const inst2 = emptyInstall(path.join(base, 'kok2'));
  write(path.join(inst2.modelsDir, 'katalog.json'), JSON.stringify(k));
  const eksikKaynak = path.join(base, 'eksik');
  for (const dd of z.dosyalar.filter((x) => x.rol !== 'vae')) write(path.join(eksikKaynak, z.id, dd.ad), readFileSync(path.join(kaynak, z.id, dd.ad)));
  const logs2: string[] = [];
  const d2 = await modelleriYerlestir({ inst: inst2, kaynaklar: [eksikKaynak], katman: 'K0', deneme: true, log: (l) => logs2.push(l) });
  assert.deepEqual(d2.modeller.map((m) => m.eksik), [['ae.safetensors']]);
  assert.equal(d2.dosyalar.length, 0);
  assert.ok(logs2.some((l) => l.includes('EKSİK PARÇA (ae.safetensors)')), logs2.join('\n'));

  // Yerel ayarla kapatıldıysa alınmaz
  write(path.join(inst2.serverDir, 'motor', 'yerel-ayar.json'), JSON.stringify({ bicim: 1, gorselUretim: false }));
  const d3 = await modelleriYerlestir({ inst: inst2, kaynaklar: [kaynak], katman: 'K0', deneme: true, log: quiet });
  assert.deepEqual(d3.modeller.map((m) => [m.gorselUretim, m.eksik.length]), [[false, 0]]);
  assert.equal(d3.dosyalar.length, 0);
});
