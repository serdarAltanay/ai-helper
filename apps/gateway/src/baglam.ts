// Model sunucusunun bağlam uzunluğu (token). Elle girilmemişse llama-server'dan okunur:
//   tek model:  GET {kök}/props                → default_generation_settings.n_ctx
//   router:     GET {kök}/models               → data[id = model].memory.effective.n_ctx
//               yoksa GET {kök}/props?model=…  → default_generation_settings.n_ctx
// {kök} = adresin sonundaki /v1 atılmış hâli. Sonuç birkaç dakika önbelleklenir (alınamayan da kısa süre).

const TTL_MS = 5 * 60_000;
const BOS_TTL_MS = 60_000;

export interface BaglamHedefi {
  id: number;
  base_url: string;
  model: string;
  api_key: string;
}

/** OpenAI taban adresinden llama-server kökü: http://h:8080/v1 → http://h:8080 */
export function rootOf(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v1$/i, '');
}

function authHeaders(apiKey: string): Record<string, string> {
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

async function getJson(url: string, apiKey: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, { headers: authHeaders(apiKey), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

const posInt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);

function nCtxFromProps(j: unknown): number | null {
  return posInt((j as { default_generation_settings?: { n_ctx?: unknown } } | null)?.default_generation_settings?.n_ctx);
}

/** Router /models yanıtındaki bir modelin etkin bağlamı. */
export function nCtxFromRouterModel(m: unknown): number | null {
  const o = m as { memory?: { effective?: { n_ctx?: unknown } } } | null;
  return posInt(o?.memory?.effective?.n_ctx);
}

export interface RouterModelDurumu {
  id: string;
  durum: string;
  nCtx: number | null;
}

/** Router /models yanıtındaki modeller ve durumları; router biçiminde değilse (durum alanı yok) null. */
export function parseRouterModels(j: unknown): RouterModelDurumu[] | null {
  const data = (j as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(data)) return null;
  const out: RouterModelDurumu[] = [];
  let routerBicimi = false;
  for (const m of data) {
    const o = m as { id?: unknown; status?: unknown } | null;
    if (!o || typeof o.id !== 'string') continue;
    const st = o.status as { value?: unknown } | string | undefined;
    const durum = typeof st === 'string' ? st : typeof st?.value === 'string' ? st.value : null;
    if (durum !== null) routerBicimi = true;
    out.push({ id: o.id, durum: durum ?? 'bilinmiyor', nCtx: nCtxFromRouterModel(o) });
  }
  return routerBicimi ? out : null;
}

/**
 * Kökteki router'ın bellekte tuttuğu (yüklü ya da yüklenmekte olan) modeller. Router değilse ya da
 * ulaşılamazsa null (kuyrukta model değişimi kısıtı uygulanmaz).
 */
export async function loadedModels(root: string, apiKey: string, timeoutMs = 2000): Promise<Set<string> | null> {
  try {
    const list = parseRouterModels(await getJson(`${root}/models`, apiKey, timeoutMs));
    if (!list) return null;
    return new Set(list.filter((m) => m.durum === 'loaded' || m.durum === 'loading').map((m) => m.id));
  } catch {
    return null;
  }
}

export async function detectContextLength(t: BaglamHedefi, timeoutMs = 3000): Promise<number | null> {
  const root = rootOf(t.base_url);
  try {
    const n = nCtxFromProps(await getJson(`${root}/props`, t.api_key, timeoutMs));
    if (n) return n;
  } catch {
    /* router modunda model adı ister ya da llama-server değil */
  }
  try {
    const j = (await getJson(`${root}/models`, t.api_key, timeoutMs)) as { data?: unknown[] } | null;
    const m = (Array.isArray(j?.data) ? j.data : []).find((x) => (x as { id?: unknown })?.id === t.model);
    const n = nCtxFromRouterModel(m);
    if (n) return n;
  } catch {
    /* yok */
  }
  try {
    const n = nCtxFromProps(await getJson(`${root}/props?model=${encodeURIComponent(t.model)}`, t.api_key, timeoutMs));
    if (n) return n;
  } catch {
    /* yok */
  }
  return null;
}

// ------------------------------------------------------------------ görsel girdi (mmproj)
//   router:     GET {kök}/models  → data[id = model].architecture.input_modalities ("image") ya da --mmproj argümanı
//   tek model:  GET {kök}/props   → modalities.vision
// Bilinmiyorsa null (llama-server değil, ulaşılamadı): görsel yine gönderilebilir, sunucu reddederse hata gösterilir.

/** Router /models yanıtındaki bir modelin görsel girdisi; bilgi yoksa null. */
export function gorselModelden(m: unknown): boolean | null {
  const o = m as { architecture?: { input_modalities?: unknown }; status?: { args?: unknown; preset?: unknown } } | null;
  const mod = o?.architecture?.input_modalities;
  if (Array.isArray(mod)) return mod.includes('image');
  const args = o?.status?.args;
  if (Array.isArray(args) && args.some((a) => typeof a === 'string')) return args.includes('--mmproj') || args.includes('-mm');
  const preset = o?.status?.preset;
  if (typeof preset === 'string') return /^\s*mmproj\s*=/m.test(preset);
  return null;
}

function gorselPropsdan(j: unknown): boolean | null {
  const v = (j as { modalities?: { vision?: unknown } } | null)?.modalities?.vision;
  return typeof v === 'boolean' ? v : null;
}

export async function detectVision(t: BaglamHedefi, timeoutMs = 3000): Promise<boolean | null> {
  const root = rootOf(t.base_url);
  try {
    const j = (await getJson(`${root}/models`, t.api_key, timeoutMs)) as { data?: unknown[] } | null;
    const m = (Array.isArray(j?.data) ? j.data : []).find((x) => (x as { id?: unknown })?.id === t.model);
    const v = gorselModelden(m);
    if (v !== null) return v;
  } catch {
    /* llama-server değil ya da ulaşılamadı */
  }
  try {
    const v = gorselPropsdan(await getJson(`${root}/props`, t.api_key, timeoutMs));
    if (v !== null) return v;
  } catch {
    /* router modunda model adı ister */
  }
  return null;
}

/** Sunucu başına birkaç dakika önbelleklenen değer (bağlam uzunluğu, görsel girdi). */
export class Onbellek<T> {
  private readonly cache = new Map<number, { key: string; deger: T | null; zaman: number }>();
  private readonly suren = new Map<number, Promise<T | null>>();
  private readonly detect: (t: BaglamHedefi) => Promise<T | null>;

  constructor(detect: (t: BaglamHedefi) => Promise<T | null>) {
    this.detect = detect;
  }

  private key(t: BaglamHedefi): string {
    return `${t.base_url}\n${t.model}`;
  }

  cached(t: BaglamHedefi): T | null {
    const c = this.cache.get(t.id);
    return c && c.key === this.key(t) ? c.deger : null;
  }

  async get(t: BaglamHedefi): Promise<T | null> {
    const c = this.cache.get(t.id);
    const now = Date.now();
    if (c && c.key === this.key(t) && now - c.zaman < (c.deger === null ? BOS_TTL_MS : TTL_MS)) return c.deger;
    const running = this.suren.get(t.id);
    if (running) return running;
    const p = this.detect(t)
      .catch(() => null)
      .then((deger) => {
        this.cache.set(t.id, { key: this.key(t), deger, zaman: Date.now() });
        this.suren.delete(t.id);
        return deger;
      });
    this.suren.set(t.id, p);
    return p;
  }

  /** Sunucudan öğrenilen kesin değer (ör. görsel reddedildi). */
  set(t: BaglamHedefi, deger: T): void {
    this.cache.set(t.id, { key: this.key(t), deger, zaman: Date.now() });
  }

  forget(id: number): void {
    this.cache.delete(id);
  }
}

export class BaglamOnbellegi {
  private readonly cache = new Map<number, { key: string; deger: number | null; zaman: number }>();
  private readonly suren = new Map<number, Promise<number | null>>();
  private readonly detect: (t: BaglamHedefi) => Promise<number | null>;

  constructor(detect: (t: BaglamHedefi) => Promise<number | null> = (t) => detectContextLength(t)) {
    this.detect = detect;
  }

  private key(t: BaglamHedefi): string {
    return `${t.base_url}\n${t.model}`;
  }

  /** Önbellekteki değer (istek atmaz). */
  cached(t: BaglamHedefi): number | null {
    const c = this.cache.get(t.id);
    return c && c.key === this.key(t) ? c.deger : null;
  }

  async get(t: BaglamHedefi): Promise<number | null> {
    const c = this.cache.get(t.id);
    const now = Date.now();
    if (c && c.key === this.key(t) && now - c.zaman < (c.deger === null ? BOS_TTL_MS : TTL_MS)) return c.deger;
    const running = this.suren.get(t.id);
    if (running) return running;
    const p = this.detect(t)
      .catch(() => null)
      .then((deger) => {
        this.cache.set(t.id, { key: this.key(t), deger, zaman: Date.now() });
        this.suren.delete(t.id);
        return deger;
      });
    this.suren.set(t.id, p);
    return p;
  }

  forget(id: number): void {
    this.cache.delete(id);
  }
}
