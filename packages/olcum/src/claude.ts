// Claude hedefi: OpenAI uyumlu sohbet isteğini Anthropic Messages API'ye çevirir ve akışı geri çevirir.
// Yalnızca ölçüm bilgisayarında, kullanıcının ANTHROPIC_API_KEY ortam değişkeniyle ve --onay verildiğinde kullanılır.
// Yeni dış bağımlılık yasağı nedeniyle SDK yerine ham HTTP (POST /v1/messages) kullanılır.
//
// Önemli API kuralları (claude-api rehberi, 2026-11):
//  - anthropic-version: 2026-10-21 → temperature/top_p/top_k gönderilirse 400; gönderilmez.
//  - Güncel modellerde düşünme "adaptive"; derinlik output_config.effort ile (low|medium|high|xhigh|max).
//  - Düşünme blokları (imzalı) sonraki isteklerde DEĞİŞMEDEN geri gönderilmeli. Ajan OpenAI biçiminde tuttuğu için
//    imzaları bilmez: vekil her yanıtın özgün bloklarını saklar ve ajan aynı asistan mesajını geri yollayınca yerine koyar.
//  - Ajan bağlamı budayıp özetleyebilir (geçmiş düzenleme) → thinking.block_binding.prefix_mismatch_behavior: "drop_block"
//    (beta thinking-binding-controls-2026-08-01): uyuşmayan düşünme blokları 400 yerine düşürülür.
import { createHash } from 'node:crypto';

export const ANTHROPIC_URL = 'https://api.anthropic.com';
export const ANTHROPIC_SURUM = '2026-10-21';
export const BETA_BAGLAMA = 'thinking-binding-controls-2026-08-01';
export const BETA_YEDEK = 'server-side-fallback-2026-07-01';
export const VARSAYILAN_CLAUDE = 'claude-opus-5-5';

/** $ / milyon token (Anthropic birinci taraf fiyatları; claude-api rehberi önbelleği 2026-11-03). */
export const FIYATLAR: Record<string, { girdi: number; cikti: number; onbellekOkuma: number }> = {
  'claude-fable-5-2': { girdi: 8, cikti: 40, onbellekOkuma: 0.2 },
  'claude-fable-5-1': { girdi: 10, cikti: 50, onbellekOkuma: 0.25 },
  'claude-fable-5': { girdi: 10, cikti: 50, onbellekOkuma: 1 },
  'claude-opus-5-5': { girdi: 4, cikti: 20, onbellekOkuma: 0.2 },
  'claude-opus-5': { girdi: 5, cikti: 25, onbellekOkuma: 0.5 },
  'claude-opus-4-8': { girdi: 5, cikti: 25, onbellekOkuma: 0.5 },
  'claude-opus-4-7': { girdi: 5, cikti: 25, onbellekOkuma: 0.5 },
  'claude-opus-4-6': { girdi: 5, cikti: 25, onbellekOkuma: 0.5 },
  'claude-sonnet-5-5': { girdi: 2, cikti: 10, onbellekOkuma: 0.1 },
  'claude-sonnet-5': { girdi: 2, cikti: 10, onbellekOkuma: 0.2 },
  'claude-sonnet-4-6': { girdi: 3, cikti: 15, onbellekOkuma: 0.3 },
  'claude-haiku-5-5': { girdi: 0.1, cikti: 0.5, onbellekOkuma: 0.01 },
  'claude-haiku-4-5': { girdi: 1, cikti: 5, onbellekOkuma: 0.1 },
};
/** Önbelleğe yazma (5 dk) çarpanı. */
export const ONBELLEK_YAZMA_CARPANI = 1.25;

export interface TokenKullanimi {
  /** Önbelleksiz girdi. */
  girdi: number;
  onbellekYazma: number;
  onbellekOkuma: number;
  cikti: number;
}

export function fiyatBul(model: string): { girdi: number; cikti: number; onbellekOkuma: number } | null {
  return FIYATLAR[model] ?? null;
}

/** USD; model fiyatı bilinmiyorsa null. */
export function maliyet(model: string, k: TokenKullanimi): number | null {
  const f = fiyatBul(model);
  if (!f) return null;
  return (k.girdi * f.girdi + k.onbellekYazma * f.girdi * ONBELLEK_YAZMA_CARPANI + k.onbellekOkuma * f.onbellekOkuma + k.cikti * f.cikti) / 1e6;
}

/** Görev başına varsayılan token tahmini (zorluğa göre; ajan döngüsünde tüm çağrıların toplamı). */
export const TAHMINI_TOKEN: Record<1 | 2 | 3, { istem: number; uretim: number }> = {
  1: { istem: 300_000, uretim: 15_000 },
  2: { istem: 900_000, uretim: 40_000 },
  3: { istem: 2_500_000, uretim: 100_000 },
};

export interface MaliyetTahmini {
  gorevSayisi: number;
  kosuSayisi: number;
  istem: number;
  uretim: number;
  /** Önbellek hiç tutmazsa (üst sınır). */
  onbelleksizUsd: number | null;
  /** İstem token'larının ~%85'i önbellekten okunursa (ajan döngüsünde olağan). */
  onbellekliUsd: number | null;
}

export function maliyetTahmini(model: string, zorluklar: (1 | 2 | 3)[], tekrar: number): MaliyetTahmini {
  let istem = 0;
  let uretim = 0;
  for (const z of zorluklar) {
    istem += TAHMINI_TOKEN[z].istem * tekrar;
    uretim += TAHMINI_TOKEN[z].uretim * tekrar;
  }
  const onbelleksiz = maliyet(model, { girdi: istem, onbellekYazma: 0, onbellekOkuma: 0, cikti: uretim });
  const onbellekli = maliyet(model, { girdi: istem * 0.05, onbellekYazma: istem * 0.1, onbellekOkuma: istem * 0.85, cikti: uretim });
  return { gorevSayisi: zorluklar.length, kosuSayisi: zorluklar.length * tekrar, istem, uretim, onbelleksizUsd: onbelleksiz, onbellekliUsd: onbellekli };
}

/** Ajan eforu → Claude effort. 4.6 modelleri xhigh bilmez. */
export function claudeEforu(efor: string | undefined, model: string): string | null {
  if (!adaptifDestekli(model)) return null;
  switch (efor) {
    case 'hizli':
      return 'low';
    case 'yuksek':
      return 'high';
    case 'derin':
      return /-4-6$/.test(model) ? 'max' : 'xhigh';
    case 'normal':
    default:
      return 'medium';
  }
}

/** Uyarlanır düşünme + effort destekleyen modeller (4.6 ve sonrası; Haiku 4.5 ve daha eskiler değil). */
export function adaptifDestekli(model: string): boolean {
  return !/claude-(haiku-4-5|sonnet-4-5|opus-4-5|opus-4-1|opus-4-0|sonnet-4-0|3)/.test(model);
}

// ---------------------------------------------------------------- tipler (yalnızca kullandığımız alanlar)

type AnthropicBlok = Record<string, unknown> & { type: string };
interface AnthropicMesaj {
  role: 'user' | 'assistant';
  content: AnthropicBlok[];
}

interface OpenAiMesaj {
  role: string;
  content?: unknown;
  tool_calls?: { id: string; type?: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  reasoning_content?: string;
}

/** Vekilin oturum boyunca tuttuğu özgün asistan blokları. */
export class BlokOnbellegi {
  private araca = new Map<string, AnthropicBlok[]>();
  private metne = new Map<string, AnthropicBlok[]>();
  kaydet(bloklar: AnthropicBlok[]): void {
    const tu = bloklar.filter((b) => b.type === 'tool_use');
    if (tu.length) for (const b of tu) this.araca.set(String(b.id), bloklar);
    else this.metne.set(ozet(metinBirlestir(bloklar)), bloklar);
  }
  bul(m: OpenAiMesaj): AnthropicBlok[] | null {
    const ids = (m.tool_calls ?? []).map((t) => t.id);
    if (ids.length) {
      const b = this.araca.get(ids[0]!);
      if (!b) return null;
      const bIds = b.filter((x) => x.type === 'tool_use').map((x) => String(x.id));
      return bIds.length === ids.length && bIds.every((id, i) => id === ids[i]) ? b : null;
    }
    return this.metne.get(ozet(metinIcerik(m.content))) ?? null;
  }
}

function ozet(s: string): string {
  return createHash('sha1').update(s.trim()).digest('hex');
}

function metinBirlestir(bloklar: AnthropicBlok[]): string {
  return bloklar
    .filter((b) => b.type === 'text')
    .map((b) => String(b.text ?? ''))
    .join('');
}

function metinIcerik(c: unknown): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c))
    return c
      .map((p) => (p && typeof p === 'object' && (p as { type?: string }).type === 'text' ? String((p as { text?: unknown }).text ?? '') : ''))
      .join('');
  return '';
}

function kullaniciBloklari(c: unknown): AnthropicBlok[] {
  if (typeof c === 'string') return c ? [{ type: 'text', text: c }] : [];
  if (!Array.isArray(c)) return [];
  const out: AnthropicBlok[] = [];
  for (const p of c as Record<string, unknown>[]) {
    if (p?.type === 'text' && typeof p.text === 'string' && p.text) out.push({ type: 'text', text: p.text });
    else if (p?.type === 'image_url') {
      const url = String((p.image_url as { url?: string } | undefined)?.url ?? '');
      const m = /^data:([^;]+);base64,(.*)$/s.exec(url);
      if (m) out.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
    }
  }
  return out;
}

export interface CeviriSecenekleri {
  model: string;
  efor?: string;
  /** Sunucu tarafı yedek model (varsayılan kapalı: ölçümde başka model yanıt vermesin). */
  yedek?: boolean;
  onbellek: BlokOnbellegi;
}

export interface AnthropicIstegi {
  govde: Record<string, unknown>;
  betalar: string[];
}

/** OpenAI /v1/chat/completions gövdesi → Anthropic /v1/messages gövdesi (her zaman akışlı). */
export function anthropicIstegi(body: Record<string, unknown>, o: CeviriSecenekleri): AnthropicIstegi {
  const mesajlar = (Array.isArray(body.messages) ? body.messages : []) as OpenAiMesaj[];
  const sistem: string[] = [];
  const out: AnthropicMesaj[] = [];
  let basladi = false;
  const ekle = (role: 'user' | 'assistant', bloklar: AnthropicBlok[]) => {
    if (!bloklar.length) return;
    const son = out[out.length - 1];
    if (son && son.role === role) son.content.push(...bloklar);
    else out.push({ role, content: [...bloklar] });
  };
  for (const m of mesajlar) {
    if (m.role === 'system' || m.role === 'developer') {
      const t = metinIcerik(m.content);
      if (!basladi) sistem.push(t);
      else if (t) ekle('user', [{ type: 'text', text: `<sistem>\n${t}\n</sistem>` }]);
      continue;
    }
    basladi = true;
    if (m.role === 'user') ekle('user', kullaniciBloklari(m.content));
    else if (m.role === 'tool') {
      ekle('user', [{ type: 'tool_result', tool_use_id: String(m.tool_call_id ?? ''), content: metinIcerik(m.content) || '(boş çıktı)' }]);
    } else if (m.role === 'assistant') {
      const ozgun = o.onbellek.bul(m);
      if (ozgun) {
        ekle('assistant', ozgun);
        continue;
      }
      const bloklar: AnthropicBlok[] = [];
      const t = metinIcerik(m.content);
      if (t.trim()) bloklar.push({ type: 'text', text: t });
      for (const tc of m.tool_calls ?? []) {
        let input: unknown = {};
        try {
          input = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          input = {};
        }
        bloklar.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input: input && typeof input === 'object' ? input : {} });
      }
      if (!bloklar.length) bloklar.push({ type: 'text', text: '(boş yanıt)' });
      ekle('assistant', bloklar);
    }
  }
  // İlk mesaj kullanıcıdan olmalı.
  if (!out.length || out[0]!.role !== 'user') out.unshift({ role: 'user', content: [{ type: 'text', text: '(devam)' }] });
  // Her tool_use için sonraki kullanıcı mesajında tool_result olmalı; eksikse hata sonucu eklenir. tool_result'lar başa alınır.
  for (let i = 0; i < out.length; i++) {
    const m = out[i]!;
    if (m.role !== 'assistant') continue;
    const ids = m.content.filter((b) => b.type === 'tool_use').map((b) => String(b.id));
    if (!ids.length) continue;
    let sonraki = out[i + 1];
    if (!sonraki || sonraki.role !== 'user') {
      sonraki = { role: 'user', content: [] };
      out.splice(i + 1, 0, sonraki);
    }
    const sonuclar = sonraki.content.filter((b) => b.type === 'tool_result');
    const diger = sonraki.content.filter((b) => b.type !== 'tool_result');
    for (const id of ids) if (!sonuclar.some((b) => b.tool_use_id === id)) sonuclar.push({ type: 'tool_result', tool_use_id: id, content: '(araç sonucu yok)', is_error: true });
    sonraki.content = [...sonuclar.filter((b) => ids.includes(String(b.tool_use_id))), ...diger];
  }
  // Önceki asistan mesajına ait olmayan tool_result'lar (ajan budamış olabilir) metne çevrilir.
  for (let i = 0; i < out.length; i++) {
    const m = out[i]!;
    if (m.role !== 'user') continue;
    const onceki = out[i - 1];
    const ids = onceki?.role === 'assistant' ? onceki.content.filter((b) => b.type === 'tool_use').map((b) => String(b.id)) : [];
    m.content = m.content.map((b) =>
      b.type === 'tool_result' && !ids.includes(String(b.tool_use_id)) ? { type: 'text', text: `[araç sonucu] ${String(b.content ?? '')}` } : b,
    );
    if (!m.content.length) m.content.push({ type: 'text', text: '(devam)' });
  }

  const istenen = Number(body.max_tokens ?? body.max_completion_tokens ?? 0);
  const maxTokens = istenen >= 16000 ? Math.min(istenen, 128000) : 32000;
  const govde: Record<string, unknown> = {
    model: o.model,
    max_tokens: maxTokens,
    stream: true,
    messages: out,
    cache_control: { type: 'ephemeral' },
  };
  const s = sistem.filter(Boolean).join('\n\n');
  if (s) govde.system = s;
  const betalar: string[] = [];
  if (adaptifDestekli(o.model)) {
    govde.thinking = { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } };
    betalar.push(BETA_BAGLAMA);
    const e = claudeEforu(o.efor, o.model);
    if (e) govde.output_config = { effort: e };
  }
  const araclar = Array.isArray(body.tools) ? (body.tools as { type?: string; function?: { name: string; description?: string; parameters?: unknown } }[]) : [];
  if (araclar.length) {
    govde.tools = araclar
      .filter((t) => t.function?.name)
      .map((t) => ({ name: t.function!.name, description: t.function!.description ?? '', input_schema: t.function!.parameters ?? { type: 'object', properties: {} } }));
    const tc = body.tool_choice;
    if (tc === 'none') govde.tool_choice = { type: 'none' };
  }
  if (o.yedek) {
    govde.fallbacks = 'default';
    betalar.push(BETA_YEDEK);
  }
  return { govde, betalar };
}

// ---------------------------------------------------------------- akış çevirisi

export interface CeviriSonucu {
  kullanim: TokenKullanimi;
  bitis: string | null;
  durmaNedeni: string | null;
  ret: boolean;
  dusenDusunme: number;
  hata?: string;
  ilkTokenMs: number | null;
}

const BITIS: Record<string, string> = { end_turn: 'stop', stop_sequence: 'stop', tool_use: 'tool_calls', max_tokens: 'length', pause_turn: 'stop', refusal: 'content_filter' };

/**
 * Anthropic SSE olaylarını OpenAI "chat.completion.chunk" satırlarına çevirir. yaz() her OpenAI SSE metnini alır.
 * Bittiğinde özgün bloklar önbelleğe yazılır.
 */
export class AnthropicAkisCevirici {
  private readonly yaz: (s: string) => void;
  private readonly onbellek: BlokOnbellegi;
  private readonly model: string;
  private readonly t0: number;
  private id = `chatcmpl-${Date.now().toString(36)}`;
  private bloklar: AnthropicBlok[] = [];
  private jsonParca = new Map<number, string>();
  private aracIndeksi = new Map<number, number>();
  private aracSayisi = 0;
  private basladi = false;
  bitti = false;
  readonly sonuc: CeviriSonucu = {
    kullanim: { girdi: 0, onbellekYazma: 0, onbellekOkuma: 0, cikti: 0 },
    bitis: null,
    durmaNedeni: null,
    ret: false,
    dusenDusunme: 0,
    ilkTokenMs: null,
  };

  constructor(yaz: (s: string) => void, onbellek: BlokOnbellegi, model: string, t0 = performance.now()) {
    this.yaz = yaz;
    this.onbellek = onbellek;
    this.model = model;
    this.t0 = t0;
  }

  private parca(delta: Record<string, unknown>, finish: string | null = null): void {
    const c = { id: this.id, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: this.model, choices: [{ index: 0, delta, finish_reason: finish }] };
    this.yaz(`data: ${JSON.stringify(c)}\n\n`);
  }

  private ilkToken(): void {
    if (this.sonuc.ilkTokenMs === null) this.sonuc.ilkTokenMs = Math.round(performance.now() - this.t0);
  }

  olay(veri: string): void {
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(veri) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (e.type) {
      case 'message_start': {
        const m = (e.message ?? {}) as { id?: string; usage?: Record<string, number>; input_transformations?: { type?: string }[] };
        if (m.id) this.id = m.id;
        this.kullanimEkle(m.usage);
        this.sonuc.dusenDusunme += (m.input_transformations ?? []).filter((x) => x.type === 'thinking_dropped').length;
        if (!this.basladi) {
          this.basladi = true;
          this.parca({ role: 'assistant', content: '' });
        }
        break;
      }
      case 'content_block_start': {
        const i = Number(e.index);
        const b = { ...((e.content_block ?? {}) as AnthropicBlok) };
        this.bloklar[i] = b;
        if (b.type === 'tool_use') {
          const ti = this.aracSayisi++;
          this.aracIndeksi.set(i, ti);
          this.jsonParca.set(i, '');
          this.ilkToken();
          this.parca({ tool_calls: [{ index: ti, id: b.id, type: 'function', function: { name: b.name, arguments: '' } }] });
        } else if (b.type === 'text' && typeof b.text === 'string' && b.text) {
          this.ilkToken();
          this.parca({ content: b.text });
        }
        break;
      }
      case 'content_block_delta': {
        const i = Number(e.index);
        const d = (e.delta ?? {}) as Record<string, unknown>;
        const b = this.bloklar[i];
        if (!b) break;
        if (d.type === 'text_delta') {
          b.text = String(b.text ?? '') + String(d.text ?? '');
          if (d.text) {
            this.ilkToken();
            this.parca({ content: d.text });
          }
        } else if (d.type === 'thinking_delta') {
          b.thinking = String(b.thinking ?? '') + String(d.thinking ?? '');
          this.ilkToken();
          if (d.thinking) this.parca({ reasoning_content: d.thinking });
        } else if (d.type === 'signature_delta') {
          b.signature = String(b.signature ?? '') + String(d.signature ?? '');
        } else if (d.type === 'input_json_delta') {
          const p = String(d.partial_json ?? '');
          this.jsonParca.set(i, (this.jsonParca.get(i) ?? '') + p);
          if (p) this.parca({ tool_calls: [{ index: this.aracIndeksi.get(i) ?? 0, function: { arguments: p } }] });
        } else if (d.type === 'citations_delta') {
          /* yok sayılır */
        }
        break;
      }
      case 'content_block_stop': {
        const i = Number(e.index);
        const b = this.bloklar[i];
        if (b?.type === 'tool_use') {
          const j = this.jsonParca.get(i) ?? '';
          try {
            b.input = j ? JSON.parse(j) : (b.input ?? {});
          } catch {
            b.input = {};
          }
        }
        break;
      }
      case 'message_delta': {
        const d = (e.delta ?? {}) as { stop_reason?: string };
        if (d.stop_reason) this.sonuc.durmaNedeni = d.stop_reason;
        const u = e.usage as Record<string, number> | undefined;
        if (u?.output_tokens !== undefined) this.sonuc.kullanim.cikti = u.output_tokens;
        if (u && (u.input_tokens || u.cache_read_input_tokens || u.cache_creation_input_tokens)) this.kullanimEkle(u, true);
        break;
      }
      case 'message_stop':
        this.kapat();
        break;
      case 'error': {
        const er = (e.error ?? {}) as { message?: string; type?: string };
        this.sonuc.hata = `${er.type ?? 'hata'}: ${er.message ?? ''}`;
        this.yaz(`data: ${JSON.stringify({ error: { message: `Claude akış hatası: ${this.sonuc.hata}` } })}\n\n`);
        break;
      }
      default:
        break;
    }
  }

  private kullanimEkle(u: Record<string, number> | undefined, degistir = false): void {
    if (!u) return;
    const k = this.sonuc.kullanim;
    if (degistir) {
      if (u.input_tokens !== undefined) k.girdi = u.input_tokens;
      if (u.cache_read_input_tokens !== undefined) k.onbellekOkuma = u.cache_read_input_tokens;
      if (u.cache_creation_input_tokens !== undefined) k.onbellekYazma = u.cache_creation_input_tokens;
      return;
    }
    k.girdi = u.input_tokens ?? 0;
    k.onbellekOkuma = u.cache_read_input_tokens ?? 0;
    k.onbellekYazma = u.cache_creation_input_tokens ?? 0;
    if (u.output_tokens) k.cikti = u.output_tokens;
  }

  /** Akışı bitirir: finish_reason, usage ve [DONE]. */
  kapat(): void {
    if (this.bitti) return;
    this.bitti = true;
    const dn = this.sonuc.durmaNedeni;
    this.sonuc.ret = dn === 'refusal';
    this.sonuc.bitis = dn ? (BITIS[dn] ?? 'stop') : this.sonuc.hata ? null : 'stop';
    const bloklar = this.bloklar.filter(Boolean);
    if (bloklar.length && !this.sonuc.ret) this.onbellek.kaydet(bloklar);
    if (this.sonuc.bitis) this.parca({}, this.sonuc.bitis);
    const k = this.sonuc.kullanim;
    const istem = k.girdi + k.onbellekOkuma + k.onbellekYazma;
    this.yaz(
      `data: ${JSON.stringify({ id: this.id, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: this.model, choices: [], usage: { prompt_tokens: istem, completion_tokens: k.cikti, total_tokens: istem + k.cikti, prompt_tokens_details: { cached_tokens: k.onbellekOkuma } } })}\n\n`,
    );
    this.yaz('data: [DONE]\n\n');
  }

  /** Akışsız istemci için tam yanıt (chat.completion). */
  tamYanit(): Record<string, unknown> {
    const bloklar = this.bloklar.filter(Boolean);
    const metin = bloklar
      .filter((b) => b.type === 'text')
      .map((b) => String(b.text ?? ''))
      .join('');
    const dus = bloklar
      .filter((b) => b.type === 'thinking')
      .map((b) => String(b.thinking ?? ''))
      .join('');
    const tcs = bloklar
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
    const k = this.sonuc.kullanim;
    const istem = k.girdi + k.onbellekOkuma + k.onbellekYazma;
    return {
      id: this.id,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: this.model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: metin, ...(dus ? { reasoning_content: dus } : {}), ...(tcs.length ? { tool_calls: tcs } : {}) },
          finish_reason: this.sonuc.bitis ?? 'stop',
        },
      ],
      usage: { prompt_tokens: istem, completion_tokens: k.cikti, total_tokens: istem + k.cikti },
    };
  }
}
