// Ajan arayüzünden yüklenen dosyalar ve @ önerileri.
//
// Yüklenen dosya önce <ayar klasörü>\ekler\<kimlik>\ altında bekler (oturum ya da klasör henüz seçilmemiş olabilir);
// mesaj gönderilince projenin .yonga\ekler\<oturum>\ klasörüne taşınır. Gönderilmeyenler bir gün sonra silinir.
// Gateway kullanılmaz: ekler CLI modelleriyle ve Gateway kapalıyken de çalışır.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AgentEkYukleme, DosyaOnerisi } from '@yonga/protocol';
import { cevrilmesiGereken, decodeText, dosyaAra, ekiProjeyeAl, gorselBasligi, guvenliAd, PathGuard, projeDosyalari } from '@yonga/core';
import { extractDocument, kindOf, pageCount } from '@yonga/documents';

/** Yüklenen bir dosyanın en büyük boyu. */
export const EK_SINIRI = 100 * 1024 * 1024;
const BEKLEME_MS = 24 * 3600_000;
const LISTE_MS = 5000;
const KIMLIK_RE = /^[0-9a-f]{16}$/;

export class EkHatasi extends Error {}

export class EkDeposu {
  private readonly dir: string;

  constructor(evDizini: string) {
    this.dir = path.join(evDizini, 'ekler');
    this.temizle();
  }

  private temizle(): void {
    let adlar: string[];
    try {
      adlar = readdirSync(this.dir).filter((a) => KIMLIK_RE.test(a));
    } catch {
      return; // klasör henüz yok
    }
    for (const a of adlar) {
      const d = path.join(this.dir, a);
      try {
        if (Date.now() - statSync(d).mtimeMs > BEKLEME_MS) rmSync(d, { recursive: true, force: true });
      } catch {
        /* kullanımda: sonraki açılışta */
      }
    }
  }

  private klasor(id: string): string {
    if (!KIMLIK_RE.test(id)) throw new EkHatasi('Geçersiz ek kimliği.');
    return path.join(this.dir, id);
  }

  /** Dosyayı denetleyip saklar; modele verilemeyecek dosyada nedeni açıklayan EkHatasi fırlatır. */
  async ekle(ad: string, buf: Buffer): Promise<AgentEkYukleme> {
    const temiz = guvenliAd(ad);
    if (!buf.length) throw new EkHatasi(`"${temiz}" boş.`);
    let tur: AgentEkYukleme['tur'] = 'dosya';
    let sayfa: number | null = null;
    let uyarilar: string[] = [];
    if (gorselBasligi(buf)) tur = 'gorsel';
    else {
      const bicim = cevrilmesiGereken(buf, temiz);
      if (bicim) throw new EkHatasi(`${bicim} görselleri modele verilemiyor; PNG ya da JPEG olarak kaydedip yeniden ekleyin.`);
      const k = kindOf(temiz);
      try {
        if (k === 'pdf') sayfa = await pageCount(buf, temiz);
        else if (k === 'docx' || k === 'xlsx') uyarilar = (await extractDocument(buf, temiz)).warnings;
        else if (!decodeText(buf)) throw new Error('Desteklenmeyen ikili dosya. Görsel, PDF, Word, Excel ve metin/kaynak dosyaları eklenebilir.');
        if (k === 'pdf' || k === 'docx' || k === 'xlsx') tur = 'belge';
      } catch (err) {
        throw new EkHatasi(`"${temiz}" eklenemedi: ${(err as Error).message}`);
      }
    }
    const id = randomBytes(8).toString('hex');
    mkdirSync(this.klasor(id), { recursive: true });
    writeFileSync(path.join(this.klasor(id), temiz), buf);
    return { id, ad: temiz, tur, boyut: buf.length, sayfa, uyarilar };
  }

  sil(id: string): void {
    rmSync(this.klasor(id), { recursive: true, force: true });
  }

  /** Bekleyen ekleri bulur (biri bile yoksa EkHatasi: mesaj eksik ekle gitmesin). */
  bul(ids: unknown): { id: string; yol: string; ad: string }[] {
    if (ids === undefined) return [];
    if (!Array.isArray(ids) || ids.length > 20 || !ids.every((x) => typeof x === 'string')) throw new EkHatasi('Geçersiz ek listesi.');
    return (ids as string[]).map((id) => {
      let ad: string | undefined;
      try {
        ad = readdirSync(this.klasor(id))[0];
      } catch {
        /* aşağıda */
      }
      if (!ad) throw new EkHatasi('Eklerden biri artık bulunamıyor; kaldırıp yeniden ekleyin.');
      return { id, ad, yol: path.join(this.klasor(id), ad) };
    });
  }

  /** Bulunan ekleri projenin .yonga/<alt> klasörüne taşır; proje köküne göre yolları döner. */
  projeyeTasi(ekler: { id: string; yol: string; ad: string }[], root: string, alt: string): string[] {
    return ekler.map((e) => {
      const yol = ekiProjeyeAl(root, alt, e.yol, e.ad, true);
      this.sil(e.id);
      return yol;
    });
  }
}

/** @ önerileri: klasör ağacı kısa süre önbellekte tutulur (her tuşta diski taramasın). */
export class DosyaArama {
  private readonly onbellek = new Map<string, { zaman: number; liste: Promise<DosyaOnerisi[]> }>();

  async ara(root: string, sorgu: string): Promise<DosyaOnerisi[]> {
    return dosyaAra(await this.liste(root), sorgu);
  }

  liste(root: string): Promise<DosyaOnerisi[]> {
    let k = this.onbellek.get(root);
    if (!k || Date.now() - k.zaman > LISTE_MS) {
      k = { zaman: Date.now(), liste: projeDosyalari(root) };
      if (this.onbellek.size > 20) this.onbellek.clear();
      this.onbellek.set(root, k);
    }
    return k.liste;
  }
}

/** Terminalden verilen ek yolları (`--ek`): proje dışındaki dosya projenin `.yonga/<alt>` klasörüne kopyalanır. */
export function yoldanEkler(root: string, alt: string, yollar: string[]): string[] {
  const guard = new PathGuard(root);
  return yollar.map((y) => {
    const abs = path.resolve(root, y);
    let st;
    try {
      st = statSync(abs);
    } catch {
      throw new EkHatasi(`Ek bulunamadı: ${y}`);
    }
    if (guard.isInside(abs)) return guard.rel(abs);
    if (!st.isFile()) throw new EkHatasi(`Proje dışından yalnızca dosya eklenebilir: ${y}`);
    if (st.size > EK_SINIRI) throw new EkHatasi(`Dosya çok büyük (en çok ${EK_SINIRI / 1024 / 1024} MB): ${y}`);
    return ekiProjeyeAl(root, alt, abs, path.basename(abs));
  });
}

/** Terminalde Tab: satır sonundaki @ anmasını bir sonraki yol parçasına kadar tamamlar (readline completer sonucu). */
export function anmaTamamla(satir: string, liste: DosyaOnerisi[]): [string[], string] {
  const m = /(?:^|\s)@([^\s"]*)$/.exec(satir);
  if (!m) return [[], satir];
  const q = m[1]!;
  const kucuk = q.toLowerCase();
  const adlar = liste.map((e) => e.yol).filter((y) => y.toLowerCase().startsWith(kucuk) && !/\s/.test(y) && !y.slice(q.length).replace(/\/$/, '').includes('/') && y.length > q.length);
  return [adlar.map((y) => q + y.slice(q.length)), q];
}
