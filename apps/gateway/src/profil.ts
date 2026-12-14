// Profil ayarları: istek varsayılanları, efor ("x-yonga-efor: yuksek"), düşünme bütçesi ve zaman aşımları.
//
// Sıra: istemci gövdesi  ◄  varsayilan (+ yuksek, efor yüksekse)  ◄  düşünme bütçesinden gelen alanlar
// İstemcinin verdiği alan her zaman kazanır; varsayılanlar yalnızca eksik alanları doldurur (iç içe nesnelerde de).
import type { Efor, ProfileId, ProfilAyarlari } from '@yonga/protocol';

export const BOS_AYARLAR: ProfilAyarlari = {
  varsayilan: {},
  yuksek: {},
  dusunmeButcesi: null,
  yuksekDusunmeButcesi: null,
  baslikZamanAsimiSn: null,
  durmaZamanAsimiSn: null,
};

/** Profil → efor (GET /v1/models). */
export const PROFIL_EFORU: Partial<Record<ProfileId, Efor>> = { hizli: 'hizli', sohbet: 'normal', ajan: 'normal', yuksek: 'yuksek', derin: 'derin' };

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** DB'deki JSON'u okur; bozuk ya da eksik alanlar boş sayılır. */
export function parseAyarlar(text: string | null | undefined): ProfilAyarlari {
  let j: unknown = {};
  try {
    j = JSON.parse(text || '{}');
  } catch {
    /* bozuk: boş */
  }
  const o = isPlainObject(j) ? j : {};
  return {
    varsayilan: isPlainObject(o.varsayilan) ? o.varsayilan : {},
    yuksek: isPlainObject(o.yuksek) ? o.yuksek : {},
    dusunmeButcesi: numOrNull(o.dusunmeButcesi),
    yuksekDusunmeButcesi: numOrNull(o.yuksekDusunmeButcesi),
    baslikZamanAsimiSn: numOrNull(o.baslikZamanAsimiSn),
    durmaZamanAsimiSn: numOrNull(o.durmaZamanAsimiSn),
  };
}

/** Gateway'in kendisinin yazdığı alanlar: varsayılanlarda anlamsız. */
const YASAK = ['model', 'messages', 'input', 'stream'];

/**
 * PUT gövdesini doğrular ve mevcut ayarların üstüne uygular. Gövdede olmayan alan değişmez; null = temizle.
 * Hata varsa açıklama metni döner.
 */
export function applyAyarlar(current: ProfilAyarlari, input: unknown): ProfilAyarlari | string {
  if (!isPlainObject(input)) return 'Gövde bir JSON nesnesi olmalı.';
  const next: ProfilAyarlari = { ...current };
  for (const key of ['varsayilan', 'yuksek'] as const) {
    if (!(key in input)) continue;
    const v = input[key];
    if (v === null) {
      next[key] = {};
      continue;
    }
    if (!isPlainObject(v)) return `${key} bir JSON nesnesi olmalı (ör. {"temperature": 0.6}).`;
    const bad = YASAK.find((k) => k in v);
    if (bad) return `${key} içinde "${bad}" alanı olamaz; bu alanı Gateway ya da istemci belirler.`;
    if (JSON.stringify(v).length > 16_384) return `${key} çok büyük (en fazla 16 KB).`;
    next[key] = v;
  }
  for (const key of ['dusunmeButcesi', 'yuksekDusunmeButcesi'] as const) {
    if (!(key in input)) continue;
    const v = input[key];
    if (v === null) {
      next[key] = null;
      continue;
    }
    if (typeof v !== 'number' || !Number.isInteger(v) || v < -1 || v > 10_000_000) {
      return `${key} tam sayı olmalı: 0 = düşünme kapalı, -1 = sınırsız, >0 = token sınırı.`;
    }
    next[key] = v;
  }
  for (const key of ['baslikZamanAsimiSn', 'durmaZamanAsimiSn'] as const) {
    if (!(key in input)) continue;
    const v = input[key];
    if (v === null) {
      next[key] = null;
      continue;
    }
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 7 * 86_400) return `${key} 0 ile 604800 arasında tam sayı (saniye) olmalı.`;
    next[key] = v;
  }
  return next;
}

/** Eksik alanları varsayılanlardan doldurur; istemcinin değeri kazanır. İç içe nesneler alan alan birleşir. */
export function mergeDefaults(body: Record<string, unknown>, defaults: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...body };
  for (const [k, dv] of Object.entries(defaults)) {
    if (!(k in out) || out[k] === undefined) out[k] = structuredClone(dv);
    else if (isPlainObject(out[k]) && isPlainObject(dv)) out[k] = mergeDefaults(out[k] as Record<string, unknown>, dv);
  }
  return out;
}

/** `extra` alanları `base`'in üstüne yazılır (yüksek efor varsayılanın üstüne eklenir). */
export function overlay(base: Record<string, unknown>, extra: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    out[k] = isPlainObject(out[k]) && isPlainObject(v) ? overlay(out[k] as Record<string, unknown>, v) : v;
  }
  return out;
}

export interface Hazirlik {
  body: Record<string, unknown>;
  /** >0 ise Gateway akıştaki düşünmeyi bu kadar token'da keser; aksi hâlde null. */
  butce: number | null;
  /** İlk yanıta kadar en uzun bekleme (ms). */
  baslikMs: number;
  /** Akışta iki parça arası en uzun sessizlik (ms); 0 = sınırsız. */
  durmaMs: number;
}

/**
 * Model sunucusuna gidecek gövdeyi hazırlar.
 *   dusunmeButcesi 0  → chat_template_kwargs.enable_thinking = false (istemci açıkça vermediyse)
 *   dusunmeButcesi -1 → dokunulmaz (sınırsız)
 *   dusunmeButcesi >0 → akışlı isteklerde reasoning_control: true; sınırı Gateway uygular (akış.ts).
 *                       Akışsız istekte uygulanamaz (yalnızca 0 / -1 anlamlıdır).
 */
export function prepareRequest(
  ayar: ProfilAyarlari,
  body: Record<string, unknown>,
  o: { yuksek: boolean; chat: boolean; varsayilanBaslikSn: number; varsayilanDurmaSn: number },
): Hazirlik {
  const defaults = o.yuksek ? overlay(ayar.varsayilan, ayar.yuksek) : ayar.varsayilan;
  let out = mergeDefaults(body, defaults);
  let butce: number | null = null;
  if (o.chat) {
    const b = o.yuksek ? (ayar.yuksekDusunmeButcesi ?? ayar.dusunmeButcesi) : ayar.dusunmeButcesi;
    if (b === 0) {
      out = mergeDefaults(out, { chat_template_kwargs: { enable_thinking: false } });
    } else if (b !== null && b > 0 && out.stream === true) {
      const istemciKapatti = isPlainObject(out.chat_template_kwargs) && out.chat_template_kwargs.enable_thinking === false;
      if (!istemciKapatti) {
        out = mergeDefaults(out, { reasoning_control: true });
        if (out.reasoning_control === true) butce = b;
      }
    }
  }
  const baslikSn = ayar.baslikZamanAsimiSn && ayar.baslikZamanAsimiSn > 0 ? ayar.baslikZamanAsimiSn : o.varsayilanBaslikSn;
  const durmaSn = ayar.durmaZamanAsimiSn ?? o.varsayilanDurmaSn;
  return { body: out, butce, baslikMs: baslikSn * 1000, durmaMs: Math.max(0, durmaSn) * 1000 };
}

/** İstek başlıklarından efor ve öncelik. */
export function eforBasligi(v: unknown): 'yuksek' | null {
  const s = (Array.isArray(v) ? v[0] : v) as string | undefined;
  return typeof s === 'string' && s.trim().toLowerCase() === 'yuksek' ? 'yuksek' : null;
}

export function oncelikBasligi(v: unknown): 'arka-plan' | 'etkilesimli' {
  const s = (Array.isArray(v) ? v[0] : v) as string | undefined;
  return typeof s === 'string' && s.trim().toLowerCase() === 'arka-plan' ? 'arka-plan' : 'etkilesimli';
}

/** `x-yonga-model`: elle seçilen model sunucusunun adı; boş ya da "otomatik" ise null (efora göre). */
export function modelBasligi(v: unknown): string | null {
  const s = ((Array.isArray(v) ? v[0] : v) as string | undefined)?.trim();
  return s && s.toLowerCase() !== 'otomatik' ? s.slice(0, 120) : null;
}
