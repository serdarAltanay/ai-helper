// Görev seti: olcum görev klasörlerinin okunması ve biçim denetimi (P5 ile ortak sözleşme).
//   <set>/<id>/gorev.json        tanım
//   <set>/<id>/istem.md          ajana verilen görev metni
//   <set>/<id>/baslangic/        çalışma klasörünün ilk hali
//   <set>/<id>/gizli-testler/    ajan bittikten sonra çalışma klasörüne kopyalanır
//   <set>/<id>/cozum/            başvuru çözümü (yalnızca değişen dosyalar)
//   <set>/<id>/beklenen-bulgular.json   tur = "incele" ise
//   <set>/_ortak/                 (isteğe bağlı) görevlerin ortak dosyaları; "_" ile başlayan klasörler görev sayılmaz
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALANLAR = [
  'register',
  'isr',
  'protokol',
  'dsp',
  'bellek',
  'modern-cpp',
  'eszamanlilik',
  'hata-avi',
  'inceleme',
  'misra',
  'tasima',
  'simulasyon',
  'buyuk-kod',
  'uzun-is',
  'algoritma',
] as const;
export const TURLER = ['yaz', 'duzelt', 'incele', 'yeniden-duzenle'] as const;
export const EFORLAR = ['hizli', 'normal', 'yuksek', 'derin'] as const;

export type Alan = (typeof ALANLAR)[number];
export type GorevTuru = (typeof TURLER)[number];
export type Efor = (typeof EFORLAR)[number];

export interface Adim {
  ad: string;
  komut: string;
  zamanAsimiSn: number;
  /** Beklenen çıkış kodu (varsayılan 0). */
  beklenenCikis?: number;
  /** Çıktıda geçmesi gereken metinler. */
  ciktiIcerir?: string[];
}

export interface GorevTanimi {
  id: string;
  baslik: string;
  alan: Alan;
  zorluk: 1 | 2 | 3;
  tur: GorevTuru;
  dil: 'c' | 'cpp';
  araclar: string[];
  sureSn: number;
  efor: Efor;
  adimlar: Adim[];
  korunan: string[];
  kalite?: { cppcheck?: boolean; uyarilar?: boolean };
}

export interface Gorev {
  tanim: GorevTanimi;
  klasor: string;
  istem: string;
  /** Setin _ortak klasörü (varsa). */
  ortak: string | null;
}

export interface Bulgu {
  dosya: string;
  satir: number;
  tur?: string;
  aciklama?: string;
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** gorev.json içeriğini denetler; hata listesi boşsa geçerlidir. */
export function tanimDenetle(j: unknown, klasorAdi?: string): string[] {
  const h: string[] = [];
  if (!j || typeof j !== 'object' || Array.isArray(j)) return ['gorev.json bir nesne olmalı'];
  const g = j as Record<string, unknown>;
  if (!isStr(g.id)) h.push('id eksik');
  else if (!/^[a-z0-9][a-z0-9._-]*$/.test(g.id)) h.push(`id yalnızca küçük harf, rakam, . _ - içermeli: ${g.id}`);
  else if (klasorAdi && g.id !== klasorAdi) h.push(`id (${g.id}) klasör adıyla (${klasorAdi}) aynı olmalı`);
  if (!isStr(g.baslik)) h.push('baslik eksik');
  if (!ALANLAR.includes(g.alan as Alan)) h.push(`alan geçersiz: ${String(g.alan)} (seçenekler: ${ALANLAR.join(', ')})`);
  if (![1, 2, 3].includes(g.zorluk as number)) h.push('zorluk 1, 2 ya da 3 olmalı');
  if (!TURLER.includes(g.tur as GorevTuru)) h.push(`tur geçersiz: ${String(g.tur)} (seçenekler: ${TURLER.join(', ')})`);
  if (g.dil !== 'c' && g.dil !== 'cpp') h.push('dil "c" ya da "cpp" olmalı');
  if (!Array.isArray(g.araclar) || !g.araclar.every(isStr)) h.push('araclar metin dizisi olmalı');
  if (typeof g.sureSn !== 'number' || !(g.sureSn > 0)) h.push('sureSn pozitif sayı olmalı');
  if (!EFORLAR.includes(g.efor as Efor)) h.push(`efor geçersiz: ${String(g.efor)} (seçenekler: ${EFORLAR.join(', ')})`);
  if (!Array.isArray(g.korunan) || !g.korunan.every(isStr)) h.push('korunan glob dizisi olmalı');
  if (!Array.isArray(g.adimlar)) h.push('adimlar dizi olmalı');
  else {
    if (!g.adimlar.length && g.tur !== 'incele') h.push('adimlar boş olamaz (incele dışında)');
    g.adimlar.forEach((a: unknown, i: number) => {
      const x = (a ?? {}) as Record<string, unknown>;
      const ad = isStr(x.ad) ? x.ad : `#${i + 1}`;
      if (!isStr(x.ad)) h.push(`adimlar[${i}].ad eksik`);
      if (!isStr(x.komut)) h.push(`adim ${ad}: komut eksik`);
      if (typeof x.zamanAsimiSn !== 'number' || !(x.zamanAsimiSn > 0)) h.push(`adim ${ad}: zamanAsimiSn pozitif sayı olmalı`);
      if (x.beklenenCikis !== undefined && !Number.isInteger(x.beklenenCikis)) h.push(`adim ${ad}: beklenenCikis tamsayı olmalı`);
      if (x.ciktiIcerir !== undefined && (!Array.isArray(x.ciktiIcerir) || !x.ciktiIcerir.every(isStr))) h.push(`adim ${ad}: ciktiIcerir metin dizisi olmalı`);
    });
  }
  if (g.kalite !== undefined) {
    const k = g.kalite as Record<string, unknown>;
    if (!k || typeof k !== 'object' || (k.cppcheck !== undefined && typeof k.cppcheck !== 'boolean') || (k.uyarilar !== undefined && typeof k.uyarilar !== 'boolean'))
      h.push('kalite { cppcheck?: bool, uyarilar?: bool } olmalı');
  }
  return h;
}

export function bulgulariOku(file: string): Bulgu[] {
  const j = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  const dizi = Array.isArray(j) ? j : j && typeof j === 'object' && Array.isArray((j as { bulgular?: unknown }).bulgular) ? (j as { bulgular: unknown[] }).bulgular : null;
  if (!dizi) throw new Error('bulgular bir dizi olmalı: [{dosya, satir, tur, aciklama}]');
  return dizi.map((b, i) => {
    const x = (b ?? {}) as Record<string, unknown>;
    const satir = typeof x.satir === 'number' ? x.satir : Number(x.satir);
    if (!isStr(x.dosya) || !Number.isFinite(satir)) throw new Error(`bulgu ${i + 1}: dosya ve satir gerekli`);
    return { dosya: x.dosya, satir, ...(isStr(x.tur) ? { tur: x.tur } : {}), ...(isStr(x.aciklama) ? { aciklama: x.aciklama } : {}) };
  });
}

/** Klasörün tam denetimi: tanım + dosyalar. */
export function gorevKlasoruDenetle(klasor: string): { tanim: GorevTanimi | null; hatalar: string[] } {
  const hatalar: string[] = [];
  let tanim: GorevTanimi | null = null;
  try {
    const j = JSON.parse(readFileSync(path.join(klasor, 'gorev.json'), 'utf8')) as unknown;
    const h = tanimDenetle(j, path.basename(klasor));
    hatalar.push(...h);
    if (!h.length) tanim = j as GorevTanimi;
  } catch (err) {
    hatalar.push(`gorev.json okunamadı: ${(err as Error).message}`);
  }
  if (!existsSync(path.join(klasor, 'istem.md'))) hatalar.push('istem.md yok');
  else if (!readFileSync(path.join(klasor, 'istem.md'), 'utf8').trim()) hatalar.push('istem.md boş');
  for (const d of ['baslangic', 'cozum']) if (!dirExists(path.join(klasor, d))) hatalar.push(`${d}/ klasörü yok`);
  const tur = tanim?.tur;
  if (tur !== 'incele' && !dirExists(path.join(klasor, 'gizli-testler'))) hatalar.push('gizli-testler/ klasörü yok');
  if (tur === 'incele') {
    const f = path.join(klasor, 'beklenen-bulgular.json');
    if (!existsSync(f)) hatalar.push('beklenen-bulgular.json yok (tur = incele)');
    else {
      try {
        if (!bulgulariOku(f).length) hatalar.push('beklenen-bulgular.json boş');
      } catch (err) {
        hatalar.push(`beklenen-bulgular.json: ${(err as Error).message}`);
      }
    }
  }
  return { tanim: hatalar.length ? null : tanim, hatalar };
}

function dirExists(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Set klasörü altındaki görev klasörleri (gorev.json içeren; "_" ve "." ile başlayanlar atlanır; 3 düzeye kadar). */
export function gorevKlasorleri(setKlasor: string): string[] {
  const out: string[] = [];
  const walk = (d: string, depth: number) => {
    let names: string[];
    try {
      names = readdirSync(d).sort();
    } catch {
      return;
    }
    for (const n of names) {
      if (n.startsWith('_') || n.startsWith('.') || n === 'node_modules') continue;
      const p = path.join(d, n);
      if (!dirExists(p)) continue;
      if (existsSync(path.join(p, 'gorev.json'))) out.push(p);
      else if (depth < 3) walk(p, depth + 1);
    }
  };
  walk(setKlasor, 1);
  return out;
}

/** Varsayılan set klasörü: OLCUM_SET → paketin gorevler/ klasörü → ./olcum/gorevler. */
export function varsayilanSet(): string {
  if (process.env.OLCUM_SET) return path.resolve(process.env.OLCUM_SET);
  const paket = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'gorevler');
  const yerel = path.resolve('olcum', 'gorevler');
  if (existsSync(yerel) && gorevKlasorleri(yerel).length) return yerel;
  return existsSync(paket) ? paket : yerel;
}

/** Filtre: alan adı, görev kimliği, kimlik öneki ya da glob (ör. "protokol", "dsp-fir*", "z3"). */
export function filtreEslesir(t: GorevTanimi, filtre: string[]): boolean {
  if (!filtre.length) return true;
  return filtre.some((f) => {
    if (f === t.alan || f === t.id || f === t.tur || f === `z${t.zorluk}`) return true;
    if (f.includes('*') || f.includes('?')) return globRegExp(f).test(t.id);
    return t.id.startsWith(f);
  });
}

export interface SetSonucu {
  gorevler: Gorev[];
  hatali: { klasor: string; hatalar: string[] }[];
}

export function setYukle(setKlasor: string, filtre: string[] = []): SetSonucu {
  if (!dirExists(setKlasor)) throw new Error(`Görev seti klasörü bulunamadı: ${setKlasor}`);
  const ortak = dirExists(path.join(setKlasor, '_ortak')) ? path.join(setKlasor, '_ortak') : null;
  const gorevler: Gorev[] = [];
  const hatali: SetSonucu['hatali'] = [];
  for (const k of gorevKlasorleri(setKlasor)) {
    const r = gorevKlasoruDenetle(k);
    if (!r.tanim) {
      // Filtre kimliğe uyuyorsa (ya da filtre yoksa) bozuk görev raporlanır.
      if (!filtre.length || filtre.some((f) => path.basename(k).startsWith(f))) hatali.push({ klasor: k, hatalar: r.hatalar });
      continue;
    }
    if (!filtreEslesir(r.tanim, filtre)) continue;
    gorevler.push({ tanim: r.tanim, klasor: k, istem: readFileSync(path.join(k, 'istem.md'), 'utf8'), ortak });
  }
  return { gorevler, hatali };
}

/** Basit glob: ** (klasörler dahil), * (klasör içi), ?, {a,b}. Yol ayırıcısı "/". */
export function globRegExp(glob: string): RegExp {
  let re = '';
  let brace = false;
  const g = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!;
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      brace = true;
      re += '(?:';
    } else if (c === '}' && brace) {
      brace = false;
      re += ')';
    } else if (c === ',' && brace) re += '|';
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i');
}

/** Göreli yol (/ ayırıcılı) korunan globlardan birine uyuyor mu? Glob klasör adıysa altındakiler de korunur. */
export function korunanMi(rel: string, globlar: string[]): boolean {
  const r = rel.replace(/\\/g, '/');
  return globlar.some((g) => {
    const gg = g.replace(/\\/g, '/').replace(/\/+$/, '');
    return globRegExp(gg).test(r) || globRegExp(`${gg}/**`).test(r);
  });
}
