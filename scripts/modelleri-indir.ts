// modelleri-indir.bat'ın çalıştırdığı indirici. Seçilen donanım katmanının model dosyalarını katalogdaki sabit
// adreslerden (Hugging Face, belirli bir commit: aynı adres hep aynı baytları verir) indirir; boyut ve SHA-256 ile
// doğrular. Yarım kalan dosya (.part) yeniden çalıştırınca kaldığı yerden sürer. Küçük modeller (embedding, rerank)
// depoyla gelir: modeller\parcalar\ içinden birleştirilir, indirilmez.
//
//   modelleri-indir.bat [--katman K1.5] [--hedef <klasör>] [--gorsel-yok] [--dene] [--dogrula] [--evet]
//   (--katalog <dosya>: uygulamayla gelen katalog yerine başka bir katalog.json; denemeler ve bakım için)
//
// İnternet yalnızca bu adımda gerekir; kurulum (kur.bat) ve kurulu sistem internete çıkmaz. Bu betik ürüne girmez
// (uygulama paketinde scripts\ yok). Yalnızca Node'un kendi modüllerini ve bağımlılıksız kurulum modüllerini kullanır.
import { createHash, type Hash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statfsSync, statSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { detectHardware } from '../packages/kurulum/src/donanim.ts';
import { bundledKatalog, findModel, findTier, motorPlani, readKatalog, suggestTier, type Katalog } from '../packages/kurulum/src/katalog.ts';
import { PackageError } from '../packages/kurulum/src/manifest.ts';
import { dosyaOzeti, eksikleriBirlestir, listeOku, parcalariDogrula, type ParcaListesi } from '../packages/kurulum/src/parcalar.ts';

const kok = path.resolve(import.meta.dirname, '..');
/** Deponun modeller\ klasörü: küçük modellerin parçaları (parcalar\) ve varsayılan indirme yeri; kur.bat buraya bakar. */
export const DEPO_MODELLERI = path.join(kok, 'modeller');
const log = (s = '') => console.log(s);

export class IndirHata extends Error {}
/** Yeniden denemenin işe yaramayacağı hata (404, erişim yok, sunucudaki dosya katalogdakinden farklı). */
class KaliciHata extends IndirHata {}

export interface Secenekler {
  katman: string | null;
  hedef: string | null;
  katalog: string | null;
  gorselYok: boolean;
  /** Bu kimlikli modeller indirilmez (kimlik = hedefteki model klasörünün adı) */
  atla: string[];
  dene: boolean;
  dogrula: boolean;
  evet: boolean;
  yardim: boolean;
}

export function secenekler(argv: string[]): Secenekler {
  const s: Secenekler = { katman: null, hedef: null, katalog: null, gorselYok: false, atla: [], dene: false, dogrula: false, evet: false, yardim: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const [ad, deger] = a.startsWith('--') ? (a.slice(2).split('=', 2) as [string, string | undefined]) : ['', undefined];
    const sonraki = () => {
      const v = deger ?? argv[++i];
      if (v === undefined || v.startsWith('--')) throw new IndirHata(`--${ad} bir değer ister.`);
      return v;
    };
    if (ad === 'katman') s.katman = sonraki();
    else if (ad === 'hedef') s.hedef = sonraki();
    else if (ad === 'katalog') s.katalog = sonraki();
    else if (ad === 'gorsel-yok') s.gorselYok = true;
    else if (ad === 'atla') s.atla.push(...sonraki().split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
    else if (ad === 'dene') s.dene = true;
    else if (ad === 'dogrula') s.dogrula = true;
    else if (ad === 'evet') s.evet = true;
    else if (ad === 'yardim' || ad === 'help' || a === '/?' || a === '-h') s.yardim = true;
    else throw new IndirHata(`Bilinmeyen seçenek: ${a} (yardım: modelleri-indir.bat --yardim)`);
  }
  return s;
}

// ------------------------------------------------------------------ ne indirilecek

export interface IndirilecekDosya {
  modelId: string;
  modelAdi: string;
  ad: string;
  boyut: number;
  sha256: string | null;
  url: string | null;
  /** Metinden görsel üretimi modelinin dosyası (--gorsel-yok ile alınmaz) */
  gorsel: boolean;
}

/**
 * Katmanın kurulumda kullanacağı dosyalar: model paketiyle aynı seçim (motor planı; mmproj yalnızca görsel girdisi
 * açık bir rolde, görsel üretimi katmanda varsa). atla: indirilmeyecek model kimlikleri (ör. hedef bilgisayarda ana
 * model elle başka bir modele verildiyse katmanın kendi ana modeli gerekmez).
 */
export function indirmeListesi(k: Katalog, katman: string, o: { gorselYok?: boolean; atla?: string[] } = {}): IndirilecekDosya[] {
  const tum = motorPlani(k, katman, { modelDir: '' }).dosyalar.map((d) => {
    const m = findModel(k, d.modelId);
    const url = m.dosyalar.find((x) => x.ad === d.ad)?.url ?? null;
    return { modelId: m.id, modelAdi: m.ad, ad: d.ad, boyut: d.boyut, sha256: d.sha256, url, gorsel: m.tur === 'gorsel-uretim' };
  });
  const atla = new Set((o.atla ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean));
  for (const id of atla) {
    if (!k.modeller.some((m) => m.id === id)) {
      throw new IndirHata(`--atla: katalogda "${id}" kimlikli model yok. ${katman} modelleri: ${[...new Set(tum.map((d) => d.modelId))].join(', ')}.`);
    }
  }
  return tum.filter((d) => !(o.gorselYok && d.gorsel) && !atla.has(d.modelId));
}

export type Durum = 'var' | 'depoda' | 'yarim' | 'indirilecek' | 'adres-yok';

export interface DosyaDurumu extends IndirilecekDosya {
  /** Dosyanın yeri: <hedef>\<model kimliği>\<dosya> (düz <hedef>\<dosya> zaten varsa o) */
  yol: string;
  durum: Durum;
  /** Yarım dosyada (.part) inmiş bayt */
  inen: number;
  /** Yerinde boyutu yanlış bir dosya var (indirilen onun yerine konur) */
  bozuk: boolean;
}

const boyutu = (f: string): number => (existsSync(f) ? statSync(f).size : -1);

/** Hedef klasörde hangi dosya var, hangisi depodan birleştirilecek, hangisi (kaldığı yerden) indirilecek. */
export function durumlar(liste: IndirilecekDosya[], hedef: string, depo: ParcaListesi = listeOku(DEPO_MODELLERI)): DosyaDurumu[] {
  return liste.map((d): DosyaDurumu => {
    const yol = path.join(hedef, d.modelId, d.ad);
    const duz = path.join(hedef, d.ad);
    const temel = { ...d, yol, inen: 0, bozuk: false };
    if (boyutu(yol) === d.boyut) return { ...temel, durum: 'var' };
    // Paket üretimi ve kurulum düz yerleşimi de tanır (<klasör>\<dosya>)
    if (boyutu(duz) === d.boyut) return { ...temel, yol: duz, durum: 'var' };
    const bozuk = boyutu(yol) >= 0;
    if (depo.dosyalar.some((p) => p.yol === `${d.modelId}/${d.ad}` && p.boyut === d.boyut && p.sha256 === d.sha256)) return { ...temel, bozuk, durum: 'depoda' };
    if (!d.url) return { ...temel, bozuk, durum: 'adres-yok' };
    const part = boyutu(`${yol}.part`);
    return part > 0 && part <= d.boyut ? { ...temel, bozuk, durum: 'yarim', inen: part } : { ...temel, bozuk, durum: 'indirilecek' };
  });
}

// ------------------------------------------------------------------ indirme

export interface IndirmeAyari {
  log?: (s: string) => void;
  ilerleme?: (inen: number, toplam: number) => void;
  /** İlerleme olmadan art arda en çok kaç deneme (bağlantı kopması, 5xx, zaman aşımı); varsayılan 8 */
  deneme?: number;
  /** n. başarısız denemeden sonra beklenecek süre (ms); varsayılan 5, 10, 20, 40, 60, 60 … sn */
  bekleme?: (n: number) => number;
  /** Bu süre hiç veri gelmezse bağlantı kesilip yeniden denenir (ms; varsayılan 120 sn) */
  zamanAsimiMs?: number;
}

const varsayilanBekleme = (n: number) => Math.min(60_000, 5000 * 2 ** (n - 1));
const bekle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function hataMetni(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const neden = e.cause instanceof Error ? e.cause.message : '';
  return neden && !e.message.includes(neden) ? `${e.message} (${neden})` : e.message;
}

/** Dosyanın içeriğini özete ekler (yarım dosyadan sürerken: özet baştan tutarlı kalsın). */
function ozeteEkle(file: string, h: Hash): void {
  const fd = openSync(file, 'r');
  const buf = Buffer.allocUnsafe(8 * 1024 * 1024);
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      h.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
}

interface Ilerleyis {
  h: Hash;
  inen: number;
}

function sifirla(part: string, d: Ilerleyis): void {
  writeFileSync(part, '');
  d.h = createHash('sha256');
  d.inen = 0;
}

/** Tek bağlantı: d.inen'den sonuna kadar (ya da bağlantı kopana kadar) .part'a yazar. */
async function baglanti(url: string, part: string, toplam: number, d: Ilerleyis, o: IndirmeAyari): Promise<void> {
  const ac = new AbortController();
  const sure = o.zamanAsimiMs ?? 120_000;
  let zamanlayici: NodeJS.Timeout | undefined;
  const kur = () => {
    clearTimeout(zamanlayici);
    zamanlayici = setTimeout(() => ac.abort(new Error(`${Math.round(sure / 1000)} sn veri gelmedi`)), sure);
  };
  kur();
  try {
    const headers: Record<string, string> = { 'user-agent': 'yonga-modelleri-indir', 'accept-encoding': 'identity' };
    if (d.inen > 0) headers.range = `bytes=${d.inen}-`;
    const r = await fetch(url, { headers, signal: ac.signal, redirect: 'follow' });
    if ([401, 403, 404, 410].includes(r.status)) {
      throw new KaliciHata(`HTTP ${r.status} (${r.status === 404 || r.status === 410 ? 'dosya sunucuda yok' : 'erişim reddedildi'}): ${url}`);
    }
    if (r.status === 416) {
      // İstenen yerden sonrası yok: yerel yarım dosya sunucudakiyle uyuşmuyor
      sifirla(part, d);
      throw new Error('sunucu kaldığı yeri kabul etmedi (HTTP 416); baştan indirilecek');
    }
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    let pos = d.inen;
    const uzunluk = Number(r.headers.get('content-length') ?? NaN);
    if (r.status === 206) {
      const cr = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(r.headers.get('content-range') ?? '');
      if (!cr || Number(cr[1]) !== pos) {
        sifirla(part, d);
        throw new Error('sunucu başka bir aralık gönderdi; baştan indirilecek');
      }
      if (cr[2] !== '*' && Number(cr[2]) !== toplam) throw new KaliciHata(`sunucudaki dosya ${cr[2]} bayt, katalogda ${toplam}: ${url}`);
    } else {
      // 200: dosyanın tamamı geliyor (sunucu kaldığı yerden vermedi): baştan yazılır
      if (pos > 0) sifirla(part, d);
      pos = 0;
      if (Number.isFinite(uzunluk) && uzunluk !== toplam) throw new KaliciHata(`sunucudaki dosya ${uzunluk} bayt, katalogda ${toplam}: ${url}`);
    }
    const fd = openSync(part, pos > 0 ? 'r+' : 'w');
    try {
      for await (const parca of r.body as unknown as AsyncIterable<Uint8Array>) {
        kur();
        if (pos + parca.length > toplam) throw new KaliciHata(`sunucu katalogdaki boyuttan (${toplam} bayt) uzun dosya gönderiyor: ${url}`);
        for (let yazilan = 0; yazilan < parca.length; ) yazilan += writeSync(fd, parca, yazilan, parca.length - yazilan, pos + yazilan);
        d.h.update(parca);
        pos += parca.length;
        d.inen = pos;
        o.ilerleme?.(pos, toplam);
      }
    } finally {
      closeSync(fd);
    }
    if (pos < toplam) throw new Error(`bağlantı erken kapandı (${pos} / ${toplam} bayt)`);
  } finally {
    clearTimeout(zamanlayici);
  }
}

/**
 * url'yi hedef'e indirir: önce hedef.part'a (varsa kaldığı yerden), bitince boyut ve SHA-256 tutarsa hedef'e taşır.
 * Kopma ve zaman aşımında kaldığı yerden yeniden dener. Özet tutmazsa .part silinir (sonraki deneme baştan başlar).
 */
export async function dosyaIndir(url: string, hedef: string, beklenen: { boyut: number; sha256: string | null }, o: IndirmeAyari = {}): Promise<void> {
  const part = `${hedef}.part`;
  mkdirSync(path.dirname(hedef), { recursive: true });
  const d: Ilerleyis = { h: createHash('sha256'), inen: 0 };
  if (existsSync(part)) {
    if (statSync(part).size <= beklenen.boyut) {
      ozeteEkle(part, d.h);
      d.inen = statSync(part).size;
    } else rmSync(part);
  }
  const enCok = o.deneme ?? 8;
  let ardisik = 0;
  let sonHata: unknown = null;
  while (d.inen < beklenen.boyut) {
    if (ardisik >= enCok) {
      throw new IndirHata(`${path.basename(hedef)}: art arda ${enCok} denemede ilerlemedi (${hataMetni(sonHata)}). Bağlantıyı denetleyip yeniden çalıştırın; kaldığı yerden sürer.`);
    }
    if (ardisik > 0) {
      const ms = (o.bekleme ?? varsayilanBekleme)(ardisik);
      o.log?.(`  bağlantı sorunu: ${hataMetni(sonHata)}; ${Math.max(1, Math.round(ms / 1000))} sn sonra kaldığı yerden sürecek (${ardisik}/${enCok})`);
      await bekle(ms);
    }
    const once = d.inen;
    try {
      await baglanti(url, part, beklenen.boyut, d, o);
      ardisik = 0;
    } catch (e) {
      if (e instanceof KaliciHata) throw e;
      sonHata = e;
      ardisik = d.inen > once ? 1 : ardisik + 1;
    }
  }
  const ozet = d.h.digest('hex');
  if (beklenen.sha256 && ozet !== beklenen.sha256) {
    rmSync(part, { force: true });
    throw new KaliciHata(`${path.basename(hedef)}: SHA-256 tutmuyor (beklenen ${beklenen.sha256.slice(0, 12)}…, inen ${ozet.slice(0, 12)}…). İnen dosya silindi.`);
  }
  renameSync(part, hedef);
}

// ------------------------------------------------------------------ komut satırı

const gb = (n: number) => `${(n / 1e9).toFixed(n < 10e9 ? 2 : 1)} GB`;
const toplamBoyut = (l: { boyut: number }[]) => l.reduce((s, d) => s + d.boyut, 0);

function sureMetni(sn: number): string {
  if (sn < 90) return `${Math.max(1, Math.round(sn))} sn`;
  const dk = Math.round(sn / 60);
  return dk < 90 ? `${dk} dk` : `${Math.floor(dk / 60)} sa ${String(dk % 60).padStart(2, '0')} dk`;
}

/** Bir klasörün (ya da henüz yoksa var olan en yakın üst klasörünün) diskindeki boş yer. */
function bosAlan(yol: string): number | null {
  let p = path.resolve(yol);
  while (!existsSync(p)) {
    const ust = path.dirname(p);
    if (ust === p) return null;
    p = ust;
  }
  try {
    const s = statfsSync(p);
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

function gosterge(toplam: number, baslangic: number) {
  const tty = !!process.stdout.isTTY;
  const bas = Date.now();
  let son = 0;
  let sonOnda = Math.floor((baslangic * 10) / toplam);
  let acik = false;
  return {
    guncelle(inen: number) {
      const simdi = Date.now();
      const onda = Math.floor((inen * 10) / toplam);
      if (tty ? simdi - son < 500 && inen < toplam : onda === sonOnda) return;
      son = simdi;
      sonOnda = onda;
      const hiz = (inen - baslangic) / Math.max(0.001, (simdi - bas) / 1000);
      const kalan = hiz > 0 ? ` · kalan ~${sureMetni((toplam - inen) / hiz)}` : '';
      const satir = `  %${((inen / toplam) * 100).toFixed(1)}  ${gb(inen)} / ${gb(toplam)}  ${(hiz / 1e6).toFixed(1)} MB/sn${kalan}`;
      if (tty) {
        process.stdout.write(`\r${satir.padEnd(78)}`);
        acik = true;
      } else log(satir);
    },
    /** Araya başka satır yazılacaksa ilerleme satırını kapatır */
    ara() {
      if (acik) process.stdout.write('\n');
      acik = false;
    },
  };
}

async function sor(soru: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(soru)).trim().replace(/^"|"$/g, '');
  } finally {
    rl.close();
  }
}

const DURUM_METNI: Record<Durum, (d: DosyaDurumu) => string> = {
  var: () => 'var',
  depoda: () => 'depoda (parçalardan birleştirilecek)',
  yarim: (d) => `yarım: ${gb(d.inen)} inmiş, kaldığı yerden sürecek`,
  indirilecek: (d) => (d.bozuk ? 'indirilecek (yerindeki dosyanın boyutu yanlış)' : 'indirilecek'),
  'adres-yok': () => 'indirme adresi yok',
};

async function main(): Promise<number> {
  const s = secenekler(process.argv.slice(2));
  if (s.yardim) {
    log(readFileSync(path.join(kok, 'modelleri-indir.bat'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('rem')).map((l) => l.slice(4)).join('\n'));
    return 0;
  }
  const k = s.katalog ? readKatalog(s.katalog) : bundledKatalog();
  const etkilesimli = !!process.stdin.isTTY && !s.evet;
  log(`Yonga modelleri — internetten indirme (katalog ${k.surum})`);

  let katmanAdi = s.katman;
  if (!katmanAdi) {
    const oneri = suggestTier(k, detectHardware()).katman.ad;
    log('\nKatmanlar (indirilecek toplam; görsel üretimi dahil, --gorsel-yok ile hariç):');
    for (const t of k.katmanlar) {
      const l = indirmeListesi(k, t.ad, { atla: s.atla });
      log(`  ${t.ad.padEnd(5)} ${t.baslik}: ${gb(toplamBoyut(l))} (görselsiz ${gb(toplamBoyut(l.filter((d) => !d.gorsel)))})`);
    }
    if (!etkilesimli) throw new IndirHata(`--katman verin (örneğin --katman ${oneri}).`);
    katmanAdi = (await sor(`\nHangi katman? Modeller başka bir bilgisayar içinse onun katmanını yazın [${oneri}]: `)) || oneri;
  }
  const t = findTier(k, katmanAdi);
  const hedef = path.resolve(s.hedef ?? DEPO_MODELLERI);
  const depo = listeOku(DEPO_MODELLERI);
  const liste = durumlar(indirmeListesi(k, t.ad, { gorselYok: s.gorselYok, atla: s.atla }), hedef, depo);

  log(`\nKatman ${t.ad}: ${t.baslik}`);
  log(`Klasör: ${hedef}`);
  const adGenisligi = Math.max(...liste.map((d) => d.ad.length));
  for (const d of liste) log(`  ${d.ad.padEnd(adGenisligi)}  ${gb(d.boyut).padStart(8)}  ${d.modelAdi} · ${DURUM_METNI[d.durum](d)}`);
  if (s.atla.length) log(`Atlanan (--atla): ${s.atla.map((id) => k.modeller.find((m) => m.id === id)!.ad).join(', ')}`);
  const indirilecek = liste.filter((d) => d.durum === 'yarim' || d.durum === 'indirilecek');
  const kalan = indirilecek.reduce((n, d) => n + d.boyut - d.inen, 0);
  log(`Toplam ${gb(toplamBoyut(liste))}; indirilecek ${gb(kalan)} (${indirilecek.length} dosya).`);
  const adresYok = liste.filter((d) => d.durum === 'adres-yok');
  for (const d of adresYok) log(`UYARI: ${d.modelAdi} için indirme adresi yok (${findModel(k, d.modelId).kaynak}). Dosyayı elle edinip ${path.join(hedef, d.modelId)}\\ içine koyun.`);
  if (s.dene) return 0;

  // --dogrula: yerinde duranların özeti (indirilmiş dosyalar zaten doğrulanarak yerine konur)
  if (s.dogrula) {
    for (const d of liste.filter((x) => x.durum === 'var' && x.sha256)) {
      process.stdout.write(`  doğrulanıyor: ${d.ad} (${gb(d.boyut)}) … `);
      if (dosyaOzeti(d.yol) === d.sha256) {
        log('tamam');
        continue;
      }
      renameSync(d.yol, `${d.yol}.bozuk`);
      log(`SHA-256 tutmuyor; ${path.basename(d.yol)}.bozuk adıyla kenara alındı (silebilirsiniz)`);
      if (d.url) {
        d.yol = path.join(hedef, d.modelId, d.ad);
        d.durum = 'indirilecek';
        indirilecek.push(d);
      }
    }
  }

  const depodan = liste.filter((d) => d.durum === 'depoda');
  const gereken = indirilecek.reduce((n, d) => n + d.boyut - d.inen, 0) + toplamBoyut(depodan);
  const bos = bosAlan(hedef);
  if (bos !== null && gereken > bos) throw new IndirHata(`${path.parse(hedef).root} diskinde ${gb(bos)} boş; ${gb(gereken)} gerekiyor. --hedef ile başka bir disk verin ya da --gorsel-yok deneyin.`);
  if (!indirilecek.length && !depodan.length) {
    log('\nİndirilecek dosya yok.');
  } else if (etkilesimli && indirilecek.length) {
    const c = await sor(`\nİndirme başlasın mı? Yarıda keserseniz yeniden çalıştırınca kaldığı yerden sürer. (E/h) [E]: `);
    if (/^h/i.test(c)) {
      log('İndirme yapılmadı.');
      return 0;
    }
  }

  if (depodan.length) {
    log('\n» Depodaki küçük modeller birleştiriliyor (indirme gerekmez)');
    const alt: ParcaListesi = { ...depo, dosyalar: depo.dosyalar.filter((p) => depodan.some((d) => p.yol === `${d.modelId}/${d.ad}`)) };
    eksikleriBirlestir(DEPO_MODELLERI, alt, hedef);
    const sorunlar = parcalariDogrula(DEPO_MODELLERI, alt, hedef);
    if (sorunlar.length) throw new IndirHata(`Depodaki model parçaları eksik ya da bozuk (${sorunlar.join('; ')}). Depoyu yeniden klonlayın.`);
    for (const d of depodan) log(`  ${d.ad}: tamam`);
  }

  const basarisiz: string[] = [];
  for (const [i, d] of indirilecek.entries()) {
    log(`\n[${i + 1}/${indirilecek.length}] ${d.modelAdi}: ${d.ad} (${gb(d.boyut)})${d.inen ? `; ${gb(d.inen)} inmişti, kaldığı yerden` : ''}`);
    const g = gosterge(d.boyut, d.inen);
    try {
      await dosyaIndir(d.url!, d.yol, d, {
        ilerleme: (n) => g.guncelle(n),
        log: (x) => {
          g.ara();
          log(x);
        },
      });
      g.ara();
      log(`  tamam: boyut ve SHA-256 doğru → ${d.yol}`);
    } catch (e) {
      g.ara();
      // Bağlantı hiç ilerlemiyorsa diğer dosyalar da inmez: dur. Dosyaya özgü hata (404, özet) diğerlerini durdurmaz.
      if (!(e instanceof KaliciHata)) throw e;
      log(`  HATA: ${e.message}`);
      basarisiz.push(d.ad);
    }
  }

  log('');
  if (basarisiz.length) log(`İnemeyen dosyalar: ${basarisiz.join(', ')}. Yeniden çalıştırın; sürerse hatayı bildirin.`);
  else if (!adresYok.length) log(`${t.ad} katmanının bütün model dosyaları hazır: ${hedef}`);
  log('Sonraki adım (internet gerekmez):');
  if (path.resolve(hedef).toLowerCase() === DEPO_MODELLERI.toLowerCase()) {
    log(`  kur.bat --katman ${t.ad}`);
    log('  (deponun modeller\\ klasörü kendiliğinden kullanılır; depo klasörünü bütünüyle başka bir bilgisayara da götürebilirsiniz)');
  } else {
    log(`  kur.bat --katman ${t.ad} --model-yolu "${hedef}"`);
  }
  return basarisiz.length ? 1 : 0;
}

// process.exit() kullanılmaz: Windows'ta fetch'in açık bağlantıları varken libuv'u düşürüyor (UV_HANDLE_CLOSING);
// çıkış kodu verilip süreç kendiliğinden kapanır (boştaki bağlantılar birkaç saniyede kapanır).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().then(
    (k) => {
      process.exitCode = k;
    },
    (e: unknown) => {
      console.error(`\nHATA: ${e instanceof IndirHata || e instanceof PackageError ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      process.exitCode = 1;
    },
  );
}
