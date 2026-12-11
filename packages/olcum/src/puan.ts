// Puanlama: test çıktısı (TEST/SONUC satırları), adım sonuçları ve inceleme görevlerinde bulgu F1'i.
import type { Adim, Bulgu } from './gorevSet.ts';
import type { KomutSonucu } from './calistir.ts';

export interface TestSatirlari {
  /** SONUC satırı varsa sayılar; yoksa null. */
  gecen: number | null;
  toplam: number | null;
  testler: { ad: string; gecti: boolean }[];
}

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

/** "TEST <ad> GECTI|KALDI" satırları ve en sondaki "SONUC <gecen>/<toplam>". Birden çok SONUC varsa sonuncusu. */
export function testSatirlari(cikti: string): TestSatirlari {
  const metin = cikti.replace(ANSI, '').replace(/\r\n?/g, '\n');
  const testler: TestSatirlari['testler'] = [];
  for (const m of metin.matchAll(/^\s*TEST\s+(.+?)\s+(GECTI|KALDI)\s*$/gm)) testler.push({ ad: m[1]!, gecti: m[2] === 'GECTI' });
  let gecen: number | null = null;
  let toplam: number | null = null;
  for (const m of metin.matchAll(/^\s*SONUC\s+(\d+)\s*\/\s*(\d+)\s*$/gm)) {
    gecen = Number(m[1]);
    toplam = Number(m[2]);
  }
  if (gecen !== null && toplam !== null && gecen > toplam) gecen = toplam;
  return { gecen, toplam, testler };
}

export interface AdimSonucu {
  ad: string;
  komut: string;
  cikis: number | null;
  beklenenCikis: number;
  sureMs: number;
  zamanAsimi: boolean;
  /** SONUC satırından (yoksa null). */
  gecen: number | null;
  toplam: number | null;
  testler: { ad: string; gecti: boolean }[];
  eksikIcerik: string[];
  /** Adım çıktı içeriği denetliyor (ciktiIcerir verilmiş). */
  ciktiDenetimi: boolean;
  /** Çıkış kodu beklenen ve istenen metinler çıktıda. */
  tamam: boolean;
  /** Çıktının son kısmı (rapor/hata ayıklama için). */
  ciktiSonu: string;
  hata?: string;
  /** Araç eksik olduğu için çalıştırılmadı. */
  atlandi?: string;
}

export function adimDegerlendir(adim: Adim, komut: string, r: KomutSonucu): AdimSonucu {
  const beklenen = adim.beklenenCikis ?? 0;
  const t = testSatirlari(r.cikti);
  const temiz = r.cikti.replace(ANSI, '');
  const eksikIcerik = (adim.ciktiIcerir ?? []).filter((s) => !temiz.includes(s));
  const tamam = !r.zamanAsimi && r.cikis === beklenen && eksikIcerik.length === 0 && !r.hata;
  return {
    ad: adim.ad,
    komut,
    cikis: r.cikis,
    beklenenCikis: beklenen,
    sureMs: r.sureMs,
    zamanAsimi: r.zamanAsimi,
    gecen: t.gecen,
    toplam: t.toplam,
    testler: t.testler,
    eksikIcerik,
    ciktiDenetimi: (adim.ciktiIcerir?.length ?? 0) > 0,
    tamam,
    ciktiSonu: r.cikti.length > 4000 ? `…${r.cikti.slice(-4000)}` : r.cikti,
    ...(r.hata ? { hata: r.hata } : {}),
  };
}

export interface AdimPuani {
  /** 0..1 */
  puan: number;
  basari: boolean;
  gecen: number;
  toplam: number;
  /** Puan 0 ya da başarısızlık nedeni. */
  neden?: string;
}

/**
 * Kural (P5 sözleşmesi): kısmi puan = Σgecen / Σtoplam; adımlardan biri derlenemezse 0.
 *  - SONUC satırı olan adım: sayıları toplama eklenir (test programı başarısızlıkta 1 döndürebilir; bu normaldir).
 *  - SONUC olmayan ama ciktiIcerir isteyen adım (ör. QEMU seri çıktı denetimi): 1 test sayılır.
 *  - İkisi de olmayan adım (derleme/bağlama) başarısızsa — ya da test programı SONUC yazmadan çöktüyse — puan 0.
 * Başarı: her adım tamam ve gecen = toplam.
 */
export function adimlariPuanla(adimlar: AdimSonucu[]): AdimPuani {
  let gecen = 0;
  let toplam = 0;
  let basari = true;
  let neden: string | undefined;
  for (const a of adimlar) {
    if (a.atlandi) return { puan: 0, basari: false, gecen: 0, toplam: 0, neden: `"${a.ad}" çalıştırılamadı: ${a.atlandi}` };
    if (a.gecen !== null && a.toplam !== null) {
      gecen += a.gecen;
      toplam += a.toplam;
      if (a.toplam === 0) {
        basari = false;
        neden ??= `"${a.ad}": hiç test çalışmadı (SONUC 0/0)`;
      }
      if (!a.tamam || a.gecen < a.toplam) {
        basari = false;
        if (a.gecen < a.toplam) neden ??= `"${a.ad}": ${a.toplam - a.gecen} test kaldı`;
        else neden ??= adimNedeni(a);
      }
    } else if (a.ciktiDenetimi) {
      toplam += 1;
      if (a.tamam) gecen += 1;
      else {
        basari = false;
        neden ??= adimNedeni(a);
      }
    } else if (!a.tamam) {
      return { puan: 0, basari: false, gecen: 0, toplam: 0, neden: adimNedeni(a) };
    }
  }
  if (toplam === 0) return { puan: basari ? 1 : 0, basari, gecen: 0, toplam: 0, ...(neden ? { neden } : {}) };
  return { puan: gecen / toplam, basari: basari && gecen === toplam, gecen, toplam, ...(neden ? { neden } : {}) };
}

function adimNedeni(a: AdimSonucu): string {
  if (a.hata) return `"${a.ad}" başlatılamadı: ${a.hata}`;
  if (a.zamanAsimi) return `"${a.ad}" zaman aşımına uğradı`;
  if (a.eksikIcerik.length) return `"${a.ad}" çıktısında yok: ${a.eksikIcerik.map((s) => JSON.stringify(s)).join(', ')}`;
  if (a.gecen === null && a.testler.length) return `"${a.ad}" SONUC yazmadan bitti (çıkış ${a.cikis}) — çökme?`;
  return `"${a.ad}" başarısız (çıkış ${a.cikis}, beklenen ${a.beklenenCikis})`;
}

// ---------------------------------------------------------------- inceleme görevleri

export interface BulguPuani {
  dogru: number;
  yanlis: number;
  kacan: number;
  kesinlik: number;
  duyarlilik: number;
  f1: number;
  /** Beklenen → bulunan eşleşmeleri (indeksler). */
  eslesmeler: { beklenen: number; bulunan: number; satirFarki: number; turAyni: boolean }[];
}

/** Yol karşılaştırması için: ters bölü → /, baştaki ./ atılır, küçük harf. */
export function yolNormal(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+/g, '/').toLowerCase();
}

function ayniDosya(a: string, b: string): boolean {
  const x = yolNormal(a);
  const y = yolNormal(b);
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

/**
 * Eşleşme: aynı dosya ve |satır farkı| ≤ tolerans (varsayılan 2); her bulgu en fazla bir kez eşleşir.
 * Önce en yakın satırlar eşleştirilir (açgözlü, satır farkına göre sıralı).
 */
export function bulgulariPuanla(bulunan: Bulgu[], beklenen: Bulgu[], tolerans = 2): BulguPuani {
  const adaylar: { e: number; b: number; fark: number }[] = [];
  beklenen.forEach((e, ei) =>
    bulunan.forEach((b, bi) => {
      const fark = Math.abs(Math.round(b.satir) - Math.round(e.satir));
      if (fark <= tolerans && ayniDosya(e.dosya, b.dosya)) adaylar.push({ e: ei, b: bi, fark });
    }),
  );
  adaylar.sort((x, y) => x.fark - y.fark || x.e - y.e || x.b - y.b);
  const eKullanildi = new Set<number>();
  const bKullanildi = new Set<number>();
  const eslesmeler: BulguPuani['eslesmeler'] = [];
  for (const a of adaylar) {
    if (eKullanildi.has(a.e) || bKullanildi.has(a.b)) continue;
    eKullanildi.add(a.e);
    bKullanildi.add(a.b);
    const te = beklenen[a.e]!.tur;
    const tb = bulunan[a.b]!.tur;
    eslesmeler.push({ beklenen: a.e, bulunan: a.b, satirFarki: a.fark, turAyni: !!te && !!tb && te.toLowerCase() === tb.toLowerCase() });
  }
  const dogru = eslesmeler.length;
  const yanlis = bulunan.length - dogru;
  const kacan = beklenen.length - dogru;
  const kesinlik = bulunan.length ? dogru / bulunan.length : beklenen.length ? 0 : 1;
  const duyarlilik = beklenen.length ? dogru / beklenen.length : 1;
  const f1 = kesinlik + duyarlilik > 0 ? (2 * kesinlik * duyarlilik) / (kesinlik + duyarlilik) : 0;
  return { dogru, yanlis, kacan, kesinlik, duyarlilik, f1, eslesmeler };
}

/** İnceleme görevinde başarı eşiği (F1). */
export const INCELE_BASARI_ESIGI = 0.8;
