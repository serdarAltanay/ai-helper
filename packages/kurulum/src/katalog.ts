// Model kataloğu (katalog.json) ve ondan üretilen motor planı:
//   - llama-server router ön ayarı (sunucu\motor\modeller.ini): ana / hizli / yuksek / derin / yedek sohbet modelleri
//     (efor başına farklı boyutta model: hızlı küçük, yüksek güçlü, derin en güvenilir; aynı model tek bölümde)
//   - motor.json: router + embedding + rerank süreçleri (denetleyici çalıştırır, motor.ts)
//   - Gateway'e tanımlanacak model sunucuları ve profil zincirleri (kurulum Yönetim API'siyle yazar)
//
//   - plan.json'daki "gorsel" bölümü: metinden görsel üretimi (stable-diffusion.cpp, motor paketindeki gorsel\sd-cli.exe);
//     dosyaları yoksa görsel üretimi kapalıdır, sohbet etkilenmez
//
// Model dosyaları <model klasörü>\<model kimliği>\<dosya> düzeninde durur (aynı adlı mmproj-F16.gguf'lar çakışmasın).
// GPU yerleşimini llama-server'ın --fit seçeneği yapar (varsayılan açık): bağlam uzunluğu sabit verilir, katman ve
// MoE uzmanları belleğe sığmayınca kendiliğinden RAM'e taşınır. Böylece aynı katalog farklı PC'lerde çalışır.
import { existsSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PackageError } from './manifest.ts';
import type { Donanim } from './donanim.ts';
import type { Install } from './layout.ts';
import type { MotorTanimi } from './motor.ts';

export type ModelTuru = 'sohbet' | 'embedding' | 'rerank' | 'gorsel-uretim';
/**
 * Sohbet rolleri ve eforlar: ana = normal (sohbet/ajan) · hizli = hızlı efor (yoksa ana, düşünme kapalı) ·
 * yuksek = yüksek efor (yoksa ana) · derin = derin efor (yoksa ana) · yedek = farklı aile, zincirde ana'dan sonra.
 */
export type RolAdi = 'ana' | 'hizli' | 'yuksek' | 'derin' | 'yedek' | 'embedding' | 'rerank';
export const ROLLER: RolAdi[] = ['ana', 'hizli', 'yuksek', 'derin', 'yedek', 'embedding', 'rerank'];
type SohbetRolu = 'ana' | 'hizli' | 'yuksek' | 'derin' | 'yedek';
const SOHBET_ROLLERI: SohbetRolu[] = ['ana', 'hizli', 'yuksek', 'derin', 'yedek'];
const KV = ['f16', 'q8_0', 'q4_0'] as const;

export interface KatalogDosya {
  ad: string;
  /**
   * model: yüklenen dosya (parçalıysa ilk parça) · mmproj: görsel kodlayıcı · parca: bölünmüş GGUF'un diğer parçaları ·
   * metin-kodlayici / vae: görsel üretim modelinin metin kodlayıcısı ve görüntü çözücüsü
   */
  rol: 'model' | 'mmproj' | 'parca' | 'metin-kodlayici' | 'vae';
  boyut: number;
  sha256: string | null;
  /**
   * İndirme adresi: Hugging Face'te sabitlenmiş sürüm (…/resolve/<commit>/<yol>), böylece aynı adres hep aynı baytları
   * verir. Yalnızca internetli bilgisayardaki scripts/modelleri-indir.ts kullanır; kurulu sistem internete çıkmaz.
   */
  url?: string;
}

export interface KatalogModel {
  id: string;
  ad: string;
  aile: string;
  tur: ModelTuru;
  lisans: string;
  kaynak: string;
  parametre: string;
  yerelBaglam: number;
  dusunme: boolean;
  gorsel: boolean;
  dogrulandi: boolean;
  boyutYaklasik?: boolean;
  dosyalar: KatalogDosya[];
  ornekleme: Record<string, number>;
  /** Görsel üretim modelinin (tur gorsel-uretim) sd-cli varsayılanları */
  uretim?: GorselUretimAyari;
  not?: string;
}

export interface GorselUretimAyari {
  adim: number;
  cfg: number;
  genislik: number;
  yukseklik: number;
  /** Üretim için GPU'da gereken boş bellek; yoksa dil modeli üretim süresince boşaltılır (Gateway). */
  gerekenVramMiB: number;
  /** sd-cli'ye eklenecek argümanlar */
  ek?: string[];
}

export interface RolAyari {
  model: string;
  baglam: number;
  /** Eşzamanlı istek (llama-server slotu); her slot `baglam` uzunluğunda. */
  paralel?: number;
  kv?: (typeof KV)[number];
  gorsel?: boolean;
  /** otomatik: --fit karar verir · cpu: tamamen işlemcide (GPU'yu sohbet modeline bırakır) */
  yerlesim?: 'otomatik' | 'cpu';
}
export type KatmanRolu = RolAyari | { ayni: 'ana' };

export interface Katman {
  ad: string;
  baslik: string;
  enAz: { vramGiB: number; ramGiB: number };
  /** Router'da aynı anda yüklü kalabilecek sohbet modeli sayısı. */
  modelsMax: number;
  /** Router yeni model yüklerken GPU'da bu kadar boş yer kalmıyorsa en az kullanılanı boşaltır. */
  bellekPayiMiB?: number;
  /**
   * --fit'in GPU'da boş bırakacağı pay (llama.cpp varsayılanı 1024). 8 GB kartta varsayılan pay, ekranın tuttuğu
   * ~0,7 GB ile birlikte modelin bir kısmını işlemciye itiyor ve üretim hızı üçte bir düşüyor (RTX 4060 dizüstü:
   * 1024 → 20 tok/s, 256 → 30 tok/s, -ngl 99 ile aynı). Verilmezse 512.
   */
  fitPayiMiB?: number;
  dogrulandi: boolean;
  roller: { ana: RolAyari; hizli?: RolAyari; yuksek?: RolAyari; derin?: KatmanRolu; yedek?: RolAyari; embedding: RolAyari; rerank: RolAyari };
  /** Metinden görsel üretimi modeli (tur gorsel-uretim). Dosyaları yoksa görsel üretimi kapalıdır. */
  gorselUretim?: { model: string };
  alternatifler?: string[];
  notlar?: string[];
}

export interface Katalog {
  bicim: 1;
  surum: string;
  aciklama?: string;
  modeller: KatalogModel[];
  katmanlar: Katman[];
}

export const TUR: Record<RolAdi, ModelTuru> = { ana: 'sohbet', hizli: 'sohbet', yuksek: 'sohbet', derin: 'sohbet', yedek: 'sohbet', embedding: 'embedding', rerank: 'rerank' };
export const ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;

export function parseKatalog(text: string, kaynak = 'katalog.json'): Katalog {
  let k: Katalog;
  try {
    k = JSON.parse(text.replace(/^﻿/, '')) as Katalog;
  } catch (err) {
    throw new PackageError(`${kaynak} okunamadı: ${(err as Error).message}`);
  }
  const bad = (msg: string) => new PackageError(`${kaynak}: ${msg}`);
  if (!k || k.bicim !== 1 || !Array.isArray(k.modeller) || !Array.isArray(k.katmanlar)) throw bad('"bicim": 1, "modeller" ve "katmanlar" gerekli.');
  const models = new Map<string, KatalogModel>();
  for (const m of k.modeller) {
    if (!m || typeof m.id !== 'string' || !ID.test(m.id)) throw bad(`geçersiz model kimliği: ${JSON.stringify(m?.id)}`);
    if (models.has(m.id)) throw bad(`model kimliği iki kez kullanılmış: ${m.id}`);
    if (!['sohbet', 'embedding', 'rerank', 'gorsel-uretim'].includes(m.tur)) throw bad(`${m.id}: tur sohbet | embedding | rerank | gorsel-uretim olmalı.`);
    const uretimMi = m.tur === 'gorsel-uretim';
    const dosyaRolleri: KatalogDosya['rol'][] = uretimMi ? ['model', 'metin-kodlayici', 'vae'] : ['model', 'mmproj', 'parca'];
    if (!Array.isArray(m.dosyalar) || m.dosyalar.filter((d) => d.rol === 'model').length !== 1) throw bad(`${m.id}: tam olarak bir "model" dosyası olmalı.`);
    for (const d of m.dosyalar) {
      if (typeof d.ad !== 'string' || !(uretimMi ? /^[\w.+-]+\.(gguf|safetensors)$/i : /^[\w.+-]+\.gguf$/i).test(d.ad)) throw bad(`${m.id}: geçersiz dosya adı ${JSON.stringify(d.ad)}`);
      if (!dosyaRolleri.includes(d.rol)) throw bad(`${m.id}/${d.ad}: rol ${dosyaRolleri.join(' | ')} olmalı.`);
      if (!Number.isInteger(d.boyut) || d.boyut <= 0) throw bad(`${m.id}/${d.ad}: boyut pozitif tam sayı olmalı.`);
      if (d.sha256 !== null && !/^[0-9a-f]{64}$/.test(d.sha256)) throw bad(`${m.id}/${d.ad}: sha256 64 onaltılık karakter ya da null olmalı.`);
      // http yalnızca bu bilgisayardaki bir sunucu için (denemeler, yerel ayna)
      if (d.url !== undefined && (typeof d.url !== 'string' || !/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])\S+$/.test(d.url))) {
        throw bad(`${m.id}/${d.ad}: url https:// ile başlayan bir adres olmalı.`);
      }
    }
    if (uretimMi) {
      const u = m.uretim;
      const pozitif = (x: unknown) => Number.isInteger(x) && (x as number) > 0;
      if (!u || ![u.adim, u.genislik, u.yukseklik, u.gerekenVramMiB].every(pozitif) || !(typeof u.cfg === 'number' && u.cfg > 0)) {
        throw bad(`${m.id}: uretim { adim, cfg, genislik, yukseklik, gerekenVramMiB } gerekli.`);
      }
      if (u.ek !== undefined && (!Array.isArray(u.ek) || !u.ek.every((x) => typeof x === 'string'))) throw bad(`${m.id}: uretim.ek metin dizisi olmalı.`);
    } else if (!Number.isInteger(m.yerelBaglam) || m.yerelBaglam <= 0) throw bad(`${m.id}: yerelBaglam pozitif tam sayı olmalı.`);
    models.set(m.id, m);
  }
  const tiers = new Set<string>();
  for (const t of k.katmanlar) {
    if (!t || typeof t.ad !== 'string' || !/^K\d+(\.\d)?$/.test(t.ad)) throw bad(`geçersiz katman adı: ${JSON.stringify(t?.ad)}`);
    if (tiers.has(t.ad)) throw bad(`katman iki kez tanımlı: ${t.ad}`);
    tiers.add(t.ad);
    if (!(t.enAz?.vramGiB >= 0) || !(t.enAz?.ramGiB > 0)) throw bad(`${t.ad}: enAz.vramGiB ve enAz.ramGiB gerekli.`);
    if (!Number.isInteger(t.modelsMax) || t.modelsMax < 1) throw bad(`${t.ad}: modelsMax en az 1 olmalı.`);
    if (t.fitPayiMiB !== undefined && !(Number.isInteger(t.fitPayiMiB) && t.fitPayiMiB >= 0 && t.fitPayiMiB <= 16384)) throw bad(`${t.ad}: fitPayiMiB 0–16384 olmalı.`);
    for (const r of ['ana', 'embedding', 'rerank'] as const) if (!t.roller?.[r]) throw bad(`${t.ad}: "${r}" rolü gerekli.`);
    if (t.gorselUretim !== undefined && models.get(t.gorselUretim?.model)?.tur !== 'gorsel-uretim') {
      throw bad(`${t.ad}.gorselUretim: katalogda görsel üretim modeli yok: ${JSON.stringify(t.gorselUretim?.model)}`);
    }
    for (const r of ROLLER) {
      const ra = t.roller[r];
      if (!ra) continue;
      if ('ayni' in ra) {
        if (r !== 'derin' || ra.ayni !== 'ana') throw bad(`${t.ad}.${r}: "ayni" yalnızca derin rolünde ve "ana" değeriyle kullanılabilir.`);
        continue;
      }
      const m = models.get(ra.model);
      if (!m) throw bad(`${t.ad}.${r}: katalogda olmayan model ${ra.model}`);
      if (m.tur !== TUR[r]) throw bad(`${t.ad}.${r}: ${m.id} ${m.tur} modeli; bu rol ${TUR[r]} ister.`);
      if (!Number.isInteger(ra.baglam) || ra.baglam < 1024 || ra.baglam > m.yerelBaglam) throw bad(`${t.ad}.${r}: baglam 1024–${m.yerelBaglam} arası olmalı.`);
      if (ra.paralel !== undefined && (!Number.isInteger(ra.paralel) || ra.paralel < 1 || ra.paralel > 16)) throw bad(`${t.ad}.${r}: paralel 1–16 olmalı.`);
      if (ra.kv !== undefined && !KV.includes(ra.kv)) throw bad(`${t.ad}.${r}: kv ${KV.join(' | ')} olmalı.`);
      if (ra.gorsel && !m.dosyalar.some((d) => d.rol === 'mmproj')) throw bad(`${t.ad}.${r}: ${m.id} için mmproj dosyası yok.`);
    }
  }
  return k;
}

/** Uygulamayla gelen katalog (bu dosyanın yanındaki katalog.json). */
export function bundledKatalog(): Katalog {
  const file = new URL('./katalog.json', import.meta.url);
  return parseKatalog(readFileSync(file, 'utf8'), 'katalog.json (uygulama)');
}

export function readKatalog(file: string): Katalog {
  return parseKatalog(readFileSync(file, 'utf8'), file);
}

export function findModel(k: Katalog, id: string): KatalogModel {
  const m = k.modeller.find((x) => x.id === id);
  if (!m) throw new PackageError(`Katalogda olmayan model: ${id}`);
  return m;
}

export function findTier(k: Katalog, ad: string): Katman {
  const t = k.katmanlar.find((x) => x.ad.toLowerCase() === ad.toLowerCase());
  if (!t) throw new PackageError(`Bilinmeyen katman: ${ad} (katmanlar: ${k.katmanlar.map((x) => x.ad).join(', ')})`);
  return t;
}

// ------------------------------------------------------------------ yerel motor ayarı

/**
 * Bu bilgisayara özel motor ayarları: <kök>\sunucu\motor\yerel-ayar.json. Katalogdaki katmanın üstüne uygulanır;
 * model paketi güncellense de korunur (katalog.json paketle değişir, bu dosya değişmez). Ayar rehberi:
 * docs/MODEL-AYARI.md. Uygulamak için: yonga-kurulum modeller-kur
 */
export type EkDeger = string | number | boolean;
export interface YerelRolAyari {
  /** Rolde katalogdaki başka bir model (dosyaları kurulu olmalı; ör. K1.5'te ana = derin'deki 27B) */
  model?: string;
  /** Görsel girdi (mmproj); model değiştirilince verilmezse kapalı */
  gorsel?: boolean;
  baglam?: number;
  kv?: (typeof KV)[number];
  paralel?: number;
  /** Örnekleme (temp, top-p, top-k, min-p, presence-penalty …): katalogdaki model değerlerinin üstüne */
  ornekleme?: Record<string, number>;
  /** Ek llama-server ayarları: sohbet rollerinde ön ayar (INI) anahtarı, embedding/rerank'ta --anahtar değer */
  ek?: Record<string, EkDeger>;
}
export interface YerelAyar {
  bicim: 1;
  aciklama?: string;
  fitPayiMiB?: number;
  modelsMax?: number;
  bellekPayiMiB?: number;
  /**
   * Motor portlarının ilki: router bu porttan, embedding +1, rerank +2 (varsayılan 8800). Bu portlar bilgisayarda başka
   * bir programca kullanılıyorsa değiştirin (kurulumda: --motor-portu).
   */
  motorPortu?: number;
  /** Bütün sohbet modellerine (ön ayarın [*] bölümü) ek ayarlar */
  genel?: Record<string, EkDeger>;
  roller?: Partial<Record<RolAdi, YerelRolAyari>>;
  /**
   * false: görsel üretimi kapalı (dosyaları kurulu olsa da). GPU'su dil modeline yetmeyen çok kullanıcılı sunucuda
   * görsel üretimi sohbet modelini bir dakika kadar boşaltır; bunu istemeyen yönetici kapatır.
   */
  gorselUretim?: boolean;
}
export const YEREL_AYAR_DOSYASI = 'yerel-ayar.json';

/** Kurulumun yönettiği anahtarlar: kimlik, yol, port ve bağlam/paralel (bunlar baglam/paralel alanlarıyla verilir). */
const YASAK_EK = new Set([
  'model', 'm', 'mmproj', 'ctx-size', 'c', 'parallel', 'np', 'load-on-startup', 'host', 'port', 'alias', 'a',
  'models-preset', 'models-max', 'models-dir', 'api-key', 'api-key-file', 'webui', 'no-webui', 'embedding', 'reranking', 'pooling',
]);
const ANAHTAR = /^[a-z][a-z0-9-]{0,63}$/;

function ekDenetle(ek: unknown, yer: string, bad: (m: string) => Error): Record<string, EkDeger> {
  if (ek === undefined) return {};
  if (!ek || typeof ek !== 'object' || Array.isArray(ek)) throw bad(`${yer}: nesne olmalı ({ "anahtar": değer }).`);
  for (const [k, v] of Object.entries(ek)) {
    if (!ANAHTAR.test(k)) throw bad(`${yer}: geçersiz anahtar "${k}" (llama-server seçeneğinin baştaki -- olmadan uzun adı, ör. "n-cpu-moe").`);
    if (YASAK_EK.has(k)) throw bad(`${yer}: "${k}" kurulumun yönettiği bir ayar${k === 'ctx-size' || k === 'c' ? ' (bağlam için "baglam" alanını kullanın)' : k === 'parallel' || k === 'np' ? ' ("paralel" alanını kullanın)' : ''}.`);
    const ok = typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 512 && !/[\r\n]/.test(v));
    if (!ok) throw bad(`${yer}.${k}: değer metin (tek satır), sayı ya da true/false olmalı.`);
  }
  return ek as Record<string, EkDeger>;
}

export function parseYerelAyar(text: string, kaynak = YEREL_AYAR_DOSYASI): YerelAyar {
  let y: YerelAyar;
  try {
    y = JSON.parse(text.replace(/^﻿/, '')) as YerelAyar;
  } catch (err) {
    throw new PackageError(`${kaynak} okunamadı: ${(err as Error).message}`);
  }
  const bad = (msg: string) => new PackageError(`${kaynak}: ${msg}`);
  if (!y || y.bicim !== 1) throw bad('"bicim": 1 gerekli.');
  const tam = (v: unknown, min: number, max: number) => v === undefined || (Number.isInteger(v) && (v as number) >= min && (v as number) <= max);
  if (!tam(y.fitPayiMiB, 0, 16384)) throw bad('fitPayiMiB 0–16384 olmalı.');
  if (!tam(y.modelsMax, 1, 8)) throw bad('modelsMax 1–8 olmalı.');
  if (!tam(y.bellekPayiMiB, 0, 1048576)) throw bad('bellekPayiMiB 0–1048576 olmalı.');
  if (!tam(y.motorPortu, 1024, 65533)) throw bad('motorPortu 1024–65533 arasında tam sayı olmalı (router bu port, embedding +1, rerank +2).');
  if (y.gorselUretim !== undefined && typeof y.gorselUretim !== 'boolean') throw bad('gorselUretim true ya da false olmalı.');
  ekDenetle(y.genel, 'genel', bad);
  if (y.roller !== undefined && (!y.roller || typeof y.roller !== 'object')) throw bad('roller nesne olmalı.');
  for (const [r, ra] of Object.entries(y.roller ?? {})) {
    if (!ROLLER.includes(r as RolAdi)) throw bad(`bilinmeyen rol "${r}" (${ROLLER.join(', ')}).`);
    if (!ra || typeof ra !== 'object') throw bad(`roller.${r} nesne olmalı.`);
    if (ra.model !== undefined && (typeof ra.model !== 'string' || !ID.test(ra.model))) throw bad(`roller.${r}.model geçersiz model kimliği.`);
    if (ra.gorsel !== undefined && typeof ra.gorsel !== 'boolean') throw bad(`roller.${r}.gorsel true ya da false olmalı.`);
    if (!tam(ra.baglam, 1024, 10_485_760)) throw bad(`roller.${r}.baglam 1024 ya da üstü tam sayı olmalı.`);
    if (!tam(ra.paralel, 1, 16)) throw bad(`roller.${r}.paralel 1–16 olmalı.`);
    if (ra.kv !== undefined && !KV.includes(ra.kv)) throw bad(`roller.${r}.kv ${KV.join(' | ')} olmalı.`);
    if (ra.ornekleme !== undefined) {
      if (!ra.ornekleme || typeof ra.ornekleme !== 'object') throw bad(`roller.${r}.ornekleme nesne olmalı.`);
      for (const [k, v] of Object.entries(ra.ornekleme)) {
        if (!ANAHTAR.test(k) || typeof v !== 'number' || !Number.isFinite(v)) throw bad(`roller.${r}.ornekleme.${k}: sayı olmalı.`);
      }
    }
    ekDenetle(ra.ek, `roller.${r}.ek`, bad);
  }
  return y;
}

const iniDeger = (v: EkDeger) => (typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v));

export function yerelAyarYolu(inst: Install): string {
  return path.join(inst.serverDir, 'motor', YEREL_AYAR_DOSYASI);
}

/** <kök>\sunucu\motor\yerel-ayar.json (yoksa undefined; bozuksa hata: yanlış ayarla motor başlatılmaz). */
export function readYerelAyar(inst: Install): YerelAyar | undefined {
  const f = yerelAyarYolu(inst);
  if (!existsSync(f)) return undefined;
  return parseYerelAyar(readFileSync(f, 'utf8'), f);
}

// ------------------------------------------------------------------ motor planı

export interface MotorPortlari {
  router: number;
  embedding: number;
  rerank: number;
}
export const VARSAYILAN_FIT_PAYI_MIB = 512;
export const VARSAYILAN_PORTLAR: MotorPortlari = { router: 8800, embedding: 8801, rerank: 8802 };

/** Motor portlarının ilki verildiyse ardışık üç port; yoksa varsayılanlar. */
export function motorPortlari(ilk?: number): MotorPortlari {
  return ilk ? { router: ilk, embedding: ilk + 1, rerank: ilk + 2 } : VARSAYILAN_PORTLAR;
}

/** Gateway'e model sunucusu olarak tanımlanacak bir rol. */
export interface PlanRolu {
  rol: RolAdi;
  /** Gateway'deki sunucu adı. */
  sunucuAdi: string;
  baseUrl: string;
  /** İstekteki "model" alanı (router'da ön ayar bölümü, tekli süreçte --alias). */
  model: string;
  modelId: string;
  modelAdi: string;
  aile: string;
  tur: ModelTuru;
  baglam: number;
  paralel: number;
  dusunme: boolean;
  motor: string;
}

export interface PlanDosyasi {
  modelId: string;
  ad: string;
  /** Kurulumdaki tam yol. */
  yol: string;
  boyut: number;
  sha256: string | null;
}

/** Dosyası bulunmadığı için plana girmeyen rol. */
export interface EksikModel {
  rol: RolAdi;
  modelId: string;
  modelAdi: string;
  /** Bulunmayan dosyalar (model kimliği\dosya). */
  dosyalar: string[];
  kaynak: string;
}

export interface MotorPlani {
  katman: Katman;
  /** modeller.ini içeriği */
  ini: string;
  /** motor.json içeriği (yer tutucular denetleyicide açılır) */
  motorDosyasi: { bicim: 1; motorlar: Partial<MotorTanimi>[] };
  /**
   * Plandaki roller. Dosyası olmayan model plana girmez (bkz. eksik): hiçbir rol garanti değildir. Sohbet modeli
   * varsa ana her zaman vardır (kendi modeli yoksa eldeki en iyi sohbet modeli ana olur); derin ayrı değilse ana'yı gösterir.
   */
  roller: Partial<Record<RolAdi, PlanRolu>>;
  /** Dosyası olmadığı için atlanan roller (PlanSecenekleri.dosyaVar verilmediyse hep boş). */
  eksik: EksikModel[];
  /** Eksik modeller yüzünden yapılan değişiklikler (ör. ana'nın yerine geçen model, kapanan görsel girdi). */
  notlar: string[];
  /** Metinden görsel üretimi (plan.json'a yazılır, Gateway okur); katmanda yoksa, kapatıldıysa ya da dosyası eksikse null. */
  gorsel: GorselPlanBolumu | null;
  /** Görsel üretim modelinin bulunmayan dosyaları (model kimliği\dosya). */
  gorselEksik: string[];
  dosyalar: PlanDosyasi[];
  toplamBoyut: number;
}

/** Motor paketinde sd-cli'nin yeri; ${motor} = kurulu motor klasörü (Gateway'e denetleyici YONGA_MOTOR_DIR ile verir). */
export const GORSEL_PROGRAMI = '${motor}\\gorsel\\sd-cli.exe';

/** plan.json'daki "gorsel" bölümü: Gateway'deki GorselPlani (apps/gateway/src/gorsel-uretim.ts). */
export interface GorselPlanBolumu {
  modelId: string;
  modelAdi: string;
  program: string;
  dosyalar: { model: string; metinKodlayici: string | null; vae: string | null };
  varsayilan: { adim: number; cfg: number; genislik: number; yukseklik: number };
  gerekenVramMiB: number;
  ek: string[];
}

/** Ana modelin dosyası yoksa yerine geçecek rollerin sırası (en güçlü genel modelden başlayarak). */
const ANA_YEDEK_SIRASI: SohbetRolu[] = ['yuksek', 'derin', 'hizli', 'yedek'];

export interface PlanSecenekleri {
  /** Model dosyalarının kökü: <kök>\<model kimliği>\<dosya> */
  modelDir: string;
  /** modeller.ini'nin motor.json'da görünecek yolu (yer tutuculu olabilir). */
  iniYolu?: string;
  portlar?: MotorPortlari;
  /** Mantıksal çekirdek sayısı (CPU'daki embedding/rerank iş parçacığı sayısı için). */
  cekirdek?: number;
  /** Bilgisayarın RAM'i, MiB (istem önbelleğinin üst sınırı için; verilmezse bu bilgisayarınki). */
  ramMiB?: number;
  /** false: ana model açılışta yüklenmez (deneme için). */
  anaAcilistaYuklensin?: boolean;
  /** Bu bilgisayara özel ayarlar (yerel-ayar.json) */
  yerel?: YerelAyar;
  /**
   * Dosya bu bilgisayarda var mı (kurulum ve denetim verir). Verilmezse bütün dosyalar var sayılır (paket üretimi,
   * testler). Verilirse dosyası olmayan model plana girmez; sistem eldeki modellerle çalışır.
   */
  dosyaVar?: (d: PlanDosyasi, m: KatalogModel) => boolean;
}

const fwd = (p: string) => p.replace(/\\/g, '/');

/**
 * PlanSecenekleri.dosyaVar için: dosya var ve boyutu katalogdakiyle aynı (boyutu yaklaşık modelde boş olmaması
 * yeter). Boyutu tutmayan dosyalar (yarım kopya) bozuk listesine eklenir ve yok sayılır.
 */
export function dosyaDiskte(bozuk?: string[]): (d: PlanDosyasi, m: KatalogModel) => boolean {
  return (d, m) => {
    let size: number;
    try {
      size = statSync(d.yol).size;
    } catch {
      return false;
    }
    if (size > 0 && (m.boyutYaklasik || size === d.boyut)) return true;
    bozuk?.push(`${d.yol} (${size} bayt, katalogda ${d.boyut})`);
    return false;
  };
}

export function modelFile(modelDir: string, m: KatalogModel, rol: KatalogDosya['rol'] = 'model'): string | null {
  const d = m.dosyalar.find((x) => x.rol === rol);
  return d ? path.join(modelDir, m.id, d.ad) : null;
}

/** Katmana yerel ayarı uygular (yalnızca bu bilgisayarda; katalog değişmez). */
function yereliUygula(k: Katalog, t0: Katman, y: YerelAyar | undefined): Katman {
  if (!y) return t0;
  const bad = (msg: string) => new PackageError(`${YEREL_AYAR_DOSYASI}: ${msg}`);
  const roller = { ...t0.roller };
  for (const [r, yr] of Object.entries(y.roller ?? {}) as [RolAdi, YerelRolAyari][]) {
    let ra = roller[r];
    const eklenebilir = r === 'hizli' || r === 'yuksek' || r === 'derin' || r === 'yedek';
    if ((!ra || 'ayni' in ra) && eklenebilir && yr.model) {
      // Katmanda yok (ya da derin = ana): bu bilgisayarda rolün kendi modeli olsun (dosyaları kurulu olmalı)
      const m = k.modeller.find((x) => x.id === yr.model);
      if (!m) throw bad(`roller.${r}.model: katalogda olmayan model ${yr.model}.`);
      ra = { model: m.id, baglam: Math.min(65536, m.yerelBaglam), kv: 'q8_0' };
    }
    if (!ra) throw bad(`${t0.ad} katmanında "${r}" rolü yok${eklenebilir ? ' (eklemek için "model" verin)' : ''}.`);
    if ('ayni' in ra) throw bad(`${t0.ad} katmanında derin ayrı model değil (ana ile aynı); ayarları "ana" altına yazın (ayrı model için "model" verin).`);
    let gorsel = ra.gorsel;
    if (yr.model !== undefined && yr.model !== ra.model) {
      const m = k.modeller.find((x) => x.id === yr.model);
      if (!m) throw bad(`roller.${r}.model: katalogda olmayan model ${yr.model} (katalogdakiler: ${k.modeller.filter((x) => x.tur === TUR[r]).map((x) => x.id).join(', ')}).`);
      if (m.tur !== TUR[r]) throw bad(`roller.${r}.model: ${m.id} ${m.tur} modeli; bu rol ${TUR[r]} ister.`);
      gorsel = false;
    }
    if (yr.gorsel !== undefined) gorsel = yr.gorsel;
    const model = yr.model ?? ra.model;
    if (gorsel && !k.modeller.find((x) => x.id === model)?.dosyalar.some((d) => d.rol === 'mmproj')) throw bad(`roller.${r}.gorsel: ${model} için mmproj dosyası yok.`);
    (roller as Record<string, RolAyari>)[r] = {
      ...ra,
      model,
      gorsel: gorsel ?? false,
      ...(yr.baglam !== undefined ? { baglam: yr.baglam } : {}),
      ...(yr.kv !== undefined ? { kv: yr.kv } : {}),
      ...(yr.paralel !== undefined ? { paralel: yr.paralel } : {}),
    };
  }
  return {
    ...t0,
    ...(y.fitPayiMiB !== undefined ? { fitPayiMiB: y.fitPayiMiB } : {}),
    ...(y.modelsMax !== undefined ? { modelsMax: y.modelsMax } : {}),
    ...(y.bellekPayiMiB !== undefined ? { bellekPayiMiB: y.bellekPayiMiB } : {}),
    roller,
  };
}

/**
 * llama-server'ın istem önbelleği (cache-ram, MiB): RAM'in sekizde biri, 256'nın katı, 512–16384 arası.
 * Önbellek, aynı uzun girişin (ajan, sohbete dönüş) yeniden işlenmesini önler. llama.cpp'nin varsayılanı 8192 MiB'dir:
 * sohbetler biriktikçe 16 GB RAM'li bilgisayarda RAM'in yarısına kadar büyüyebilir. (Görev Yöneticisi'nde model
 * sürecinin büyük "özel bellek"i önbellek değildir: Windows GPU'daki modeli de sürecin bellek taahhüdüne yazar.)
 */
export function istemOnbellegiMiB(ramMiB: number): number {
  return Math.min(16384, Math.max(512, Math.round(ramMiB / 8 / 256) * 256));
}

export function motorPlani(k: Katalog, katmanAdi: string, o: PlanSecenekleri): MotorPlani {
  const t = yereliUygula(k, findTier(k, katmanAdi), o.yerel);
  const yerelRol = (r: RolAdi) => o.yerel?.roller?.[r];
  const ports = o.portlar ?? motorPortlari(o.yerel?.motorPortu);
  const cores = o.cekirdek ?? os.availableParallelism();
  const auxThreads = Math.max(2, Math.min(8, Math.floor(cores / 4)));
  const routerUrl = `http://127.0.0.1:${ports.router}/v1`;

  const used = new Map<string, KatalogModel>();
  const take = (id: string) => {
    const m = findModel(k, id);
    used.set(m.id, m);
    return m;
  };

  // --- router ön ayarı (bölüm başına sıralı anahtar → değer; yerel ayar aynı anahtarı yerinde değiştirir)
  const genel = new Map<string, string>([
    ['jinja', 'true'],
    ['flash-attn', 'on'],
    ['fit', 'on'],
    ['fit-target', String(t.fitPayiMiB ?? VARSAYILAN_FIT_PAYI_MIB)],
    ['cache-ram', String(istemOnbellegiMiB(o.ramMiB ?? Math.round(os.totalmem() / 1048576)))],
    ['offline', 'true'],
  ]);
  for (const [key, v] of Object.entries(o.yerel?.genel ?? {})) genel.set(key, iniDeger(v));
  const lines: string[] = ['version = 1', '', '[*]', ...[...genel].map(([key, v]) => `${key} = ${v}`)];
  // --- dosyası olmayan modeller plana girmez
  const eksik: EksikModel[] = [];
  const notlar: string[] = [];
  const dosyaOf = (m: KatalogModel, d: KatalogDosya): PlanDosyasi => ({ modelId: m.id, ad: d.ad, yol: path.join(o.modelDir, m.id, d.ad), boyut: d.boyut, sha256: d.sha256 });
  /** Modelin çalışması için gereken (model + parça) dosyalardan bulunmayanlar. */
  const yoklar = (m: KatalogModel, roller: KatalogDosya['rol'][] = ['model', 'parca']) =>
    o.dosyaVar ? m.dosyalar.filter((d) => roller.includes(d.rol) && !o.dosyaVar!(dosyaOf(m, d), m)).map((d) => `${m.id}\\${d.ad}`) : [];
  const varMi = (rol: RolAdi, id: string): boolean => {
    const m = findModel(k, id);
    const y = yoklar(m);
    if (y.length) eksik.push({ rol, modelId: m.id, modelAdi: m.ad, dosyalar: y, kaynak: m.kaynak });
    return !y.length;
  };

  let chatRoles: { rol: SohbetRolu; ra: RolAyari }[] = [];
  for (const rol of SOHBET_ROLLERI) {
    let ra = t.roller[rol];
    if (!ra || 'ayni' in ra || !varMi(rol, ra.model)) continue;
    if (ra.gorsel && yoklar(findModel(k, ra.model), ['mmproj']).length) {
      notlar.push(`${rol}: görsel girdi kapalı (${ra.model} için mmproj dosyası yok)`);
      ra = { ...ra, gorsel: false };
    }
    chatRoles.push({ rol, ra });
  }
  if (chatRoles.length && !chatRoles.some((c) => c.rol === 'ana')) {
    // Ana modelin dosyası yok: eldeki en güçlü sohbet modeli ana olur (efor zincirleri ana'ya düşer).
    const yerine = ANA_YEDEK_SIRASI.map((r) => chatRoles.find((c) => c.rol === r)).find((c) => c)!;
    chatRoles = [{ rol: 'ana', ra: yerine.ra }, ...chatRoles];
    notlar.push(`ana: kendi modeli yok; yerine ${yerine.rol} rolünün modeli (${findModel(k, yerine.ra.model).ad}) kullanılıyor`);
  }
  if (!chatRoles.length) notlar.push('Hiç sohbet modeli yok: sohbet ve ajan çalışmaz (Gateway, web ve belgeler açılır). Model ekleyince modeller-kur çalıştırın.');

  const roller: Partial<Record<RolAdi, PlanRolu>> = {};
  /** Ön ayara yazılan bölümler: aynı model ikinci kez yüklenmesin (router'da model değişimi = diskten yeniden yükleme). */
  const bolumler: { rol: SohbetRolu; ra: RolAyari }[] = [];
  for (const { rol, ra } of chatRoles) {
    const ayni = bolumler.find((b) => b.ra.model === ra.model);
    if (ayni) {
      roller[rol] = { ...roller[ayni.rol]!, rol };
      continue;
    }
    bolumler.push({ rol, ra });
    const m = take(ra.model);
    if (ra.baglam > m.yerelBaglam) throw new PackageError(`${rol}: bağlam ${ra.baglam}, ${m.ad} en çok ${m.yerelBaglam} destekler.`);
    const paralel = ra.paralel ?? 1;
    const yr = yerelRol(rol);
    const s = new Map<string, string>();
    s.set('model', fwd(modelFile(o.modelDir, m)!));
    if (ra.gorsel) s.set('mmproj', fwd(modelFile(o.modelDir, m, 'mmproj')!));
    // Slot başına `baglam`: toplam bağlam paralel × baglam, birleşik KV kapalı (her slot kendi payını garanti alır).
    s.set('ctx-size', String(ra.baglam * paralel));
    s.set('parallel', String(paralel));
    if (paralel > 1) s.set('kv-unified', 'false');
    if (ra.kv && ra.kv !== 'f16') {
      s.set('cache-type-k', ra.kv);
      s.set('cache-type-v', ra.kv);
    }
    for (const [key, v] of Object.entries({ ...m.ornekleme, ...yr?.ornekleme })) s.set(key, String(v));
    // Düşünme bütçesini Gateway istek başına uygular (profil ayarları); sunucu tarafında sınır yok.
    if (m.dusunme) s.set('reasoning-budget', '-1');
    if (ra.yerlesim === 'cpu') s.set('n-gpu-layers', '0');
    for (const [key, v] of Object.entries(yr?.ek ?? {})) s.set(key, iniDeger(v));
    s.set('load-on-startup', String(rol === 'ana' && o.anaAcilistaYuklensin !== false));
    lines.push('', `[${rol}]`, ...[...s].map(([key, v]) => `${key} = ${v}`));
    roller[rol] = {
      rol,
      sunucuAdi: `yerel-${rol}`,
      baseUrl: routerUrl,
      model: rol,
      modelId: m.id,
      modelAdi: m.ad,
      aile: m.aile,
      tur: 'sohbet',
      baglam: ra.baglam,
      paralel,
      dusunme: m.dusunme,
      motor: 'router',
    };
  }
  if (!roller.derin && roller.ana) roller.derin = { ...roller.ana, rol: 'derin' };

  const routerArgs = [
    '--models-preset', o.iniYolu ?? '{sunucu}\\motor\\modeller.ini',
    '--models-max', String(t.modelsMax),
    ...(t.bellekPayiMiB ? ['--models-memory-margin', String(t.bellekPayiMiB)] : []),
    '--host', '127.0.0.1', '--port', String(ports.router),
    '--no-webui', '--offline',
  ];

  // --- embedding / rerank: ayrı küçük süreçler (RAG araması GPU'daki sohbet modelini boşaltmasın)
  const aux = (rol: 'embedding' | 'rerank', port: number): Partial<MotorTanimi> | null => {
    const ra = t.roller[rol];
    if (!varMi(rol, ra.model)) {
      notlar.push(`${rol} modeli yok: ${rol === 'embedding' ? 'belge araması (RAG) çalışmaz' : 'belge sonuçları yeniden sıralanmaz'}`);
      return null;
    }
    const m = take(ra.model);
    if (ra.baglam > m.yerelBaglam) throw new PackageError(`${rol}: bağlam ${ra.baglam}, ${m.ad} en çok ${m.yerelBaglam} destekler.`);
    const cpu = ra.yerlesim === 'cpu';
    const ek = Object.entries(yerelRol(rol)?.ek ?? {}).flatMap(([key, v]) => (v === false ? [] : v === true ? [`--${key}`] : [`--${key}`, String(v)]));
    roller[rol] = {
      rol,
      sunucuAdi: `yerel-${rol}`,
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: rol,
      modelId: m.id,
      modelAdi: m.ad,
      aile: m.aile,
      tur: m.tur,
      baglam: ra.baglam,
      paralel: 1,
      dusunme: false,
      motor: rol,
    };
    return {
      ad: rol,
      exe: '{motor}\\llama-server.exe',
      args: [
        '-m', modelFile(o.modelDir, m)!,
        '--alias', rol,
        ...(rol === 'embedding' ? ['--embedding', '--pooling', 'last'] : ['--reranking']),
        ...(cpu ? ['-ngl', '0', '-t', String(auxThreads)] : []),
        '-c', String(ra.baglam), '-b', String(ra.baglam), '-ub', String(ra.baglam),
        ...ek,
        '--host', '127.0.0.1', '--port', String(port),
        '--no-webui', '--offline',
      ],
      port,
      baslatmaSuresiSn: 300,
    };
  };

  const motorlar: Partial<MotorTanimi>[] = [
    ...(bolumler.length ? [{ ad: 'router', exe: '{motor}\\llama-server.exe', args: routerArgs, port: ports.router, router: true, baslatmaSuresiSn: 120 }] : []),
    ...[aux('embedding', ports.embedding), aux('rerank', ports.rerank)].filter((x): x is Partial<MotorTanimi> => x !== null),
  ];

  // --- görsel üretimi (isteğe bağlı; ayrı süreç, Gateway her istekte çalıştırır): dosyaları yoksa kapalı
  let gorsel: GorselPlanBolumu | null = null;
  let gorselEksik: string[] = [];
  if (t.gorselUretim && o.yerel?.gorselUretim === false) {
    notlar.push('görsel üretimi yerel ayarla kapatıldı (yerel-ayar.json: "gorselUretim": false)');
  } else if (t.gorselUretim) {
    const m = findModel(k, t.gorselUretim.model);
    gorselEksik = yoklar(m, ['model', 'metin-kodlayici', 'vae']);
    if (gorselEksik.length) {
      notlar.push(`görsel üretimi kapalı: ${m.ad} dosyaları yok (${gorselEksik.join(', ')})`);
    } else {
      take(m.id);
      const u = m.uretim!;
      gorsel = {
        modelId: m.id,
        modelAdi: m.ad,
        program: GORSEL_PROGRAMI,
        dosyalar: { model: modelFile(o.modelDir, m)!, metinKodlayici: modelFile(o.modelDir, m, 'metin-kodlayici'), vae: modelFile(o.modelDir, m, 'vae') },
        varsayilan: { adim: u.adim, cfg: u.cfg, genislik: u.genislik, yukseklik: u.yukseklik },
        gerekenVramMiB: u.gerekenVramMiB,
        ek: u.ek ?? [],
      };
    }
  }

  const dosyalar: PlanDosyasi[] = [];
  for (const m of used.values()) {
    for (const d of m.dosyalar) {
      // mmproj yalnızca görsel açık bir rolde kullanılıyorsa gerekir
      if (d.rol === 'mmproj' && !bolumler.some((c) => c.ra.model === m.id && c.ra.gorsel)) continue;
      dosyalar.push({ modelId: m.id, ad: d.ad, yol: path.join(o.modelDir, m.id, d.ad), boyut: d.boyut, sha256: d.sha256 });
    }
  }
  return {
    katman: t,
    ini: lines.join('\n') + '\n',
    motorDosyasi: { bicim: 1, motorlar },
    roller,
    eksik,
    notlar,
    gorsel,
    gorselEksik,
    dosyalar,
    toplamBoyut: dosyalar.reduce((s, d) => s + d.boyut, 0),
  };
}

/**
 * Profil (efor) → model sunucusu zinciri (ilk erişilebilir olan kullanılır). Eforun kendi modeli yoksa ana model
 * (hızlıda düşünme kapalı: Gateway profil ayarı). Kendi modeli yanıt vermezse ana'ya düşer. Yedek farklı aileden,
 * sohbet/ajan/yüksek zincirinin sonunda. Aynı sunucu bir zincirde bir kez geçer (kurulum tekilleştirir).
 */
export function profileChains(p: Pick<MotorPlani, 'roller'>): Record<string, RolAdi[]> {
  const r = p.roller;
  const ana: RolAdi[] = r.ana ? ['ana'] : [];
  // Yedek ana'nın yerine geçtiyse (aynı sunucu) zincirde ikinci kez yer almaz
  const fallback: RolAdi[] = r.yedek && r.yedek.sunucuAdi !== r.ana?.sunucuAdi ? ['yedek'] : [];
  const kendi = (rol: 'hizli' | 'yuksek' | 'derin'): RolAdi[] => (r[rol] && r[rol]!.sunucuAdi !== r.ana?.sunucuAdi ? [rol] : []);
  const deep: RolAdi[] = kendi('derin').length ? ['derin', ...ana] : [...ana, ...fallback];
  return {
    hizli: [...kendi('hizli'), ...ana],
    sohbet: [...ana, ...fallback],
    ajan: [...ana, ...fallback],
    yuksek: [...kendi('yuksek'), ...ana, ...fallback],
    derin: deep,
    embedding: r.embedding ? ['embedding'] : [],
    rerank: r.rerank ? ['rerank'] : [],
  };
}

// ------------------------------------------------------------------ katman önerisi

export interface KatmanOnerisi {
  katman: Katman;
  nedenler: string[];
  uyarilar: string[];
}

/** En büyük uygun katman. Birden çok GPU'da toplam VRAM sayılır (llama.cpp katmanları GPU'lara böler). */
export function suggestTier(k: Katalog, h: Donanim): KatmanOnerisi {
  const vram = h.gpular.reduce((s, g) => s + g.vramMiB, 0);
  const tiers = [...k.katmanlar].sort((a, b) => b.enAz.vramGiB - a.enAz.vramGiB || b.enAz.ramGiB - a.enAz.ramGiB);
  const uyarilar: string[] = [];
  const fits = (t: Katman) => vram >= t.enAz.vramGiB * 1024 && h.ramMiB >= t.enAz.ramGiB * 1024;
  let katman = tiers.find(fits);
  const nedenler: string[] = [];
  if (katman) {
    nedenler.push(`GPU belleği ${(vram / 1024).toFixed(1)} GB ≥ ${katman.enAz.vramGiB} GB, RAM ${(h.ramMiB / 1024).toFixed(1)} GB ≥ ${katman.enAz.ramGiB} GB`);
    const next = tiers[tiers.indexOf(katman) - 1];
    if (next) {
      const need: string[] = [];
      if (vram < next.enAz.vramGiB * 1024) need.push(`${next.enAz.vramGiB} GB GPU`);
      if (h.ramMiB < next.enAz.ramGiB * 1024) need.push(`${next.enAz.ramGiB} GB RAM`);
      nedenler.push(`${next.ad} için gereken: ${need.join(' ve ')}`);
    }
  } else {
    katman = tiers.at(-1)!;
    uyarilar.push(
      h.gpular.length
        ? `Donanım en küçük katmanın (${katman.ad}) altında: GPU ${(vram / 1024).toFixed(1)} GB, RAM ${(h.ramMiB / 1024).toFixed(1)} GB. Model büyük ölçüde işlemcide çalışır, çok yavaş olur.`
        : `NVIDIA GPU bulunamadı: ${katman.ad} modelleri işlemcide çalışır, çok yavaş olur.`,
    );
  }
  if (h.gpular.length > 1) uyarilar.push(`${h.gpular.length} GPU var; toplam bellek sayıldı. Model katmanları GPU'lara bölünür (bağlantı hızına göre yavaşlayabilir).`);
  if (!katman.dogrulandi) uyarilar.push(`${katman.ad} katmanı bu sürümde hedef donanımda ölçülmedi; kurulumdan sonra yonga-olcum ile doğrulayın.`);
  return { katman, nedenler, uyarilar };
}
