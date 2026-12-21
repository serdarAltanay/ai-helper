// Bu bilgisayarda hazır duran model dosyalarını (GGUF) kuruluma almak: model paketi olmadan, yolu elle vererek.
//
//   yonga-kurulum modeller-ekle E:\modeller [--model yuksek=E:\x\Qwen4-…-00001-of-00002.gguf] [--tasi] [--dene]
//   kur … --model-yolu E:\modeller [--model ana=<dosya>] [--tasi]
//
// 1. Verilen klasörlerde (3 kat derine kadar) ve dosyalarda *.gguf (görsel üretim modelinin VAE'si için *.safetensors)
//    aranır.
// 2. Katalogdaki modeller dosya adı + boyutla tanınır. Aynı adlı dosyaları (ör. iki modelin mmproj-F16.gguf'u) model
//    kimliği adlı klasör ya da boyut ayırt eder. Bölünmüş modelin bütün parçaları olmalı; mmproj isteğe bağlıdır.
// 3. Katalogda olmayan dosya yalnızca bir role elle verilirse alınır (--model <rol>=<dosya>). Mimari, bağlam, düşünme
//    desteği ve parçalar GGUF başlığından okunur; model "yerel-…" kimliğiyle <kök>\modeller\yerel-modeller.json'a
//    yazılır. Aynı klasörde başlığındaki adı modelinkiyle aynı olan mmproj varsa görsel girdi de açılır.
// 4. Katmanda ya da elle bir rolde kullanılan modeller <model klasörü>\<model kimliği>\<dosya> düzenine kopyalanır
//    (katalogda özeti varsa doğrulanır) ya da taşınır (aynı diskte anında; başka diskte kopyalanıp doğrulandıktan
//    sonra kaynak silinir). Yerinde ya da hedefte aynı boyutta olan dosyaya dokunulmaz. Kullanılmayan model kopyalanmaz.
// 5. Elle rol atamaları sunucu\motor\yerel-ayar.json'a, katman ve klasör kurulu.json'a yazılır. Motor planı sonra
//    eldeki modellerle üretilir (sunucu-kur.ts regeneratePlan); bütün rollerin modeli olması gerekmez.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { detectHardware, diskInfo } from './donanim.ts';
import { ggufOku, parcaAdi, parcaDosyaAdi } from './gguf.ts';
import {
  bundledKatalog,
  dosyaDiskte,
  findTier,
  motorPlani,
  parseKatalog,
  parseYerelAyar,
  readKatalog,
  readYerelAyar,
  ROLLER,
  suggestTier,
  TUR,
  yerelAyarYolu,
  type Katalog,
  type KatalogDosya,
  type KatalogModel,
  type RolAdi,
  type YerelAyar,
  type YerelRolAyari,
} from './katalog.ts';
import type { Install } from './layout.ts';
import { compareVersions, PackageError } from './manifest.ts';
import { readInstalledModels, type InstalledModels } from './paketler.ts';

type Log = (s: string) => void;
export const YEREL_MODELLER_DOSYASI = 'yerel-modeller.json';
const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
const ayniYol = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function yazAtomik(file: string, data: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

// ------------------------------------------------------------------ kurulu katalog (+ elle eklenenler)

export function readYerelModeller(modelsDir: string): KatalogModel[] {
  const f = path.join(modelsDir, YEREL_MODELLER_DOSYASI);
  if (!existsSync(f)) return [];
  let j: { bicim?: unknown; modeller?: unknown };
  try {
    j = JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')) as typeof j;
  } catch (err) {
    throw new PackageError(`${f} okunamadı: ${(err as Error).message}`);
  }
  if (j?.bicim !== 1 || !Array.isArray(j.modeller)) throw new PackageError(`${f}: "bicim": 1 ve "modeller" dizisi gerekli.`);
  return j.modeller as KatalogModel[];
}

/** Katalog + elle eklenen modeller; birlikte doğrulanır (aynı kimlik iki kez olamaz). */
export function yerelModelleriEkle(k: Katalog, yerel: KatalogModel[], kaynak = YEREL_MODELLER_DOSYASI): Katalog {
  if (!yerel.length) return k;
  return parseKatalog(JSON.stringify({ ...k, modeller: [...k.modeller, ...yerel] }), kaynak);
}

/** <kök>\modeller\katalog.json + yerel-modeller.json. Katalog yoksa null. */
export function kuruluKatalog(inst: Install): Katalog | null {
  const f = path.join(inst.modelsDir, 'katalog.json');
  if (!existsSync(f)) return null;
  return yerelModelleriEkle(readKatalog(f), readYerelModeller(inst.modelsDir), `${f} + ${YEREL_MODELLER_DOSYASI}`);
}

/** Kurulu katalog ile uygulamanın kataloğundan yeni olanı (elle eklenenler hariç). */
function guncelKatalog(modelsDir: string | null): Katalog {
  const b = bundledKatalog();
  const f = modelsDir ? path.join(modelsDir, 'katalog.json') : null;
  if (!f || !existsSync(f)) return b;
  const k = readKatalog(f);
  return compareVersions(k.surum, b.surum) >= 0 ? k : b;
}

// ------------------------------------------------------------------ tarama ve tanıma

/** Model dosyası: GGUF; görsel üretim modelinin VAE'si safetensors (katalogda olmayan safetensors alınmaz). */
const MODEL_DOSYASI = /\.(gguf|safetensors)$/i;

/** Klasörlerde (3 kat derine kadar) ve verilen dosyalarda model dosyaları. Var olmayan yol hata. */
export function ggufBul(kaynaklar: string[]): string[] {
  const out = new Map<string, string>();
  const ekle = (p: string) => out.set(p.toLowerCase(), p);
  const gez = (dir: string, kat: number) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isFile() && MODEL_DOSYASI.test(e.name)) ekle(p);
      else if (e.isDirectory() && kat < 3) gez(p, kat + 1);
    }
  };
  for (const k of kaynaklar) {
    const p = path.resolve(k);
    if (!existsSync(p)) throw new PackageError(`Model yolu yok: ${p}`);
    if (statSync(p).isDirectory()) gez(p, 0);
    else if (MODEL_DOSYASI.test(p)) ekle(p);
    else throw new PackageError(`Model dosyası değil (GGUF ya da safetensors): ${p}`);
  }
  return [...out.values()].sort();
}

export interface Eslesme {
  model: KatalogModel;
  /** dosya adı (katalogdaki) → kaynak yol */
  dosyalar: Map<string, string>;
  /** Çalışması için eksik (model/parça) dosyalar */
  eksik: string[];
  /** Katalogda yok; GGUF başlığından elle eklendi */
  yerel: boolean;
}

export interface Tarama {
  eslesen: Eslesme[];
  /** Katalogda olmayan ya da hangi modelin olduğu ayırt edilemeyen dosyalar (rol verilmezse alınmaz) */
  taninmayan: string[];
  /** Adı katalogdakiyle aynı, boyutu farklı (yarım kopya ya da başka nicemleme) */
  boyutTutmayan: string[];
}

export function katalogdaTani(k: Katalog, dosyalar: string[]): Tarama {
  const byId = new Map<string, Eslesme>();
  const taninmayan: string[] = [];
  const boyutTutmayan: string[] = [];
  for (const f of dosyalar) {
    const ad = path.basename(f).toLowerCase();
    const size = statSync(f).size;
    const klasor = path.basename(path.dirname(f)).toLowerCase();
    const adaylar = k.modeller.flatMap((m) => m.dosyalar.filter((d) => d.ad.toLowerCase() === ad).map((d) => ({ m, d })));
    const c =
      adaylar.find((x) => x.m.id === klasor) ??
      adaylar.find((x) => !x.m.boyutYaklasik && x.d.boyut === size) ??
      (adaylar.length === 1 ? adaylar[0] : undefined);
    if (!c) {
      // Katalogda olmayan safetensors (ör. başka bir görsel modeli) sessizce atlanır: bir role verilemez
      if (/\.gguf$/i.test(f)) taninmayan.push(f);
      continue;
    }
    if (c.m.boyutYaklasik ? size === 0 : c.d.boyut !== size) {
      boyutTutmayan.push(`${f} (${size} bayt; ${c.m.id} için ${c.d.boyut})`);
      continue;
    }
    const e = byId.get(c.m.id) ?? { model: c.m, dosyalar: new Map<string, string>(), eksik: [], yerel: false };
    if (!e.dosyalar.has(c.d.ad)) e.dosyalar.set(c.d.ad, f);
    byId.set(c.m.id, e);
  }
  const eslesen = [...byId.values()];
  for (const e of eslesen) e.eksik = e.model.dosyalar.filter((d) => d.rol !== 'mmproj' && !e.dosyalar.has(d.ad)).map((d) => d.ad);
  return { eslesen, taninmayan, boyutTutmayan };
}

/** Katalog dosya adı kuralına uyan ad (boşluk, parantez vb. alt çizgi olur; parça adlandırması korunur). */
const guvenliAd = (ad: string) => ad.replace(/[^\w.+-]/g, '_');
const kimlikKoku = (s: string) =>
  s
    .toLowerCase()
    .replace(/\.gguf$/i, '')
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '') || 'model';

/**
 * Katalogda olmayan bir GGUF'tan model kaydı (elle verilen rol için). Bölünmüşse bütün parçalar aranır. eskiId:
 * aynı dosya daha önce eklendiyse kimliği korunur.
 */
export function yerelModel(dosya: string, rol: RolAdi, kullanilan: Set<string>, uyari: (s: string) => void, eskiId?: string): Eslesme {
  const verilen = path.resolve(dosya);
  const dir = path.dirname(verilen);
  const p = parcaAdi(path.basename(verilen));
  const parcalar = p ? Array.from({ length: p.sayi }, (_, i) => path.join(dir, parcaDosyaAdi(p.kok, i + 1, p.sayi))) : [verilen];
  const ilk = parcalar[0]!;
  if (!existsSync(ilk)) throw new PackageError(`${dosya}: bölünmüş modelin ilk parçası yok (${path.basename(ilk)}).`);
  const b = ggufOku(ilk);
  if (b.mmproj) throw new PackageError(`${dosya}: görsel kodlayıcı (mmproj) dosyası; role modelin kendisini verin.`);
  if (b.parcaSayisi > 1 && !p) throw new PackageError(`${dosya}: ${b.parcaSayisi} parçalı GGUF ama adı "-00001-of-0000${b.parcaSayisi}.gguf" biçiminde değil.`);
  if (p && b.parcaSayisi !== p.sayi) throw new PackageError(`${dosya}: adı ${p.sayi} parça diyor, başlığı ${b.parcaSayisi}.`);
  const tur = TUR[rol];
  const ad = path.basename(ilk);
  if (tur === 'sohbet' && b.havuzlama !== null) uyari(`${ad} embedding/rerank modeline benziyor (pooling_type ${b.havuzlama}); ${rol} rolüne verildi.`);
  if (tur === 'embedding' && b.havuzlama === 4) uyari(`${ad} rerank modeline benziyor; embedding rolüne verildi.`);
  if (tur === 'rerank' && b.havuzlama !== 4) uyari(`${ad} rerank modeline benzemiyor (pooling_type ${b.havuzlama ?? 'yok'}); rerank rolüne verildi.`);

  let id = eskiId;
  if (!id) {
    const kok = `yerel-${kimlikKoku(p ? p.kok : ad)}`.slice(0, 60).replace(/[-.]+$/, '');
    id = kok;
    for (let i = 2; kullanilan.has(id); i++) id = `${kok}-${i}`;
  }
  kullanilan.add(id);

  const map = new Map<string, string>();
  const dosyalar: KatalogDosya[] = [];
  const eksik: string[] = [];
  parcalar.forEach((x, i) => {
    if (!existsSync(x)) {
      eksik.push(path.basename(x));
      return;
    }
    const a = guvenliAd(path.basename(x));
    map.set(a, x);
    dosyalar.push({ ad: a, rol: i === 0 ? 'model' : 'parca', boyut: statSync(x).size, sha256: null });
  });
  // Görsel kodlayıcı: aynı klasörde, başlığındaki model adı aynı olan mmproj
  let mmproj: string | null = null;
  if (tur === 'sohbet' && b.ad) {
    for (const e of readdirSync(dir)) {
      if (!/mmproj.*\.gguf$/i.test(e)) continue;
      try {
        const mb = ggufOku(path.join(dir, e));
        if (mb.mmproj && mb.ad === b.ad) {
          mmproj = path.join(dir, e);
          break;
        }
      } catch {
        // okunamayan dosya atlanır
      }
    }
  }
  if (mmproj) {
    const a = guvenliAd(path.basename(mmproj));
    map.set(a, mmproj);
    dosyalar.push({ ad: a, rol: 'mmproj', boyut: statSync(mmproj).size, sha256: null });
  }
  const model: KatalogModel = {
    id,
    ad: b.ad ?? (p ? p.kok : ad.replace(/\.gguf$/i, '')),
    aile: b.mimari ?? 'bilinmiyor',
    tur,
    lisans: 'bilinmiyor (elle eklendi)',
    kaynak: dir,
    parametre: b.boyutEtiketi ?? '?',
    yerelBaglam: b.baglam && b.baglam > 0 ? b.baglam : 32768,
    dusunme: tur === 'sohbet' && b.dusunme,
    gorsel: !!mmproj,
    dogrulandi: false,
    dosyalar,
    ornekleme: {},
    not: `Elle eklendi (${new Date().toISOString().slice(0, 10)}): GGUF mimarisi ${b.mimari ?? '?'}${b.baglam ? '' : ', bağlam başlıkta yok (32768 varsayıldı)'}.`,
  };
  return { model, dosyalar: map, eksik, yerel: true };
}

// ------------------------------------------------------------------ yerleştirme

export interface ModelAtamasi {
  rol: RolAdi;
  yol: string;
}

/** "--model yuksek=E:\x.gguf" değerleri. */
export function parseAtamalar(degerler: string[]): ModelAtamasi[] {
  return degerler.map((v) => {
    const i = v.indexOf('=');
    const rol = v.slice(0, Math.max(0, i)).trim().toLowerCase() as RolAdi;
    if (i < 1 || !ROLLER.includes(rol) || !v.slice(i + 1).trim()) {
      throw new PackageError(`--model ${v}: "<rol>=<dosya>" biçiminde olmalı (roller: ${ROLLER.join(', ')}).`);
    }
    return { rol, yol: v.slice(i + 1).trim().replace(/^"|"$/g, '') };
  });
}

type Durum = 'yerinde' | 'var' | 'yeni';
export interface YerlesenDosya {
  kaynak: string;
  hedef: string;
  boyut: number;
  durum: Durum;
}
export interface YerlesenModel {
  id: string;
  ad: string;
  yerel: boolean;
  /** Bu modeli kullanacak roller (katman + elle atama); boşsa (ve görsel üretimi değilse) kopyalanmaz */
  roller: RolAdi[];
  /** Katmanın görsel üretim modeli (yerel ayarla kapatılmadıysa): rolü olmasa da alınır */
  gorselUretim: boolean;
  bayt: number;
  /** Eksik parçalar: model kullanılamaz */
  eksik: string[];
}

/** Kopyalanacak model: bir rolde ya da görsel üretiminde kullanılıyor ve eksik dosyası yok. */
export const alinacakMi = (m: YerlesenModel): boolean => (m.roller.length > 0 || m.gorselUretim) && !m.eksik.length;

export interface YerlestirmeSecenekleri {
  /** null: kurulum yok (sihirbaz önizlemesi); deneme kipinde çalışır, modelDir verilmeli. */
  inst: Install | null;
  kaynaklar: string[];
  atamalar?: ModelAtamasi[];
  modelDir?: string | null;
  /** true: taşı (aynı diskte anında) · false: kopyala */
  tasi?: boolean;
  katman?: string | null;
  /** Yalnızca ne yapılacağını yazar; dosyaya dokunmaz. */
  deneme?: boolean;
  log: Log;
}

export interface YerlestirmeSonucu {
  katman: string;
  modelDir: string;
  modeller: YerlesenModel[];
  dosyalar: YerlesenDosya[];
  /** Bu katmanda modeli bulunmayan roller (sistem onlarsız çalışır) */
  bosRoller: RolAdi[];
  taninmayan: string[];
  boyutTutmayan: string[];
  sayac: { yerinde: number; var: number; kopyalandi: number; tasindi: number };
}

/** Kopyalama için gereken boş yer (taşımada aynı disk 0). */
export function gerekenAlan(s: Pick<YerlestirmeSonucu, 'dosyalar' | 'modelDir'>, tasi: boolean): number {
  const kok = path.parse(s.modelDir).root.toLowerCase();
  return s.dosyalar.filter((d) => d.durum === 'yeni' && !(tasi && path.parse(d.kaynak).root.toLowerCase() === kok)).reduce((t, d) => t + d.boyut, 0);
}

async function yerlestir(src: string, dest: string, sha256: string | null, tasi: boolean, log: Log): Promise<'kopyalandi' | 'tasindi'> {
  mkdirSync(path.dirname(dest), { recursive: true });
  if (tasi) {
    try {
      rmSync(dest, { force: true });
      renameSync(src, dest);
      return 'tasindi';
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    }
  }
  const boyut = statSync(src).size;
  const t0 = Date.now();
  const buyuk = boyut >= 200e6;
  if (buyuk) log(`  ${path.basename(dest)} (${gb(boyut)}) ${tasi ? 'başka diske taşınıyor (kopyala, doğrula, kaynağı sil)' : 'kopyalanıyor'}…`);
  const tmp = `${dest}.yaziliyor`;
  const h = sha256 ? createHash('sha256') : null;
  let size = 0;
  const tap = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      h?.update(chunk);
      size += chunk.length;
      cb(null, chunk);
    },
  });
  await pipeline(createReadStream(src), tap, createWriteStream(tmp));
  if (size !== boyut || (h && h.digest('hex') !== sha256)) {
    rmSync(tmp, { force: true });
    throw new PackageError(`${src}: kopya doğrulanamadı (${size !== boyut ? 'boyut' : 'SHA-256 katalogdakiyle'} tutmuyor).`);
  }
  rmSync(dest, { force: true });
  renameSync(tmp, dest);
  if (tasi) rmSync(src);
  if (buyuk) log(`    tamam, ${(boyut / 1e6 / Math.max(0.001, (Date.now() - t0) / 1000)).toFixed(0)} MB/sn${h ? ' (SHA-256 doğrulandı)' : ''}`);
  return tasi ? 'tasindi' : 'kopyalandi';
}

/** Elle atamaları yerel-ayar.json'a işler (bağlam modelin desteklediğine indirilir). Doğrulanmış yeni ayar. */
function atamalariIsle(mevcut: YerelAyar | undefined, k: Katalog, katman: string, atamalar: { rol: RolAdi; model: KatalogModel }[], kaynak: string): YerelAyar | undefined {
  if (!atamalar.length) return mevcut;
  const y: YerelAyar = structuredClone(mevcut ?? { bicim: 1 });
  const t = findTier(k, katman);
  y.roller ??= {};
  for (const { rol, model: m } of atamalar) {
    const ra = t.roller[rol];
    const cur: YerelRolAyari = { ...(y.roller[rol] ?? {}), model: m.id };
    const baglam = cur.baglam ?? (ra && !('ayni' in ra) ? ra.baglam : undefined);
    if (baglam !== undefined && baglam > m.yerelBaglam) cur.baglam = m.yerelBaglam;
    if (TUR[rol] === 'sohbet' && m.gorsel && m.dosyalar.some((d) => d.rol === 'mmproj')) cur.gorsel = true;
    else delete cur.gorsel;
    y.roller[rol] = cur;
  }
  return parseYerelAyar(JSON.stringify(y), kaynak);
}

/**
 * Tarar, tanır, rolleri belirler; deneme değilse dosyaları model klasörüne kopyalar/taşır ve kurulu.json,
 * katalog.json, yerel-modeller.json, yerel-ayar.json'u yazar. Motor planını üretmez (regeneratePlan).
 */
export async function modelleriYerlestir(o: YerlestirmeSecenekleri): Promise<YerlestirmeSonucu> {
  const { inst, log } = o;
  const deneme = o.deneme || !inst;
  const atamalar = o.atamalar ?? [];
  const onceki: InstalledModels | null = inst ? readInstalledModels(inst) : null;
  const temel = guncelKatalog(inst?.modelsDir ?? null);
  const mevcutYerel = inst ? readYerelModeller(inst.modelsDir) : [];
  const katman = findTier(temel, o.katman ?? onceki?.katman ?? suggestTier(temel, detectHardware(inst?.root)).katman.ad).ad;
  if (!inst && !o.modelDir) throw new PackageError('Önizleme için model klasörü verilmeli.');
  const modelDir = path.resolve(o.modelDir ?? onceki?.modelDir ?? inst!.modelsDir);
  if (onceki && !ayniYol(onceki.modelDir, modelDir)) {
    log(`UYARI: önceki model klasörü (${onceki.modelDir}) bu planda kullanılmayacak; oradaki modeller de gerekiyorsa onu da kaynak olarak verin.`);
  }

  // Elle atanan dosyanın bölünmüş parçaları ve yanındaki mmproj'lar da taranır
  const ekler: string[] = [];
  for (const a of atamalar) {
    const yol = path.resolve(a.yol);
    if (!existsSync(yol)) throw new PackageError(`--model ${a.rol}: dosya yok: ${yol}`);
    const dir = path.dirname(yol);
    const p = parcaAdi(path.basename(yol));
    for (const e of readdirSync(dir)) {
      const q = parcaAdi(e);
      if (/mmproj.*\.gguf$/i.test(e) || (p && q && q.kok === p.kok && q.sayi === p.sayi)) ekler.push(path.join(dir, e));
    }
  }
  const tarama = katalogdaTani(temel, ggufBul([...o.kaynaklar, ...atamalar.map((a) => a.yol), ...ekler]));

  // Elle atamalar: katalogdaki model ya da GGUF başlığından yerel model
  const kullanilan = new Set([...temel.modeller.map((m) => m.id), ...mevcutYerel.map((m) => m.id)]);
  const rolAtamalari: { rol: RolAdi; model: KatalogModel }[] = [];
  for (const a of atamalar) {
    const yol = path.resolve(a.yol);
    const p = parcaAdi(path.basename(yol));
    const ilk = p ? path.join(path.dirname(yol), parcaDosyaAdi(p.kok, 1, p.sayi)) : yol;
    let e = tarama.eslesen.find((x) => [...x.dosyalar.values()].some((v) => ayniYol(v, ilk)));
    if (e && e.model.tur !== TUR[a.rol]) throw new PackageError(`--model ${a.rol}: ${e.model.ad} bir ${e.model.tur} modeli; ${a.rol} rolü ${TUR[a.rol]} ister.`);
    if (!e) {
      const boyut = existsSync(ilk) ? statSync(ilk).size : -1;
      const eski = mevcutYerel.find((m) => m.tur === TUR[a.rol] && m.dosyalar.some((d) => d.rol === 'model' && d.ad === guvenliAd(path.basename(ilk)) && d.boyut === boyut));
      e = yerelModel(ilk, a.rol, kullanilan, (u) => log(`UYARI: ${u}`), eski?.id);
      const alinan = new Set([...e.dosyalar.values()].map((v) => v.toLowerCase()));
      tarama.taninmayan = tarama.taninmayan.filter((t) => !alinan.has(t.toLowerCase()));
      tarama.eslesen.push(e);
    }
    rolAtamalari.push({ rol: a.rol, model: e.model });
  }

  const yeniYerel = tarama.eslesen.filter((e) => e.yerel).map((e) => e.model);
  const yerelModeller = [...mevcutYerel.filter((m) => !yeniYerel.some((y) => y.id === m.id)), ...yeniYerel];
  const katalog = yerelModelleriEkle(temel, yerelModeller);
  const yerelAyar = atamalariIsle(inst ? readYerelAyar(inst) : undefined, katalog, katman, rolAtamalari, inst ? yerelAyarYolu(inst) : 'yerel-ayar.json');
  const t = findTier(katalog, katman);

  // Rol → model (katman + yerel ayar); derin "ayni: ana" ise ana'nın modeli
  const rolModeli = (r: RolAdi): string | undefined => {
    const y = yerelAyar?.roller?.[r]?.model;
    if (y) return y;
    const ra = t.roller[r];
    return ra && !('ayni' in ra) ? ra.model : undefined;
  };
  const kullanim = new Map<string, RolAdi[]>();
  for (const r of ROLLER) {
    const id = rolModeli(r);
    if (id) kullanim.set(id, [...(kullanim.get(id) ?? []), r]);
  }
  // Görsel üretimi bir rol değil (ayrı süreç, sd-cli): katmanın modeli, yerel ayarla kapatılmadıysa
  const gorselId = yerelAyar?.gorselUretim === false ? null : (t.gorselUretim?.model ?? null);

  const modeller: YerlesenModel[] = [];
  const dosyalar: YerlesenDosya[] = [];
  for (const e of tarama.eslesen) {
    const roller = kullanim.get(e.model.id) ?? [];
    const bayt = [...e.dosyalar.values()].reduce((s, f) => s + statSync(f).size, 0);
    const m: YerlesenModel = { id: e.model.id, ad: e.model.ad, yerel: e.yerel, roller, gorselUretim: e.model.id === gorselId, bayt, eksik: e.eksik };
    modeller.push(m);
    if (!alinacakMi(m)) continue;
    for (const [ad, kaynak] of e.dosyalar) {
      const hedef = path.join(modelDir, e.model.id, ad);
      const boyut = statSync(kaynak).size;
      const durum: Durum = ayniYol(kaynak, hedef) ? 'yerinde' : existsSync(hedef) && statSync(hedef).size === boyut ? 'var' : 'yeni';
      dosyalar.push({ kaynak, hedef, boyut, durum });
    }
  }
  const kullanilabilir = new Set(modeller.filter(alinacakMi).map((m) => m.id));
  // Yerleştirmeden sonraki plan (aynı hesap: regeneratePlan); bağlam/tür hatası varsa dosyalara dokunmadan durur
  const diskte = dosyaDiskte();
  const sonraki = motorPlani(katalog, katman, {
    modelDir,
    ...(yerelAyar ? { yerel: yerelAyar } : {}),
    dosyaVar: (d, m) => (kullanilabilir.has(m.id) && m.dosyalar.find((x) => x.ad === d.ad)?.rol !== 'mmproj') || diskte(d, m) || dosyalar.some((x) => ayniYol(x.hedef, d.yol)),
  });
  const bosRoller = sonraki.eksik.map((e) => e.rol);

  // --- özet
  log(`Katman ${katman} — ${t.baslik}; model klasörü ${modelDir}`);
  const kullanimi = (m: YerlesenModel) => [...m.roller, ...(m.gorselUretim ? ['görsel üretimi'] : [])];
  for (const m of [...modeller].sort((a, b) => kullanimi(b).length - kullanimi(a).length)) {
    const ne = m.eksik.length
      ? `EKSİK PARÇA (${m.eksik.join(', ')}): kullanılamaz`
      : kullanimi(m).length
        ? `→ ${kullanimi(m).join(', ')}`
        : 'bu katmanda kullanılmıyor, alınmayacak (rol vermek için --model <rol>=<dosya>)';
    log(`  ${m.ad}${m.yerel ? ' [katalogda yok, elle]' : ''}  ${gb(m.bayt)}  ${ne}`);
  }
  if (!modeller.length) log('  Tanınan model yok.');
  for (const f of tarama.taninmayan) log(`  tanınmadı, alınmayacak: ${f} (bir role vermek için --model <rol>=<dosya>)`);
  for (const f of tarama.boyutTutmayan) log(`  boyutu tutmuyor, alınmayacak: ${f}`);
  if (sonraki.eksik.length) log(`  Modeli olmayan roller: ${sonraki.eksik.map((e) => `${e.rol} (${e.modelAdi})`).join(', ')} — sistem eldekilerle çalışır.`);
  for (const n of sonraki.notlar) log(`  not: ${n}`);
  const sayac = { yerinde: 0, var: 0, kopyalandi: 0, tasindi: 0 };
  const sonuc: YerlestirmeSonucu = { katman, modelDir, modeller, dosyalar, bosRoller, taninmayan: tarama.taninmayan, boyutTutmayan: tarama.boyutTutmayan, sayac };
  if (deneme) return sonuc;

  // --- yer denetimi ve dosyalar
  const gerek = gerekenAlan(sonuc, !!o.tasi);
  mkdirSync(modelDir, { recursive: true });
  const bos = diskInfo(modelDir);
  if (bos && gerek > bos.bosMiB * 1048576 * 0.99) {
    throw new PackageError(`${modelDir} diskinde ${gb(bos.bosMiB * 1048576)} boş; kopyalanacak modeller ${gb(gerek)}. Başka disk: --model-klasoru <klasör>${o.tasi ? '' : '; aynı diskteyse --tasi yer kaplamaz'}.`);
  }
  const sha = (hedef: string) => {
    const id = path.basename(path.dirname(hedef));
    return katalog.modeller.find((m) => m.id === id)?.dosyalar.find((d) => d.ad === path.basename(hedef))?.sha256 ?? null;
  };
  for (const d of dosyalar) {
    if (d.durum !== 'yeni') {
      sayac[d.durum]++;
      continue;
    }
    sayac[await yerlestir(d.kaynak, d.hedef, sha(d.hedef), !!o.tasi, log)]++;
  }
  const parca = [sayac.tasindi && `${sayac.tasindi} taşındı`, sayac.kopyalandi && `${sayac.kopyalandi} kopyalandı`, sayac.var && `${sayac.var} zaten vardı`, sayac.yerinde && `${sayac.yerinde} yerinde`].filter(Boolean);
  log(`Model dosyaları: ${parca.join(', ') || 'yok'}.`);

  // --- kayıtlar
  const katFile = path.join(inst.modelsDir, 'katalog.json');
  if (!existsSync(katFile) || readKatalog(katFile).surum !== temel.surum) yazAtomik(katFile, JSON.stringify(temel, null, 2) + '\n');
  if (yerelModeller.length) yazAtomik(path.join(inst.modelsDir, YEREL_MODELLER_DOSYASI), JSON.stringify({ bicim: 1, aciklama: 'Elle eklenen (katalogda olmayan) modeller; yonga-kurulum modeller-ekle yazar.', modeller: yerelModeller }, null, 2) + '\n');
  if (yerelAyar && rolAtamalari.length) {
    yazAtomik(yerelAyarYolu(inst), JSON.stringify(yerelAyar, null, 2) + '\n');
    log(`Rol atamaları yazıldı: ${yerelAyarYolu(inst)} (${rolAtamalari.map((a) => `${a.rol} = ${a.model.id}`).join(', ')})`);
  }
  const kurulu: InstalledModels & { kaynak: string } = {
    katman,
    katalog: temel.surum,
    modelDir,
    modeller: [...new Set([...(onceki && ayniYol(onceki.modelDir, modelDir) ? (onceki.modeller ?? []) : []), ...kullanilabilir])],
    tarih: new Date().toISOString(),
    kaynak: 'elle',
  };
  yazAtomik(path.join(inst.modelsDir, 'kurulu.json'), JSON.stringify(kurulu, null, 1));
  return sonuc;
}
