// İstemci kimliği: sohbet geçmişi bilgisayarın o anki IP adresine değil, istemcinin anahtarına bağlıdır.
//
// Anahtar iki yerden gelir:
//   x-yonga-istemci başlığı   yerel ajan (`yonga ui`) ekler: %USERPROFILE%\.yonga\istemci.json içindeki kalıcı anahtar
//   yonga_istemci çerezi      sayfa doğrudan Gateway'den açıldığında Gateway verir (GET /api/me)
// Bir istemcinin birden çok anahtarı olabilir (yerel ajan + tarayıcılar); hepsi aynı geçmişi görür.
//
// Anahtar ERİŞİM VERMEZ: hangi bilgisayarın bağlanabileceğini yine IP izin listesi belirler. Anahtar yalnızca
// geçmişin kime ait olduğunu söyler; adres değişince (DHCP, localhost yerine bilgisayar adı) geçmiş kaybolmaz.
//
// Anahtarsız istekler (eski istemciler, betikler) ve ilk kez gelen tarayıcılar IP'den tanınır: o adreste şu an
// yerel ajanı çalışan istemci, yoksa o adreste son günlerde görülen istemci. Hiçbiri yoksa eski kural geçerlidir
// (kayıt IP'ye aittir) ve o adreste ilk tanınan istemci bu eski kayıtları üstlenir.
import { createHash, randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import type { IstemciBilgisi } from '@yonga/protocol';
import type { Db } from './db.ts';
import { nowIso, tx } from './db.ts';
import { isLoopback, normalizeIp } from './ip.ts';

export const ISTEMCI_BASLIGI = 'x-yonga-istemci';
export const ISTEMCI_AD_BASLIGI = 'x-yonga-istemci-ad';
export const ISTEMCI_CEREZI = 'yonga_istemci';

const ANAHTAR_RE = /^[A-Za-z0-9_-]{32,128}$/;
/** Yerel ajan dakikada bir haber verir; bu süre boyunca haber yoksa kapalı sayılır. */
const AJAN_CANLI_MS = 150_000;
/** Anahtarsız gelen tarayıcı, bu kadar yakın zamanda aynı adreste görülen istemci sayılır (adres el değiştirmiş olabilir). */
const AYNI_ADRES_MS = 7 * 86_400_000;
/** Son görülme en çok bu sıklıkla yazılır. */
const TAZELEME_MS = 60_000;
/** Bu süredir kullanılmayan tarayıcı anahtarları silinir (istemci ve geçmişi kalır). */
const ANAHTAR_OMRU_MS = 400 * 86_400_000;
const CEREZ_SN = 400 * 86_400;

/** Kaydın sahibi: istemci tanınıyorsa kimliği, tanınmıyorsa yalnızca IP. */
export interface Sahip {
  ip: string;
  istemciId: number | null;
  /** Bilgisayar adı (yerel ajan bildirdiyse). */
  ad: string | null;
}

interface Satir {
  id: number;
  ad: string;
  son_ip: string;
  ajan_port: number | null;
  ajan_surum: string | null;
  ajan_gorulme: number | null;
  son_gorulme: number;
}

const ozet = (anahtar: string) => createHash('sha256').update(anahtar).digest('hex');

export const temizAd = (v: unknown): string =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()
        .slice(0, 80)
    : '';

export class IstemciDeposu {
  private readonly db: Db;
  private readonly simdi: () => number;
  private adresler: { set: Set<string>; zaman: number } | null = null;
  /** İstemci → kendi bilgisayarında saklanan sohbet sayısı (yerel ajan dakikada bir bildirir; kalıcı tutulmaz). */
  private readonly yerelSohbet = new Map<number, number>();

  constructor(db: Db, simdi: () => number = Date.now) {
    this.db = db;
    this.simdi = simdi;
  }

  // ------------------------------------------------------------ adres

  /** Gateway'in çalıştığı bilgisayarın kendi adresleri (30 sn önbellek). */
  private kendiAdresleri(): Set<string> {
    if (!this.adresler || this.simdi() - this.adresler.zaman > 30_000) {
      const set = new Set(['127.0.0.1', '::1']);
      for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) set.add(normalizeIp(a.address));
      this.adresler = { set, zaman: this.simdi() };
    }
    return this.adresler.set;
  }

  private kendisi(ip: string): boolean {
    return isLoopback(ip) || this.kendiAdresleri().has(ip);
  }

  /** Aynı bilgisayarın farklı adresleri (localhost, kendi LAN adresi) tek adres sayılır. */
  private makine(ip: string): string {
    return this.kendisi(ip) ? '127.0.0.1' : ip;
  }

  /** Bu adresle eşdeğer adresler (eski IP kayıtlarını bulmak için). */
  private esdeger(ip: string): string[] {
    return this.kendisi(ip) ? [...new Set([ip, ...this.kendiAdresleri()])] : [ip];
  }

  // ------------------------------------------------------------ tanıma

  private satir(id: number): Satir | undefined {
    return this.db.prepare('SELECT * FROM istemciler WHERE id = ?').get(id) as unknown as Satir | undefined;
  }

  private anahtarla(anahtar: string): Satir | undefined {
    return this.db
      .prepare('SELECT i.* FROM istemci_anahtarlari a JOIN istemciler i ON i.id = a.istemci_id WHERE a.ozet = ?')
      .get(ozet(anahtar)) as unknown as Satir | undefined;
  }

  private ajanAnahtariVar(id: number): boolean {
    return this.db.prepare("SELECT 1 FROM istemci_anahtarlari WHERE istemci_id = ? AND tur = 'ajan' LIMIT 1").get(id) !== undefined;
  }

  private ajanCanli(s: Satir): boolean {
    return s.ajan_port !== null && s.ajan_gorulme !== null && this.simdi() - s.ajan_gorulme < AJAN_CANLI_MS;
  }

  /** Bu adreste şu an yerel ajanı çalışan istemciler (ortak adres arkasında birden çok olabilir). */
  private adrestekiAjanlar(ip: string): Satir[] {
    return this.db
      .prepare('SELECT * FROM istemciler WHERE son_ip = ? AND ajan_port IS NOT NULL AND ajan_gorulme > ?')
      .all(this.makine(ip), this.simdi() - AJAN_CANLI_MS) as unknown as Satir[];
  }

  private adrestekiAjan(ip: string): Satir | null {
    const rows = this.adrestekiAjanlar(ip);
    return rows.length === 1 ? rows[0]! : null;
  }

  /** Anahtarsız istek için bu adresin istemcisi; adresi birden çok kişi paylaşıyorsa (NAT) kimse sayılmaz. */
  private adrestenTani(ip: string): Satir | null {
    const canli = this.adrestekiAjanlar(ip);
    if (canli.length) return canli.length === 1 ? canli[0]! : null;
    const r = this.db.prepare('SELECT * FROM istemciler WHERE son_ip = ? ORDER BY son_gorulme DESC LIMIT 1').get(this.makine(ip)) as unknown as
      | Satir
      | undefined;
    if (!r) return null;
    return this.kendisi(ip) || this.simdi() - r.son_gorulme < AYNI_ADRES_MS ? r : null;
  }

  private yeni(ip: string, ad: string): Satir {
    const id = Number(
      this.db.prepare('INSERT INTO istemciler (ad, son_ip, olusturma, son_gorulme) VALUES (?, ?, ?, ?)').run(ad, this.makine(ip), nowIso(), this.simdi())
        .lastInsertRowid,
    );
    return this.satir(id)!;
  }

  private anahtarEkle(anahtar: string, istemciId: number, tur: 'ajan' | 'tarayici'): void {
    this.db
      .prepare('INSERT INTO istemci_anahtarlari (ozet, istemci_id, tur, olusturma, son_gorulme) VALUES (?, ?, ?, ?, ?)')
      .run(ozet(anahtar), istemciId, tur, nowIso(), this.simdi());
  }

  /** `kaynak` istemcisinin geçmişini ve anahtarlarını `hedef`e taşır. */
  private birlestir(kaynak: number, hedef: number): void {
    tx(this.db, () => {
      this.db.prepare('UPDATE conversations SET istemci_id = ? WHERE istemci_id = ?').run(hedef, kaynak);
      this.db.prepare('UPDATE ekler SET istemci_id = ? WHERE istemci_id = ?').run(hedef, kaynak);
      this.db.prepare('UPDATE istemci_anahtarlari SET istemci_id = ? WHERE istemci_id = ?').run(hedef, kaynak);
      this.db.prepare('DELETE FROM istemciler WHERE id = ?').run(kaynak);
    });
  }

  /** Son görülmeyi yazar ve bu adresin sahipsiz (yalnızca IP'li) eski kayıtlarını istemciye bağlar. */
  private gor(s: Satir, ip: string, anahtar: string, ad: string): Satir {
    const m = this.makine(ip);
    const simdi = this.simdi();
    if (s.son_ip === m && simdi - s.son_gorulme < TAZELEME_MS && (!ad || ad === s.ad)) return s;
    this.db.prepare('UPDATE istemciler SET son_ip = ?, son_gorulme = ?, ad = CASE WHEN ? <> \'\' THEN ? ELSE ad END WHERE id = ?').run(m, simdi, ad, ad, s.id);
    this.db.prepare('UPDATE istemci_anahtarlari SET son_gorulme = ? WHERE ozet = ?').run(simdi, ozet(anahtar));
    this.ustlen(s.id, ip);
    return this.satir(s.id)!;
  }

  private ustlen(id: number, ip: string): void {
    const ips = this.esdeger(ip);
    const yer = ips.map(() => '?').join(',');
    for (const t of ['conversations', 'ekler']) {
      this.db.prepare(`UPDATE ${t} SET istemci_id = ? WHERE istemci_id IS NULL AND owner_ip IN (${yer})`).run(id, ...ips);
    }
  }

  /**
   * İsteğin sahibini bulur. Başlıktaki anahtar (yerel ajan) ilk kez görülüyorsa kaydedilir; bu adreste yalnızca
   * tarayıcıyla kullanılmış bir istemci varsa anahtar ona bağlanır (geçmiş bölünmez).
   */
  tani(ip: string, o: { baslik?: string | undefined; ad?: string | undefined; cerez?: string | undefined }): Sahip {
    const ad = temizAd(o.ad);
    const sahip = (s: Satir | null): Sahip => ({ ip, istemciId: s?.id ?? null, ad: s?.ad || null });

    if (o.baslik && ANAHTAR_RE.test(o.baslik)) {
      const bilinen = this.anahtarla(o.baslik);
      if (bilinen) return sahip(this.gor(bilinen, ip, o.baslik, ad));
      const aday = this.adrestenTani(ip);
      const s = aday && !this.ajanAnahtariVar(aday.id) ? aday : this.yeni(ip, ad);
      this.anahtarEkle(o.baslik, s.id, 'ajan');
      this.ustlen(s.id, ip);
      if (ad && ad !== s.ad) this.db.prepare('UPDATE istemciler SET ad = ? WHERE id = ?').run(ad, s.id);
      return sahip(this.satir(s.id)!);
    }

    if (o.cerez && ANAHTAR_RE.test(o.cerez)) {
      const bilinen = this.anahtarla(o.cerez);
      if (bilinen) {
        // Yalnızca tarayıcıyla kullanılan istemcinin bilgisayarında artık yerel ajan da varsa ikisi birdir.
        const ajan = this.adrestekiAjan(ip);
        if (ajan && ajan.id !== bilinen.id && !this.ajanAnahtariVar(bilinen.id)) {
          this.birlestir(bilinen.id, ajan.id);
          return sahip(ajan);
        }
        return sahip(this.gor(bilinen, ip, o.cerez, ''));
      }
    }
    return sahip(this.adrestenTani(ip));
  }

  /** Anahtarı olmayan tarayıcıya anahtar verir (çerez değeri). */
  tarayiciyaVer(ip: string): { anahtar: string; sahip: Sahip } {
    const s = this.adrestenTani(ip) ?? this.yeni(ip, '');
    const anahtar = randomBytes(32).toString('base64url');
    this.anahtarEkle(anahtar, s.id, 'tarayici');
    this.ustlen(s.id, ip);
    return { anahtar, sahip: { ip, istemciId: s.id, ad: s.ad || null } };
  }

  bilinenAnahtar(anahtar: string | undefined): boolean {
    return !!anahtar && ANAHTAR_RE.test(anahtar) && this.anahtarla(anahtar) !== undefined;
  }

  // ------------------------------------------------------------ yerel ajan

  /** Yerel ajan açık (port) ya da kapandı (null). */
  ajanBildir(istemciId: number, port: number | null, surum: string | null, sohbet = 0): void {
    this.yerelSohbet.set(istemciId, port === null ? 0 : sohbet);
    this.db.prepare('UPDATE istemciler SET ajan_port = ?, ajan_surum = ?, ajan_gorulme = ? WHERE id = ?').run(port, surum, port === null ? null : this.simdi(), istemciId);
  }

  /** Bu bilgisayarda çalışan yerel ajan; bilinmiyorsa null. */
  ajan(sahip: Sahip): IstemciBilgisi['ajan'] {
    const kendi = sahip.istemciId !== null ? this.satir(sahip.istemciId) : undefined;
    const s = kendi && this.ajanCanli(kendi) && kendi.son_ip === this.makine(sahip.ip) ? kendi : this.adrestekiAjan(sahip.ip);
    return s ? { port: s.ajan_port!, surum: s.ajan_surum, sohbet: this.yerelSohbet.get(s.id) ?? 0 } : null;
  }

  // ------------------------------------------------------------ sahiplik

  /** Kaydın bu sahibe ait olma koşulu (conversations ve ekler tabloları). */
  kosul(s: Sahip): { sql: string; args: (string | number)[] } {
    const ips = this.esdeger(s.ip);
    const ipli = `(istemci_id IS NULL AND owner_ip IN (${ips.map(() => '?').join(',')}))`;
    return s.istemciId === null ? { sql: ipli, args: ips } : { sql: `(istemci_id = ? OR ${ipli})`, args: [s.istemciId, ...ips] };
  }

  temizle(): number {
    return Number(
      this.db.prepare("DELETE FROM istemci_anahtarlari WHERE tur = 'tarayici' AND son_gorulme < ?").run(this.simdi() - ANAHTAR_OMRU_MS).changes,
    );
  }
}

export function istemciCerezi(anahtar: string): string {
  return `${ISTEMCI_CEREZI}=${anahtar}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${CEREZ_SN}`;
}
