// Sohbet ekleri: kullanıcının sohbete verdiği görseller ve belgeler, görsel üretiminin çıktıları.
//
// - Dosyalar <veri>\ekler\<özetin ilk 2 karakteri>\<sha256> altında durur (aynı dosya bir kez saklanır); veritabanı
//   yedeğine girmez (RAG dokümanlarıyla aynı yaklaşım). Satır silinip dosyayı kullanan kalmazsa dosya da silinir.
// - Görsel: PNG, JPEG, GIF, BMP (llama.cpp'nin okuyabildikleri). Web arayüzü diğer biçimleri (WebP, SVG, AVIF, ICO …)
//   göndermeden önce tarayıcıda PNG/JPEG'e çevirir ve büyük görselleri küçültür.
// - Belge: @yonga/documents ile okunur (PDF, DOCX, XLSX, HTML, Markdown, CSV/XML/JSON/kaynak kod …). Okunan metin
//   (sayfa parçaları) satırda saklanır; her turda modele bütün belge ya da sığmıyorsa soruyla ilgili bölümler verilir.
// - Yüklenip gönderilmeyen ekler (message_id NULL) bir gün sonra silinir.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { EkBilgisi } from '@yonga/protocol';
import { chunkDocument, DocError, extractDocument, formatExtracted, kindOf, SUPPORTED_HINT, type DocPart } from '@yonga/documents';
import type { Db } from './db.ts';
import { nowIso } from './db.ts';

/** Bir ekin en büyük boyu. */
export const EK_SINIRI = 100 * 1024 * 1024;
/** Görsel için (tarayıcı küçültür; API ile gelen büyük görsel modele gereksiz yük). */
export const GORSEL_SINIRI = 20 * 1024 * 1024;
const SAHIPSIZ_MS = 24 * 3600_000;
/** Bir turda modele verilen en çok görsel (eskiler metin notuna dönüşür). */
export const TUR_GORSEL_SINIRI = 4;

export class EkHatasi extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface EkRow {
  id: string;
  owner_ip: string;
  conversation_id: string | null;
  message_id: number | null;
  ad: string;
  tur: 'gorsel' | 'belge';
  mime: string;
  boyut: number;
  sha256: string;
  sayfa: number | null;
  karakter: number | null;
  genislik: number | null;
  yukseklik: number | null;
  uyarilar: string;
  uretilen: number;
  parcalar: string | null;
  created_at: string;
}

// ------------------------------------------------------------------ görsel başlığı

export interface GorselBasligi {
  mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/bmp';
  genislik: number;
  yukseklik: number;
}

/** Dosyanın ilk baytlarından görsel türü ve boyutu; desteklenen bir görsel değilse null. */
export function gorselBasligi(b: Buffer): GorselBasligi | null {
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) {
    return { mime: 'image/png', genislik: b.readUInt32BE(16), yukseklik: b.readUInt32BE(20) };
  }
  if (b.length >= 10 && (b.toString('latin1', 0, 6) === 'GIF87a' || b.toString('latin1', 0, 6) === 'GIF89a')) {
    return { mime: 'image/gif', genislik: b.readUInt16LE(6), yukseklik: b.readUInt16LE(8) };
  }
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) {
    return { mime: 'image/bmp', genislik: Math.abs(b.readInt32LE(18)), yukseklik: Math.abs(b.readInt32LE(22)) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1]!;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) {
        i += m === 0xff ? 1 : 2;
        continue;
      }
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { mime: 'image/jpeg', yukseklik: b.readUInt16BE(i + 5), genislik: b.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
    return { mime: 'image/jpeg', genislik: 0, yukseklik: 0 };
  }
  return null;
}

/** Tarayıcının çevirmesi gereken (llama.cpp'nin okuyamadığı) görsel biçimleri. */
function cevrilmesiGereken(b: Buffer, ad: string): string | null {
  const ext = path.extname(ad).toLowerCase();
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'WebP';
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp') {
    const brand = b.toString('latin1', 8, 12);
    if (/^avi[fs]$/.test(brand)) return 'AVIF';
    if (/^(heic|heix|hevc|mif1|msf1)$/.test(brand)) return 'HEIC';
  }
  if (b.length >= 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 0x2a))) return 'TIFF';
  if (ext === '.svg' || ext === '.ico' || ext === '.tif' || ext === '.tiff' || ext === '.heic' || ext === '.avif' || ext === '.webp') return ext.slice(1).toUpperCase();
  return null;
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  html: 'text/html',
  md: 'text/markdown',
};

function belgeMime(ad: string, kind: string): string {
  const ext = path.extname(ad).toLowerCase();
  if (ext === '.csv') return 'text/csv';
  if (ext === '.tsv') return 'text/tab-separated-values';
  if (ext === '.xml' || ext === '.svd') return 'application/xml';
  if (ext === '.json') return 'application/json';
  return MIME[kind] ?? 'text/plain';
}

/** Ekin modele/arayüze gidecek bilgisi. */
export function ekBilgisi(r: EkRow): EkBilgisi {
  let uyarilar: string[] = [];
  try {
    uyarilar = JSON.parse(r.uyarilar) as string[];
  } catch {
    /* bozuk satır: uyarısız */
  }
  return {
    id: r.id,
    ad: r.ad,
    tur: r.tur,
    mime: r.mime,
    boyut: r.boyut,
    sayfa: r.sayfa,
    karakter: r.karakter,
    genislik: r.genislik,
    yukseklik: r.yukseklik,
    uyarilar,
    uretilen: r.uretilen === 1,
  };
}

// ------------------------------------------------------------------ depo

export class EkDeposu {
  private readonly db: Db;
  readonly dir: string;

  constructor(db: Db, dataDir: string) {
    this.db = db;
    this.dir = path.join(dataDir, 'ekler');
  }

  private dosya(sha: string): string {
    return path.join(this.dir, sha.slice(0, 2), sha);
  }

  /** Dosyayı kaydeder, belgeyse okur, satırı ekler (henüz bir mesaja bağlı değil). */
  async yukle(ip: string, hamAd: string, buf: Buffer, opts: { uretilen?: boolean; conversationId?: string | null } = {}): Promise<EkBilgisi> {
    const ad = path.basename(hamAd.replace(/\\/g, '/')).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200) || 'ek';
    if (!buf.length) throw new EkHatasi(400, 'Dosya boş.');
    if (buf.length > EK_SINIRI) throw new EkHatasi(413, `Dosya çok büyük (en çok ${EK_SINIRI / 1024 / 1024} MB).`);
    const gorsel = gorselBasligi(buf);
    let satir: Omit<EkRow, 'id' | 'owner_ip' | 'conversation_id' | 'message_id' | 'sha256' | 'created_at' | 'uretilen'>;
    if (gorsel) {
      if (buf.length > GORSEL_SINIRI) throw new EkHatasi(413, `Görsel çok büyük (en çok ${GORSEL_SINIRI / 1024 / 1024} MB). Küçültüp yeniden deneyin.`);
      satir = { ad, tur: 'gorsel', mime: gorsel.mime, boyut: buf.length, sayfa: null, karakter: null, genislik: gorsel.genislik || null, yukseklik: gorsel.yukseklik || null, uyarilar: '[]', parcalar: null };
    } else {
      const cevir = cevrilmesiGereken(buf, ad);
      if (cevir) {
        throw new EkHatasi(
          415,
          `${cevir} görseli doğrudan işlenemiyor. Web arayüzünden ekleyin (tarayıcı PNG/JPEG'e çevirir) ya da PNG/JPEG olarak kaydedip yeniden deneyin.`,
        );
      }
      const ext = path.extname(ad).toLowerCase();
      if (ext === '.doc' || ext === '.xls' || ext === '.ppt') throw new EkHatasi(415, `Eski ${ext} biçimi okunamıyor. Word/Excel/PowerPoint ile ${ext}x olarak kaydedip yeniden deneyin.`);
      const kind = kindOf(ad);
      if (!kind) throw new EkHatasi(415, `"${ad}" desteklenmeyen bir tür. Görseller (PNG, JPEG, GIF, BMP, WebP, SVG …) ya da belgeler: ${SUPPORTED_HINT}.`);
      let parts: DocPart[];
      let warnings: string[];
      let pages: number | null;
      try {
        const doc = await extractDocument(buf, ad);
        parts = doc.parts;
        warnings = doc.warnings;
        pages = doc.pages;
      } catch (err) {
        if (err instanceof DocError) throw new EkHatasi(422, `"${ad}" okunamadı: ${err.message}`);
        throw new EkHatasi(422, `"${ad}" okunamadı: ${(err as Error).message}`);
      }
      const metin = formatExtracted({ kind, title: null, pages, parts, warnings });
      if (!metin.trim()) warnings = [...warnings, 'Belgede okunabilir metin bulunamadı (taranmış görüntü olabilir).'];
      satir = {
        ad,
        tur: 'belge',
        mime: belgeMime(ad, kind),
        boyut: buf.length,
        sayfa: pages,
        karakter: metin.length,
        genislik: null,
        yukseklik: null,
        uyarilar: JSON.stringify(warnings.slice(0, 20)),
        parcalar: JSON.stringify(parts),
      };
    }
    const sha = createHash('sha256').update(buf).digest('hex');
    const file = this.dosya(sha);
    if (!existsSync(file)) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, buf);
    }
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO ekler (id, owner_ip, conversation_id, message_id, ad, tur, mime, boyut, sha256, sayfa, karakter, genislik, yukseklik, uyarilar, uretilen, parcalar, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ip,
        opts.conversationId ?? null,
        satir.ad,
        satir.tur,
        satir.mime,
        satir.boyut,
        sha,
        satir.sayfa,
        satir.karakter,
        satir.genislik,
        satir.yukseklik,
        satir.uyarilar,
        opts.uretilen ? 1 : 0,
        satir.parcalar,
        nowIso(),
      );
    return ekBilgisi(this.satir(id)!);
  }

  satir(id: string): EkRow | undefined {
    return this.db.prepare('SELECT * FROM ekler WHERE id = ?').get(id) as unknown as EkRow | undefined;
  }

  /** Bu bilgisayarın eki. */
  sahipli(id: string, ip: string): EkRow | undefined {
    return this.db.prepare('SELECT * FROM ekler WHERE id = ? AND owner_ip = ?').get(id, ip) as unknown as EkRow | undefined;
  }

  veri(r: EkRow): Buffer {
    return readFileSync(this.dosya(r.sha256));
  }

  /** Belgenin okunan metni (modele verilen biçim). */
  metin(r: EkRow): string {
    return formatExtracted({ kind: 'txt', title: null, pages: r.sayfa, parts: this.parcalar(r), warnings: [] });
  }

  parcalar(r: EkRow): DocPart[] {
    try {
      return r.parcalar ? (JSON.parse(r.parcalar) as DocPart[]) : [];
    } catch {
      return [];
    }
  }

  /**
   * Gönderilecek mesajın ekleri: hepsi bu bilgisayarın olmalı ve ya hiçbir mesaja bağlanmamış ya da `serbest`
   * kümesindeki mesajlara (düzenlenen mesaj) bağlı olmalı. Sorun varsa hata.
   */
  dogrula(ids: unknown, ip: string, convId: string, serbest: Set<number>): EkRow[] {
    if (ids === undefined || ids === null) return [];
    if (!Array.isArray(ids) || ids.length > 20 || ids.some((x) => typeof x !== 'string')) throw new EkHatasi(400, 'ekler: en çok 20 ek kimliği.');
    const out: EkRow[] = [];
    for (const id of new Set(ids as string[])) {
      const r = this.sahipli(id, ip);
      if (!r) throw new EkHatasi(404, 'Ek bulunamadı (süresi dolmuş olabilir); yeniden ekleyin.');
      if (r.conversation_id && r.conversation_id !== convId) throw new EkHatasi(400, `"${r.ad}" başka bir sohbetin eki.`);
      if (r.message_id !== null && !serbest.has(r.message_id)) throw new EkHatasi(400, `"${r.ad}" zaten gönderilmiş bir mesajın eki.`);
      out.push(r);
    }
    return out;
  }

  bagla(ids: string[], convId: string, msgId: number): void {
    const st = this.db.prepare('UPDATE ekler SET conversation_id = ?, message_id = ? WHERE id = ?');
    for (const id of ids) st.run(convId, msgId, id);
  }

  /** Sohbetin ekleri, mesaja göre. */
  sohbetEkleri(convId: string): Map<number, EkRow[]> {
    const rows = this.db.prepare('SELECT * FROM ekler WHERE conversation_id = ? AND message_id IS NOT NULL ORDER BY created_at, id').all(convId) as unknown as EkRow[];
    const out = new Map<number, EkRow[]>();
    for (const r of rows) {
      const list = out.get(r.message_id!) ?? [];
      list.push(r);
      out.set(r.message_id!, list);
    }
    return out;
  }

  /** Mesajlara bağlı ekleri siler (korunacaklar hariç); kullanılmayan dosyaları da. */
  mesajEkleriniSil(msgIds: number[], koru: Set<string> = new Set()): void {
    if (!msgIds.length) return;
    const rows = this.db.prepare(`SELECT * FROM ekler WHERE message_id IN (${msgIds.map(() => '?').join(',')})`).all(...msgIds) as unknown as EkRow[];
    this.satirlariSil(rows.filter((r) => !koru.has(r.id)));
  }

  satirlariSil(rows: EkRow[]): void {
    if (!rows.length) return;
    const st = this.db.prepare('DELETE FROM ekler WHERE id = ?');
    for (const r of rows) st.run(r.id);
    this.dosyalariTemizle(rows.map((r) => r.sha256));
  }

  /** Hiçbir satırın kullanmadığı dosyaları siler. */
  dosyalariTemizle(shas: string[]): void {
    const kullanan = this.db.prepare('SELECT 1 FROM ekler WHERE sha256 = ? LIMIT 1');
    for (const sha of new Set(shas)) {
      if (kullanan.get(sha)) continue;
      try {
        unlinkSync(this.dosya(sha));
      } catch {
        /* zaten yok */
      }
    }
  }

  /** Sohbet silinmeden önce: dosya özetleri (silindikten sonra dosyalariTemizle'ye verilir). */
  sohbetOzetleri(convId: string): string[] {
    return (this.db.prepare('SELECT sha256 FROM ekler WHERE conversation_id = ?').all(convId) as { sha256: string }[]).map((r) => r.sha256);
  }

  /** Gönderilmeden bırakılmış eski yüklemeleri siler. */
  temizle(): number {
    const sinir = new Date(Date.now() - SAHIPSIZ_MS).toISOString();
    const rows = this.db.prepare('SELECT * FROM ekler WHERE message_id IS NULL AND created_at < ?').all(sinir) as unknown as EkRow[];
    this.satirlariSil(rows);
    return rows.length;
  }
}

// ------------------------------------------------------------------ belgelerin modele verilmesi

export interface BelgeKaynagi {
  ad: string;
  sayfa: number | null;
  parcalar: DocPart[];
}

export interface BelgeBaglami {
  /** Sistem istemine eklenecek <belge> blokları. */
  metin: string;
  /** Kısaltılarak (ilgili bölümleriyle) verilen belgeler. */
  kisaltilan: { ad: string; verilen: number; toplam: number }[];
}

const DURAK = new Set(
  'bir ve ile de da mi mı mu mü ne bu şu o için gibi daha çok en ya veya ama fakat ki ise olan olarak var yok nasıl neden niye hangi nedir ' +
    'the a an and or of to in on for is are was be by with as at from this that it what how why which'.split(' '),
);

/** Arama için sözcükler: küçük harf, kısa ekler kırpılmış (Türkçe çekim ekleri eşleşmeyi bozmasın). */
export function sozcukler(s: string): string[] {
  const out: string[] = [];
  for (const raw of s.toLocaleLowerCase('tr').split(/[^\p{L}\p{N}_]+/u)) {
    if (raw.length < 2 || DURAK.has(raw)) continue;
    const parcalar = raw.includes('_') ? [raw, ...raw.split('_').filter((p) => p.length >= 2)] : [raw];
    for (const p of parcalar) out.push(/^\p{L}+$/u.test(p) && p.length > 6 ? p.slice(0, 6) : p);
  }
  return out;
}

const bas = (c: { pageFrom: number | null; pageTo: number | null; heading: string }) => {
  const s = c.pageFrom ? `Sayfa ${c.pageFrom}${c.pageTo && c.pageTo !== c.pageFrom ? `–${c.pageTo}` : ''}` : '';
  const h = c.heading ? c.heading : '';
  return s || h ? `[${[s, h].filter(Boolean).join(' · ')}]\n` : '';
};

const kacis = (s: string) => s.replace(/"/g, "'");

/**
 * Belgeleri bütçeye (karakter) sığdırır: sığanlar tam, sığmayanlar soruyla en ilgili bölümleriyle (BM25) verilir.
 * Soruyla eşleşen sözcük yoksa (ör. "özetle") belgenin başından ve dengeli aralıklarla bölümler seçilir.
 */
export function belgeBaglami(belgeler: BelgeKaynagi[], soru: string, butce: number): BelgeBaglami {
  const tam = belgeler.map((b) => ({ b, metin: formatExtracted({ kind: 'txt', title: null, pages: b.sayfa, parts: b.parcalar, warnings: [] }) }));
  const sirali = [...tam].sort((x, y) => x.metin.length - y.metin.length);
  let kalan = Math.max(1000, butce);
  const paylar = new Map<(typeof tam)[number], number | 'tam'>();
  sirali.forEach((t, i) => {
    const pay = Math.floor(kalan / (sirali.length - i));
    if (t.metin.length + 64 <= pay) {
      paylar.set(t, 'tam');
      kalan -= t.metin.length + 64;
    } else {
      paylar.set(t, pay);
      kalan -= pay;
    }
  });

  // Kısaltılacak belgelerin parçaları ve BM25 puanları (IDF bütün parçalar üzerinden).
  const kisa = tam.filter((t) => paylar.get(t) !== 'tam');
  const parcalar = new Map<(typeof tam)[number], ReturnType<typeof chunkDocument>>();
  for (const t of kisa) parcalar.set(t, chunkDocument({ kind: 'txt', title: null, pages: t.b.sayfa, parts: t.b.parcalar, warnings: [] }, { target: 1200, max: 2000, overlap: 150 }));
  const sorgu = [...new Set(sozcukler(soru))];
  const hepsi = [...parcalar.values()].flat();
  const df = new Map<string, number>();
  const tf = new Map<object, Map<string, number>>();
  let toplamUzunluk = 0;
  for (const c of hepsi) {
    const m = new Map<string, number>();
    const ss = sozcukler(`${c.heading}\n${c.text}`);
    toplamUzunluk += ss.length;
    for (const w of ss) m.set(w, (m.get(w) ?? 0) + 1);
    tf.set(c, m);
    for (const w of sorgu) if (m.has(w)) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const ort = hepsi.length ? toplamUzunluk / hepsi.length : 1;
  const puan = (c: (typeof hepsi)[number]) => {
    const m = tf.get(c)!;
    const len = [...m.values()].reduce((a, b) => a + b, 0);
    let s = 0;
    for (const w of sorgu) {
      const f = m.get(w) ?? 0;
      if (!f) continue;
      const idf = Math.log(1 + (hepsi.length - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (len / ort))));
    }
    return s;
  };

  const kisaltilan: BelgeBaglami['kisaltilan'] = [];
  const bloklar: string[] = [];
  for (const t of tam) {
    const p = paylar.get(t)!;
    const sayfa = t.b.sayfa ? ` sayfa="${t.b.sayfa}"` : '';
    if (p === 'tam') {
      bloklar.push(`<belge ad="${kacis(t.b.ad)}"${sayfa}>\n${t.metin}\n</belge>`);
      continue;
    }
    const cs = parcalar.get(t)!;
    const puanli = cs.map((c) => ({ c, s: puan(c) }));
    const eslesen = puanli.some((x) => x.s > 0);
    let secilen: typeof cs = [];
    let boy = 0;
    const ekle = (c: (typeof cs)[number]) => {
      const n = c.text.length + bas(c).length + 8;
      if (boy + n > p || secilen.includes(c)) return false;
      secilen.push(c);
      boy += n;
      return true;
    };
    if (cs[0]) ekle(cs[0]); // başlık/giriş: belgenin ne olduğu
    if (eslesen) {
      for (const x of puanli.filter((x) => x.s > 0).sort((a, b) => b.s - a.s)) {
        ekle(x.c);
        // Eşleşen parçanın devamı (tablo/register açıklaması sonraki parçaya taşmış olabilir)
        const sonraki = cs[x.c.seq + 1];
        if (sonraki && boy < p * 0.9) ekle(sonraki);
        if (boy >= p * 0.95) break;
      }
    }
    // Kalan yer: dengeli aralıklarla (genel sorular, özet)
    if (boy < p * 0.8 && cs.length > 1) {
      const adim = Math.max(1, Math.floor(cs.length / Math.max(1, Math.floor((p - boy) / 1400))));
      for (let i = adim; i < cs.length && boy < p * 0.95; i += adim) ekle(cs[i]!);
    }
    secilen = secilen.sort((a, b) => a.seq - b.seq);
    const toplam = t.metin.length;
    kisaltilan.push({ ad: t.b.ad, verilen: secilen.length, toplam: cs.length });
    const govde = secilen.map((c) => `${bas(c)}${c.text}`).join('\n\n[…]\n\n');
    bloklar.push(
      `<belge ad="${kacis(t.b.ad)}"${sayfa} kisaltildi="evet" toplam_karakter="${toplam}" verilen_bolum="${secilen.length}/${cs.length}">\n${govde}\n</belge>`,
    );
  }
  return { metin: bloklar.join('\n\n'), kisaltilan };
}

/** Sistem istemine eklenen belge talimatı. */
export const BELGE_KURALLARI = `Kullanıcının bu sohbete eklediği belgeler aşağıda <belge> etiketleri içindedir.
- Belgeyle ilgili sorularda yanıtı belgeye dayandır; belgede olmayan değeri (register, adres, sayı, tarih) uydurma.
- kisaltildi="evet" olan belgenin yalnızca soruyla ilgili bölümleri verilmiştir; gerekirse hangi bölümü gördüğünü söyle.
- Alıntı yaparken belge adını ve varsa sayfa numarasını belirt.`;
