// OpenAI uyumlu bir hizmete bu bilgisayardan doğrudan bağlanma ("hizmet" türündeki kaynaklar).
//
// OpenCode gibi araçların ayar dosyası aslında bir adres, bir anahtar ve model adlarıdır (cli-ice-aktar.ts bunu okur).
// Yonga aynı adrese kendisi bağlanınca arada başka bir programın kurulu ya da açık olması gerekmez; araç çağrıları da
// metinden ayıklanmaz, hizmetin kendi biçimiyle gelir.
import { Agent as HttpAjani, request as httpIstek } from 'node:http';
import { Agent as HttpsAjani, request as httpsIstek } from 'node:https';
import tls from 'node:tls';
import type { CliIstegi, CliKaynagi } from './cli-model.ts';
import { ModelError, streamChat, type ModelEndpoint, type StreamPart } from './model.ts';

/** Tek yanıtta istenecek en fazla token (hizmetin sınırı daha büyük olsa da). */
export const EN_COK_CIKTI = 32_000;

const YEREL = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0)$/i;
/** Adres bu bilgisayarı mı gösteriyor? (Kapalıysa ileti "programı açın" der, proxy kullanılmaz.) */
export function yerelAdresMi(adres: string): boolean {
  try {
    return YEREL.test(new URL(adres).hostname);
  } catch {
    return false;
  }
}

/** "{env:AD}" yer tutucularını ortam değişkeniyle doldurur (OpenCode'un yazımı). Tanımsız değişken boş metindir. */
export const ortamCoz = (s: string, env: NodeJS.ProcessEnv = process.env): string => s.replace(/\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, d: string) => env[d] ?? '');

/** İstekte kullanılacak anahtar: kayıtlı olan, yoksa adı verilen ortam değişkeni. */
export const hizmetAnahtari = (k: CliKaynagi): string => ortamCoz(k.apiAnahtari).trim() || (k.apiAnahtariDegiskeni ? (process.env[k.apiAnahtariDegiskeni] ?? '').trim() : '');

export function hizmetBasliklari(k: CliKaynagi): Record<string, string> {
  const b: Record<string, string> = {};
  const anahtar = hizmetAnahtari(k);
  if (anahtar) b.authorization = `Bearer ${anahtar}`;
  for (const [ad, deger] of Object.entries(k.basliklar)) b[ad.toLowerCase()] = ortamCoz(deger);
  return b;
}

let sertifikalar: string[] | null = null;
/**
 * Kurum ağında hizmetin sertifikasını çoğu zaman yalnızca Windows'un deposundaki kök onaylar, dışarı da proxy ile
 * çıkılır (HTTPS_PROXY); Node ikisine de kendiliğinden bakmaz. Bu bilgisayardaki adrese proxy ile gidilmez.
 */
function baglantiAjani(adres: string): HttpAjani {
  const proxyEnv = yerelAdresMi(adres) ? undefined : process.env;
  if (!adres.startsWith('https:')) return new HttpAjani({ proxyEnv });
  if (!sertifikalar) {
    try {
      sertifikalar = [...new Set([...tls.getCACertificates('default'), ...tls.getCACertificates('system')])];
    } catch {
      sertifikalar = [...tls.rootCertificates];
    }
  }
  return new HttpsAjani({ ca: sertifikalar, proxyEnv });
}

const kod = (err: unknown) => (err as NodeJS.ErrnoException).code ?? (err as Error).message;

/** Bağlantı hatasının kullanıcıya söylenecek hali. */
function agIletisi(k: CliKaynagi, err: unknown): string {
  const c = kod(err);
  const adres = new URL(k.adres);
  if (yerelAdresMi(k.adres)) return `${k.etiket} açık değil: bu bilgisayarda ${adres.host} adresi yanıt vermiyor${c === 'ECONNREFUSED' ? '' : ` (${c})`}. Programı başlatıp yeniden deneyin.`;
  if (/CERT|SELF_SIGNED|UNABLE_TO/.test(c)) return `${k.etiket}: ${adres.host} sertifikası doğrulanamadı (${c}). Kurumunuzun kök sertifikası Windows'ta kurulu olmalı.`;
  if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') return `${k.etiket}: "${adres.hostname}" adresi bulunamadı. İnternet ya da kurum ağı bağlantısını denetleyin.`;
  return `${k.etiket} hizmetine ulaşılamıyor: ${adres.host} (${c}).`;
}

function durumIletisi(k: CliKaynagi, model: string | null, status: number, msg: string): string {
  if (status === 401 || status === 403) return `${k.etiket} API anahtarını kabul etmedi (HTTP ${status}): ${msg}. Anahtarı "Bu bilgisayar" sayfasında yenileyin.`;
  if (status === 404) return `${k.etiket}: ${model ? `"${model}" modeli ya da ` : ''}adres bulunamadı (HTTP 404): ${msg}`;
  if (status === 402 || status === 429) return `${k.etiket} kullanım sınırı ya da kota (HTTP ${status}): ${msg}`;
  return `${k.etiket} hata döndürdü (HTTP ${status}): ${msg}`;
}

/** İleti içinde geçebilecek gizli değerler (anahtar, başlık değerleri). */
const gizliler = (k: CliKaynagi) => [hizmetAnahtari(k), ...Object.values(k.basliklar).map((v) => ortamCoz(v))].filter((s) => s.length > 5);

export async function* streamHizmet(o: CliIstegi, signal: AbortSignal): AsyncGenerator<StreamPart> {
  const { kaynak: k, model } = o;
  if (!model) throw new ModelError(`${k.etiket}: model adı gerekli. "Bu bilgisayar" sayfasında modeli ekleyin.`);
  const eksik = eksikAnahtar(k);
  if (eksik) throw new ModelError(eksik);
  const m = k.modelBilgisi[model] ?? {};
  const gizle = (s: string) => gizliler(k).reduce((x, g) => x.replaceAll(g, '•••'), s);
  const ms = k.zamanAsimiSn * 1000;
  const ep: ModelEndpoint = {
    server: k.adres,
    profile: m.kimlik ?? model,
    headers: hizmetBasliklari(k),
    firstByteTimeoutMs: ms,
    idleTimeoutMs: ms,
    dis: {
      yol: '/chat/completions',
      agent: baglantiAjani(k.adres),
      // Kapalı program ya da yanlış adres beklemeyle düzelmez: hemen söylenir. Kopan bağlantı yeniden denenir.
      agHatasi: (err) => new ModelError(gizle(agIletisi(k, err)), !['ECONNREFUSED', 'ENOTFOUND'].includes(kod(err)) && !/CERT|SELF_SIGNED|UNABLE_TO/.test(kod(err))),
      durumHatasi: (status, msg, gecici) => new ModelError(gizle(durumIletisi(k, model, status, msg)), gecici, status),
    },
  };
  const messages = o.messages.map((x) => {
    const { reasoning_content, gorseller: _, ...rest } = x;
    // Standart alan değildir; yalnızca geri bekleyen modellere (OpenCode: interleaved) gönderilir.
    return m.dusunceGeri && reasoning_content ? { ...rest, reasoning_content } : rest;
  });
  const body = {
    ...m.govde,
    messages,
    ...(o.tools?.length ? { tools: o.tools, tool_choice: 'auto' } : {}),
    ...(m.cikti ? { max_tokens: Math.min(m.cikti, EN_COK_CIKTI) } : {}),
  };
  for await (const p of streamChat(ep, body, signal, o.politika ?? { windowMs: 0 }, { retries: 0, retryBodies: [] })) {
    yield p.type === 'backend' ? { type: 'backend', name: `${k.etiket} · ${m.etiket ?? model}` } : p;
  }
}

/** Anahtarı ortam değişkeninden bekleyen ama değişkeni bulamayan kaynağın iletisi; sorun yoksa null. */
export function eksikAnahtar(k: CliKaynagi): string | null {
  if (!k.apiAnahtariDegiskeni || hizmetAnahtari(k)) return null;
  return `${k.etiket}: API anahtarı yok. Ayar dosyası anahtarı ${k.apiAnahtariDegiskeni} ortam değişkeninden bekliyor, bu bilgisayarda tanımlı değil. "Bu bilgisayar" sayfasında hizmetin Ayarlar bölümünden girin.`;
}

export interface UcYaniti {
  /** HTTP durumu; hiç yanıt gelmediyse null. */
  durum: number | null;
  govde: string;
  /** Yanıt gelmediyse nedeni. */
  hata: string | null;
}

/** Hizmete kısa bir GET (durum ve model listesi). Hata fırlatmaz. */
export function hizmetSor(k: CliKaynagi, yol: string, sureMs: number): Promise<UcYaniti> {
  return new Promise((resolve) => {
    let bitti = false;
    const son = (y: UcYaniti) => {
      if (bitti) return;
      bitti = true;
      resolve(y);
    };
    const fn = k.adres.startsWith('https:') ? httpsIstek : httpIstek;
    const req = fn(`${k.adres}${yol}`, { method: 'GET', headers: { accept: 'application/json', ...hizmetBasliklari(k) }, agent: baglantiAjani(k.adres) }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => {
        if (s.length < 4 * 1024 * 1024) s += c;
      });
      const bitir = () => son({ durum: res.statusCode ?? 0, govde: s, hata: null });
      res.on('end', bitir);
      res.on('close', bitir);
      res.on('error', bitir);
    });
    // Toplam süre: bağlantı hiç kurulamasa da (yanıtsız ağ) beklemez.
    const t = setTimeout(() => req.destroy(Object.assign(new Error('zaman aşımı'), { code: 'zaman aşımı' })), sureMs);
    req.on('close', () => clearTimeout(t));
    req.on('error', (err) => son({ durum: null, govde: '', hata: agIletisi(k, err) }));
    req.end();
  });
}

/** Hizmetin bildirdiği model kimlikleri (GET /models). */
export async function hizmetModelleri(k: CliKaynagi): Promise<string[]> {
  const y = await hizmetSor(k, '/models', 10_000);
  if (y.durum === null) throw new Error(y.hata ?? 'yanıt yok');
  if (y.durum >= 300) throw new Error(durumIletisi(k, null, y.durum, 'model listesi alınamadı'));
  try {
    const j = JSON.parse(y.govde) as { data?: { id?: unknown }[] };
    return (j.data ?? []).map((m) => m.id).filter((x): x is string => typeof x === 'string' && x !== '');
  } catch {
    throw new Error(`${k.etiket} model listesi vermiyor; model adlarını elle yazın.`);
  }
}

export type DurumKodu = 'hazir' | 'kapali' | 'yok' | 'anahtar' | 'erisim';

/** Hizmet şu an kullanılabilir mi? İstem göndermez, ücret doğurmaz. */
export async function hizmetDurumu(k: CliKaynagi): Promise<{ durum: DurumKodu; metin: string }> {
  const eksik = eksikAnahtar(k);
  if (eksik) return { durum: 'anahtar', metin: eksik };
  const y = await hizmetSor(k, '/models', 6000);
  if (y.durum === null) return { durum: yerelAdresMi(k.adres) ? 'kapali' : 'erisim', metin: y.hata! };
  if (y.durum === 401 || y.durum === 403) return { durum: 'anahtar', metin: `${k.etiket} API anahtarını kabul etmedi (HTTP ${y.durum}).` };
  // /models her hizmette yoktur; başka bir yanıt da hizmetin ayakta olduğunu gösterir. 5xx ayakta değil demektir.
  if (y.durum >= 500) return { durum: 'erisim', metin: `${k.etiket} şu an hata veriyor (HTTP ${y.durum}).` };
  return { durum: 'hazir', metin: 'Hizmet yanıt veriyor.' };
}
