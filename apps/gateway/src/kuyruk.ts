// Eşzamanlılık sınırı, öncelik kuyruğu ve model değişimi (thrash) koruması.
//
// Kuyruk "hat" başınadır: aynı model sunucusu köküne (ör. llama.cpp router'ı http://127.0.0.1:8800) giden
// bütün sunucu kayıtları tek hattadır. Hat içinde her model kendi eşzamanlılık sınırıyla çalışır.
//
// Model değişimi: router'da (models-max 1) bir model çalışırken başka modele istek gitmesi, çalışan modeli
// boşaltıp diğerini yükletir (büyük modelde dakikalar; süren iş bozulabilir). Bu yüzden hatta başka bir model
// çalışıyorsa ve istenen model bellekte değilse istek, çalışanlar bitene dek bekler. Router modeli zaten yüklü
// tutuyorsa (models-max 2) beklemez. Yüklü modeller router'ın /models yanıtından okunur; router değilse kısıt yok.
//
// Sıra: etkileşimli istekler (sohbet, ajan turu) arka plan işlerinin (`x-yonga-oncelik: arka-plan`) önüne girer;
// aynı öncelikte geliş sırası korunur. Model değişimi bekleyen istek arkasındakileri de bekletir (aç kalmasın).
// İstemci bekleme sırasında bağlantıyı keserse istek kuyruktan düşer ve sunucuya hiç gitmez.

import type { IstekTuru, KuyrukSirasi } from '@yonga/protocol';

export type Oncelik = 'etkilesimli' | 'arka-plan';

/** İsteği kimin, ne için gönderdiği (kuyruk görünümleri için; sırayı etkilemez). */
export interface IstekKimligi {
  tur: IstekTuru;
  istemciId: number | null;
  ip: string | null;
  ad: string | null;
}

/** Kuyruktaki ya da çalışan bir istek; bitenler için `bitis` ve `sonuc` dolar. */
export interface KuyrukKaydi {
  id: number;
  hat: string;
  kim: IstekKimligi | null;
  profil: string | null;
  model: string;
  oncelik: Oncelik;
  giris: number;
  basla: number | null;
  sebep: string | null;
  bitis: number | null;
  sonuc: 'bitti' | 'vazgecildi' | null;
}

const GECMIS_SINIRI = 300;

export interface Talep {
  /** Paylaşılan kaynak: model sunucusunun kökü. */
  hat: string;
  /** Sunucu kaydı (istatistik ve sınır güncellemesi için). */
  sunucu: number;
  /** Hattaki model adı. */
  model: string;
  /** Bu model için eşzamanlı istek sınırı; 0 = sınırsız. */
  limit: number;
  oncelik: Oncelik;
  signal: AbortSignal;
  /** İstek beklemeye girince, bekleme nedeni ya da sırası değişince çağrılır. */
  bekliyor?: (sebep: string, sira: KuyrukSirasi) => void;
  kim?: IstekKimligi | undefined;
  profil?: string | undefined;
  /**
   * Hattı tek başına kullanır (görsel üretimi: GPU'daki modeller boşaltılır). Hatta çalışan istekler bitince başlar;
   * sürerken hattaki diğer istekler bekler.
   */
  ozel?: boolean;
}

/** Hatta bellekte duran modeller; null = bilinmiyor ya da router değil (model değişimi kısıtı uygulanmaz). */
export type YukluModeller = (hat: string) => Promise<Set<string> | null>;

export interface KuyrukDurumu {
  aktif: number;
  bekleyen: number;
  bekleyenArkaPlan: number;
  /** İlk bekleyenin nedeni. */
  not: string | null;
}

export interface HatDurumu {
  calisan: Record<string, number>;
  bekleyen: number;
}

interface Bekleyen {
  t: Talep;
  ver: () => void;
  sebep: string | null;
  /** Son bildirilen neden ve sıra. */
  bildirilen: string;
  kayit: KuyrukKaydi;
}

interface Hat {
  aktif: Map<string, number>;
  sunucuAktif: Map<number, number>;
  bekleyenler: Bekleyen[];
  yuklu: { set: Set<string> | null; zaman: number } | null;
  sorguda: boolean;
  zamanlayici: NodeJS.Timeout | null;
  /** Hatta çalışan istek yokken bir modelin başladığı son an (model değişimi olmuş olabilir). */
  sonGecis: number;
  /** Özel (tek başına) kullanım sürüyor. */
  ozel: boolean;
}

/** Yüklü model bilgisi bu kadar eski olana dek kullanılır. */
const YUKLU_TAZE_MS = 3000;
/** Model değişimi bekleyen varken yüklü modeller bu aralıkla yeniden sorulur (yönetimden yükleme olabilir). */
const YUKLU_YOKLAMA_MS = 5000;
/**
 * Boş hatta yeni model başladıktan sonra bu süre boyunca router'ın listesindeki diğer modeller bellekte sayılmaz:
 * router eskisini boşaltıp yenisini yüklerken /models bir süre eski durumu gösterebilir.
 */
const GECIS_MS = 10_000;

const toplam = (m: Map<unknown, number>) => [...m.values()].reduce((a, b) => a + b, 0);
const artir = <K>(m: Map<K, number>, k: K, d: number) => {
  const v = (m.get(k) ?? 0) + d;
  if (v > 0) m.set(k, v);
  else m.delete(k);
};

export class Kuyruk {
  private readonly hatlar = new Map<string, Hat>();
  private readonly yukluModeller: YukluModeller | null;
  private readonly gecisMs: number;
  private sonId = 0;
  private readonly calisanlar = new Map<number, KuyrukKaydi>();
  private readonly bitenler: KuyrukKaydi[] = [];

  constructor(yukluModeller: YukluModeller | null = null, opts: { gecisMs?: number } = {}) {
    this.yukluModeller = yukluModeller;
    this.gecisMs = opts.gecisMs ?? GECIS_MS;
  }

  private hat(ad: string): Hat {
    let h = this.hatlar.get(ad);
    if (!h) {
      h = { aktif: new Map(), sunucuAktif: new Map(), bekleyenler: [], yuklu: null, sorguda: false, zamanlayici: null, sonGecis: 0, ozel: false };
      this.hatlar.set(ad, h);
    }
    return h;
  }

  /**
   * Yer açılınca serbest bırakma fonksiyonunu verir (birden çok çağrı zararsız).
   * `signal` iptal edilirse kuyruktan çıkarılır ve iptal nedeniyle reddedilir.
   */
  acquire(t: Talep): Promise<() => void> {
    if (t.signal.aborted) return Promise.reject(t.signal.reason);
    const h = this.hat(t.hat);
    t.limit = Math.max(0, Math.floor(t.limit) || 0);
    const kayit: KuyrukKaydi = {
      id: ++this.sonId,
      hat: t.hat,
      kim: t.kim ?? null,
      profil: t.profil ?? null,
      model: t.model,
      oncelik: t.oncelik,
      giris: Date.now(),
      basla: null,
      sebep: null,
      bitis: null,
      sonuc: null,
    };
    return new Promise((resolve, reject) => {
      const b: Bekleyen = {
        t,
        sebep: null,
        bildirilen: '',
        kayit,
        ver: () => {
          kayit.basla = Date.now();
          kayit.sebep = null;
          this.calisanlar.set(kayit.id, kayit);
          t.signal.removeEventListener('abort', iptal);
          if (toplam(h.aktif) === 0) h.sonGecis = Date.now();
          if (t.ozel) h.ozel = true;
          artir(h.aktif, t.model, 1);
          artir(h.sunucuAktif, t.sunucu, 1);
          resolve(this.birakici(t, h, kayit));
        },
      };
      const iptal = () => {
        const i = h.bekleyenler.indexOf(b);
        if (i >= 0) h.bekleyenler.splice(i, 1);
        this.bitir(kayit, 'vazgecildi');
        reject(t.signal.reason ?? new Error('istemci ayrıldı'));
        this.pompala(t.hat, h);
      };
      t.signal.addEventListener('abort', iptal, { once: true });
      // Etkileşimli: son etkileşimli bekleyenin arkasına (arka plan işlerinin önüne). Arka plan: en sona.
      const ilkArkaPlan = t.oncelik === 'etkilesimli' ? h.bekleyenler.findIndex((x) => x.t.oncelik === 'arka-plan') : -1;
      if (ilkArkaPlan < 0) h.bekleyenler.push(b);
      else h.bekleyenler.splice(ilkArkaPlan, 0, b);
      this.pompala(t.hat, h);
    });
  }

  /** Yönetimden sınır değişince bekleyenlere yer açılmış olabilir. */
  setLimit(sunucu: number, limit: number): void {
    const l = Math.max(0, Math.floor(limit) || 0);
    for (const [ad, h] of this.hatlar) {
      for (const b of h.bekleyenler) if (b.t.sunucu === sunucu) b.t.limit = l;
      this.pompala(ad, h);
    }
  }

  /** Sunucu kaydı başına sayılar (yönetim tablosu). */
  durum(sunucu: number): KuyrukDurumu {
    let aktif = 0;
    let bekleyen = 0;
    let bekleyenArkaPlan = 0;
    let not: string | null = null;
    for (const h of this.hatlar.values()) {
      aktif += h.sunucuAktif.get(sunucu) ?? 0;
      for (const b of h.bekleyenler) {
        if (b.t.sunucu !== sunucu) continue;
        bekleyen++;
        if (b.t.oncelik === 'arka-plan') bekleyenArkaPlan++;
        not ??= b.sebep;
      }
    }
    return { aktif, bekleyen, bekleyenArkaPlan, not };
  }

  /** Hat başına: hangi model kaç istekle çalışıyor, kaç istek bekliyor. */
  hatDurumu(ad: string): HatDurumu {
    const h = this.hatlar.get(ad);
    return { calisan: h ? Object.fromEntries(h.aktif) : {}, bekleyen: h?.bekleyenler.length ?? 0 };
  }

  /** Bütün hatlardaki istekler: çalışanlar başlama, bekleyenler sıra düzeninde (`sira` 1'den başlar). */
  isler(): (KuyrukKaydi & { sira: number | null })[] {
    const bekleyen = [...this.hatlar.values()].flatMap((h) => h.bekleyenler.map((b, i) => ({ ...b.kayit, sebep: b.sebep, sira: i + 1 })));
    return [...[...this.calisanlar.values()].map((k) => ({ ...k, sira: null })), ...bekleyen];
  }

  /** Biten istekler, en yeni önce (bellekte tutulur). */
  gecmis(): readonly KuyrukKaydi[] {
    return [...this.bitenler].reverse();
  }

  private bitir(k: KuyrukKaydi, sonuc: 'bitti' | 'vazgecildi'): void {
    this.calisanlar.delete(k.id);
    k.bitis = Date.now();
    k.sonuc = sonuc;
    k.sebep = null;
    this.bitenler.push(k);
    if (this.bitenler.length > GECMIS_SINIRI) this.bitenler.shift();
  }

  private birakici(t: Talep, h: Hat, kayit: KuyrukKaydi): () => void {
    let birakildi = false;
    return () => {
      if (birakildi) return;
      birakildi = true;
      if (t.ozel) {
        h.ozel = false;
        // Modeller boşaltılmış olabilir: yüklü bilgisi yeniden sorulsun.
        h.yuklu = null;
      }
      this.bitir(kayit, 'bitti');
      artir(h.aktif, t.model, -1);
      artir(h.sunucuAktif, t.sunucu, -1);
      this.pompala(t.hat, h);
    };
  }

  /** İstenen model hemen çalışabilir mi (model değişimi gerektirmiyor mu)? undefined = henüz bilinmiyor. */
  private yerlesik(h: Hat, model: string): boolean | undefined {
    if (toplam(h.aktif) === 0 || (h.aktif.get(model) ?? 0) > 0) return true;
    if (!this.yukluModeller) return true;
    if (!h.yuklu || Date.now() - h.yuklu.zaman > YUKLU_TAZE_MS) return undefined;
    if (h.yuklu.set === null) return true;
    if (Date.now() - h.sonGecis < this.gecisMs) return false;
    return h.yuklu.set.has(model);
  }

  private sorgula(ad: string, h: Hat): void {
    if (h.sorguda || !this.yukluModeller) return;
    h.sorguda = true;
    this.yukluModeller(ad)
      .catch(() => null)
      .then((set) => {
        h.yuklu = { set, zaman: Date.now() };
        h.sorguda = false;
        this.pompala(ad, h);
      });
  }

  private pompala(ad: string, h: Hat): void {
    let i = 0;
    let degisimBekleyen: Bekleyen | null = null;
    while (i < h.bekleyenler.length) {
      const b = h.bekleyenler[i]!;
      if (degisimBekleyen) {
        b.sebep = degisimBekleyen.t.ozel ? 'Sırada bekleniyor: önce görsel üretimi yapılacak.' : `Sırada bekleniyor: önce "${degisimBekleyen.t.model}" modeline geçilecek.`;
        i++;
        continue;
      }
      const t = b.t;
      if (h.ozel) {
        b.sebep = "Bu model sunucusunun GPU'su görsel üretiminde; bitince sıradaki istek çalışacak.";
        i++;
        continue;
      }
      if (t.ozel) {
        if (toplam(h.aktif) > 0) {
          const calisan = [...h.aktif].map(([m, n]) => `"${m}" (${n} istek)`).join(', ');
          b.sebep = `Model sunucusunda ${calisan} çalışıyor; bitince görsel üretimi başlayacak.`;
          degisimBekleyen = b;
          i++;
          continue;
        }
        h.bekleyenler.splice(i, 1);
        b.ver();
        continue;
      }
      const yer = this.yerlesik(h, t.model);
      if (yer !== true) {
        // Model değişimi gerekiyor (ya da router'a soruluyor): çalışanlar bitene dek bu ve arkasındakiler bekler.
        if (yer === undefined) this.sorgula(ad, h);
        const calisan = [...h.aktif].map(([m, n]) => `"${m}" (${n} istek)`).join(', ');
        b.sebep = `Aynı model sunucusunda ${calisan} çalışıyor; bitince "${t.model}" yüklenecek.`;
        degisimBekleyen = b;
        i++;
        continue;
      }
      const modelAktif = h.aktif.get(t.model) ?? 0;
      if (t.limit > 0 && modelAktif >= t.limit) {
        b.sebep = `Model sunucusu dolu (${modelAktif}/${t.limit} istek); sırada bekleniyor.`;
        i++;
        continue;
      }
      h.bekleyenler.splice(i, 1);
      b.ver();
    }
    this.bildir(h);
    // Model değişimi bekleyen varken router'a ara ara sor: yönetimden model yüklenmiş olabilir.
    if (degisimBekleyen && this.yukluModeller && !h.zamanlayici) {
      h.zamanlayici = setTimeout(() => {
        h.zamanlayici = null;
        this.sorgula(ad, h);
      }, YUKLU_YOKLAMA_MS);
      h.zamanlayici.unref();
    }
    if (!degisimBekleyen && h.zamanlayici) {
      clearTimeout(h.zamanlayici);
      h.zamanlayici = null;
    }
    if (h.bekleyenler.length === 0 && toplam(h.aktif) === 0 && !h.sorguda && this.hatlar.get(ad) === h) this.hatlar.delete(ad);
  }

  /** Nedeni ya da sırası değişen bekleyenlere haber verir. */
  private bildir(h: Hat): void {
    const calisan = toplam(h.aktif);
    h.bekleyenler.forEach((b, i) => {
      if (b.sebep === null) return;
      const sira = { sira: i + 1, toplam: h.bekleyenler.length, calisan };
      const anahtar = `${sira.sira}/${sira.toplam}/${calisan} ${b.sebep}`;
      if (b.bildirilen === anahtar) return;
      b.bildirilen = anahtar;
      try {
        b.t.bekliyor?.(b.sebep, sira);
      } catch {
        /* bildirim hatası kuyruğu bozmasın */
      }
    });
  }
}
