// Harici CLI kaynaklarının yerel arayüz uçları: liste, ayar, deneme, durum ve ayar dosyasından ekleme. API anahtarı ve
// başlık değerleri hiçbir yanıtta geri verilmez.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { CliAyarDosyasi, CliBilgisi, CliDenemesi, CliDurumu, CliListesi, CliOnizleme } from '@yonga/protocol';
import {
  CLI_HAZIR,
  cliAyarDosyasi,
  cliAyarKlasoru,
  cliDosyasi,
  cliKaydi,
  cliOku,
  cliSor,
  cliYaz,
  hizmetDurumu,
  hizmetModelleri,
  hizmetSor,
  iceAktarmaOku,
  komutCoz,
  streamCli,
  yerelAdresMi,
  type CliKaynagi,
  type IceAktarma,
} from '@yonga/core';

const komutYolu = (komut: string): string | null => {
  const c = komut ? komutCoz(komut) : null;
  return c ? (c.on[0] ?? c.dosya) : null;
};

const bilgi = (k: CliKaynagi): CliBilgisi => {
  const { apiAnahtari, ortam, basliklar, modelBilgisi: _, ...gerisi } = k;
  return {
    ...gerisi,
    anahtarVar: apiAnahtari !== '',
    ortamAdlari: Object.keys(ortam),
    baslikAdlari: Object.keys(basliklar),
    bulunan: komutYolu(k.komut),
    hazir: CLI_HAZIR.some((h) => h.ad === k.ad),
  };
};

export function cliListesi(dir: string): CliListesi {
  const { kaynaklar, hata } = cliOku(dir);
  return { dosya: cliDosyasi(dir), hata, kaynaklar: kaynaklar.map(bilgi) };
}

/** Kaydı değiştirir ya da ekler. `apiAnahtari` verilmezse eskisi kalır, boş verilirse silinir. */
export function cliKaydet(dir: string, ad: string, govde: Record<string, unknown>): CliListesi {
  const { kaynaklar, hata } = cliOku(dir);
  const eski = kaynaklar.find((k) => k.ad === ad);
  const yeni = cliKaydi({ ...eski, ...govde, ad });
  // Okunamayan kayıtlar yazınca kaybolur: elle düzeltilebilsin diye dosyanın o hâli saklanır.
  if (hata) copyFileSync(cliDosyasi(dir), `${cliDosyasi(dir)}.bozuk`);
  cliYaz(dir, eski ? kaynaklar.map((k) => (k.ad === ad ? yeni : k)) : [...kaynaklar, yeni]);
  return cliListesi(dir);
}

export function cliSil(dir: string, ad: string): CliListesi {
  const silinen = cliOku(dir).kaynaklar.find((k) => k.ad === ad);
  cliYaz(dir, cliOku(dir).kaynaklar.filter((k) => k.ad !== ad));
  if (silinen?.ayarDosyasi) rmSync(cliAyarKlasoru(dir, silinen.ad), { recursive: true, force: true });
  return cliListesi(dir);
}

// ---------------------------------------------------------------- ayar dosyasından ekleme

/** İstek gövdesindeki dosyalar; en çok 5 dosya, toplam 2 MB. */
export function ayarDosyalari(v: unknown): CliAyarDosyasi[] {
  const d = (Array.isArray(v) ? v : []).filter((x): x is CliAyarDosyasi => !!x && typeof x.ad === 'string' && typeof x.metin === 'string');
  if (!d.length) throw new Error('Dosya yok.');
  if (d.length > 5 || d.reduce((n, x) => n + x.metin.length, 0) > 2 * 1024 * 1024) throw new Error('Ayar dosyası için çok büyük (en çok 5 dosya, toplam 2 MB).');
  return d.map((x) => ({ ad: path.basename(x.ad).slice(0, 200) || 'dosya', metin: x.metin }));
}

export function iceAktarOnizle(dir: string, dosyalar: CliAyarDosyasi[]): CliOnizleme {
  const i = iceAktarmaOku(dosyalar);
  const kayitli = cliOku(dir).kaynaklar;
  return {
    tur: i.tur,
    uyarilar: i.uyarilar,
    kaynaklar: i.kaynaklar.map(({ kayit: k, engel, anahtar, uyarilar }) => ({
      ad: k.ad,
      etiket: k.etiket,
      hedef: k.tur === 'hizmet' ? k.adres : [k.komut, ...k.argumanlar].join(' '),
      modeller: k.modeller.map((m) => ({ ad: m, etiket: k.modelBilgisi[m]?.etiket ?? m, baglam: k.modelBilgisi[m]?.baglam ?? null })),
      anahtar,
      apiAnahtariDegiskeni: k.apiAnahtariDegiskeni,
      baslikAdlari: Object.keys(k.basliklar),
      engel,
      uyarilar,
      yerine: kayitli.some((x) => x.ad === k.ad && (x.etkin || !CLI_HAZIR.some((h) => h.ad === x.ad))),
    })),
    opencode: i.opencode ? { bulunan: komutYolu('opencode'), uyarilar: i.opencode.uyarilar } : null,
  };
}

/** Dosyanın kopyasını ayar klasörüne koyar ve OpenCode'u onunla çalıştıran kaydı döner. */
function olduguGibi(dir: string, o: NonNullable<IceAktarma['opencode']>): CliKaynagi {
  const ad = `opencode-${o.ilk}`.slice(0, 32).replace(/-+$/, '');
  const baglamlar = Object.values(o.baglamlar);
  const k = cliKaydi({
    ad,
    tur: 'opencode',
    etiket: `OpenCode · ${o.etiket}`,
    etkin: true,
    komut: 'opencode',
    modeller: o.modeller,
    modelBilgisi: Object.fromEntries(Object.entries(o.baglamlar).map(([m, baglam]) => [m, { baglam }])),
    baglam: baglamlar.length ? Math.min(...baglamlar) : 128_000,
    adres: o.adres,
    ayarDosyasi: true,
  });
  mkdirSync(cliAyarKlasoru(dir, ad), { recursive: true });
  writeFileSync(cliAyarDosyasi(dir, ad), o.metin, { mode: 0o600 });
  return k;
}

/**
 * Önizlenen dosyayı kaydeder. `uyarla`: seçilen her hizmet Yonga'nın kendi kaydı olur ve doğrudan bağlanılır.
 * `dosya`: OpenCode dosyayı olduğu gibi kullanarak çalıştırılır. Dosya her iki istekte de gönderilir, arada saklanmaz.
 */
export async function iceAktar(dir: string, govde: Record<string, unknown>): Promise<CliListesi & { eklenen: string[]; notlar: string[] }> {
  const i = iceAktarmaOku(ayarDosyalari(govde.dosyalar));
  const { kaynaklar: eskiler, hata } = cliOku(dir);
  const notlar: string[] = [];
  let yeniler: CliKaynagi[];
  if (govde.bicim === 'dosya') {
    if (!i.opencode) throw new Error('Bu dosya olduğu gibi kullanılamaz; OpenCode ayarı değil.');
    yeniler = [olduguGibi(dir, i.opencode)];
  } else {
    const secilen = new Set(Array.isArray(govde.secilen) ? govde.secilen : i.kaynaklar.map((k) => k.kayit.ad));
    const anahtarlar = (govde.anahtarlar ?? {}) as Record<string, unknown>;
    yeniler = i.kaynaklar.filter((k) => secilen.has(k.kayit.ad) && !k.engel).map((k) => k.kayit);
    if (!yeniler.length) throw new Error('Eklenecek hizmet seçilmedi.');
    for (const k of yeniler) {
      const girilen = anahtarlar[k.ad];
      const eski = eskiler.find((x) => x.ad === k.ad);
      if (typeof girilen === 'string' && girilen.trim()) k.apiAnahtari = girilen.trim();
      // Aynı adrese yeniden eklemede daha önce girilen anahtar korunur; adres değiştiyse başka yere gönderilmez.
      else if (!k.apiAnahtari && eski?.apiAnahtari && eski.adres === k.adres) k.apiAnahtari = eski.apiAnahtari;
      if (k.tur === 'hizmet' && !k.modeller.length) {
        try {
          const m = (await hizmetModelleri(k)).filter((x) => /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/.test(x));
          k.modeller = m.slice(0, 40);
          notlar.push(m.length ? `${k.etiket}: dosyada model yoktu, hizmetin listesinden ${k.modeller.length} model alındı.` : `${k.etiket}: hizmet model bildirmedi; adını Ayarlar'dan yazın.`);
        } catch (err) {
          notlar.push(`${k.etiket}: dosyada model yok, liste de alınamadı (${(err as Error).message}). Model adını Ayarlar'dan yazın.`);
        }
      }
    }
    yeniler = yeniler.map((k) => cliKaydi(k));
  }
  if (hata) copyFileSync(cliDosyasi(dir), `${cliDosyasi(dir)}.bozuk`);
  const adlar = new Set(yeniler.map((k) => k.ad));
  cliYaz(dir, [...yeniler, ...eskiler.filter((k) => !adlar.has(k.ad))]);
  onbellek.clear();
  return { ...cliListesi(dir), eklenen: [...adlar], notlar };
}

// ---------------------------------------------------------------- durum

/** Ollama sunucusunun adresi: kaynağın ya da bu bilgisayarın OLLAMA_HOST değeri. */
function ollamaAdresi(k: CliKaynagi): string {
  const h = (k.ortam.OLLAMA_HOST ?? process.env.OLLAMA_HOST ?? '').trim().replace(/\/+$/, '');
  const tam = /^https?:\/\//.test(h) ? h : `http://${h || '127.0.0.1'}`;
  try {
    const u = new URL(tam);
    if (u.hostname === '0.0.0.0') u.hostname = '127.0.0.1';
    if (!u.port && !/^https?:\/\/[^/]+:\d+$/.test(tam)) u.port = '11434';
    return u.origin;
  } catch {
    return 'http://127.0.0.1:11434';
  }
}

async function durumBak(k: CliKaynagi): Promise<Omit<CliDurumu, 'ad'>> {
  if (k.tur === 'hizmet') return hizmetDurumu(k);
  if (!komutYolu(k.komut)) {
    return {
      durum: 'yok',
      metin: k.ayarDosyasi
        ? 'OpenCode bu bilgisayarda kurulu değil (opencode komutu bulunamadı). Dosyayı yeniden bırakıp "Yonga\'ya uyarla"yı seçerseniz OpenCode gerekmez.'
        : `${k.etiket} bu bilgisayarda kurulu değil: "${k.komut}" komutu bulunamadı.`,
    };
  }
  if (k.tur === 'ollama') {
    const adres = ollamaAdresi(k);
    const y = await hizmetSor({ ...k, adres, basliklar: {}, apiAnahtari: '', apiAnahtariDegiskeni: '' }, '/api/version', 3000);
    if (y.durum === null) return { durum: 'kapali', metin: `Ollama açık değil: ${new URL(adres).host} yanıt vermiyor. Başlat menüsünden Ollama'yı açın.` };
    return { durum: 'hazir', metin: 'Ollama açık.' };
  }
  // OpenCode'un bağlanacağı hizmet kapalıysa istek de düşer; anahtarı OpenCode bildiği için 401 sorun sayılmaz.
  if (k.adres) {
    const y = await hizmetSor({ ...k, basliklar: {}, apiAnahtari: '', apiAnahtariDegiskeni: '' }, '/models', 6000);
    if (y.durum === null) return { durum: yerelAdresMi(k.adres) ? 'kapali' : 'erisim', metin: y.hata! };
  }
  return { durum: 'hazir', metin: 'Komut kurulu. Oturumun açık olup olmadığı ilk istekte anlaşılır.' };
}

const onbellek = new Map<string, { zaman: number; sonuc: Promise<Omit<CliDurumu, 'ad'>> }>();

/** Açık kaynakların durumu (`ad` verilirse yalnızca o). İstem göndermez; birkaç saniyelik önbellekle. */
export async function cliDurumlari(dir: string, ad: string | null, taze: boolean): Promise<CliDurumu[]> {
  const secilen = cliOku(dir).kaynaklar.filter((k) => k.etkin && (!ad || k.ad === ad));
  return Promise.all(
    secilen.map(async (k) => {
      // Ayar değişince eski sonuç kullanılmaz.
      const anahtar = JSON.stringify([dir, k]);
      let o = onbellek.get(anahtar);
      if (!o || taze || Date.now() - o.zaman > 8000) {
        if (onbellek.size > 100) onbellek.clear();
        o = { zaman: Date.now(), sonuc: durumBak(k).catch((err: Error) => ({ durum: 'erisim' as const, metin: err.message })) };
        onbellek.set(anahtar, o);
      }
      return { ad: k.ad, ...(await o.sonuc) };
    }),
  );
}

/** Kaynağın kendi model listesi (ücretsiz, istem göndermez). */
export async function cliYerelModeller(dir: string, k: CliKaynagi): Promise<string[]> {
  if (k.tur === 'hizmet') return hizmetModelleri(k);
  if (k.tur !== 'ollama') return [];
  const r = await cliSor(k, ['list'], path.join(dir, 'cli-calisma'));
  if (!r.ok) throw new Error(r.cikti.slice(-300) || `"${k.komut}" çalıştırılamadı.`);
  return r.cikti
    .split(/\r?\n/)
    .slice(1)
    .map((s) => s.trim().split(/\s+/)[0] ?? '')
    .filter(Boolean);
}

/** Ollama bağlamı sunucusunda ayarlanır ve varsayılanı küçüktür (4096): ajan istemi sığmaz, araçlar kesilir. */
async function ollamaUyarisi(dir: string, k: CliKaynagi, model: string): Promise<string | null> {
  const [baslik = '', ...satirlar] = (await cliSor(k, ['ps'], path.join(dir, 'cli-calisma'))).cikti.split(/\r?\n/);
  const yer = baslik.indexOf('CONTEXT');
  const satir = satirlar.find((s) => s.startsWith(model));
  const baglam = yer >= 0 && satir ? Number.parseInt(satir.slice(yer), 10) : NaN;
  if (!(baglam < 16_384)) return null;
  return `Ollama bu modeli ${baglam} token bağlamla açıyor; sohbet için yeter, ajan için azdır (araç tanımları kesilir). Ollama'yı OLLAMA_CONTEXT_LENGTH=32768 ortam değişkeniyle yeniden başlatın.`;
}

/** Tek kısa istemle dener (barındırılan CLI'larda birkaç token harcar; yalnızca kullanıcı isteyince). */
export async function cliDene(dir: string, k: CliKaynagi, model: string | null, signal: AbortSignal): Promise<CliDenemesi> {
  const t = Date.now();
  let metin = '';
  try {
    const ac = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
    for await (const p of streamCli({ kaynak: k, model, messages: [{ role: 'user', content: 'Yalnızca şu tek kelimeyi yaz: tamam' }], dir }, ac)) {
      if (p.type === 'delta') metin += p.text;
      if (metin.length > 500) break;
    }
    return { ok: true, metin: metin.trim().slice(0, 500), sureMs: Date.now() - t, uyari: k.tur === 'ollama' && model ? await ollamaUyarisi(dir, k, model) : null };
  } catch (err) {
    const e = err as Error;
    return { ok: false, metin: e.name === 'TimeoutError' ? '120 sn içinde yanıt gelmedi.' : e.message, sureMs: Date.now() - t, uyari: null };
  }
}
