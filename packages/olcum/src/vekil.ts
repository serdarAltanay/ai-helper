// Kayıt vekili: 127.0.0.1'de küçük bir OpenAI uyumlu sunucu. Ajan buna bağlanır; vekil isteği hedefe iletir
// (OpenAI uyumlu uç, Gateway profili ya da Anthropic API) ve her çağrının token/süresini kaydeder.
// Böylece bütün hedefler aynı yoldan ölçülür ve bulut erişimi üretim koduna (Gateway) girmez.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { appendFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { govdeMetni, httpIstek, modelUcu, sohbetUcu, SseOkuyucu } from './http.ts';
import { AnthropicAkisCevirici, anthropicIstegi, ANTHROPIC_SURUM, BlokOnbellegi, maliyet } from './claude.ts';
import type { Hedef } from './hedef.ts';

export interface CagriKaydi {
  n: number;
  /** Vekil başlangıcından itibaren ms. */
  baslangicMs: number;
  sureMs: number;
  ilkTokenMs: number | null;
  /** Toplam istem token'ı (önbellekten okunanlar dahil). */
  istem: number;
  uretim: number;
  onbellekOkuma: number;
  onbellekYazma: number;
  /** Uç usage vermediyse parça sayısından tahmin. */
  tahmini: boolean;
  durum: number;
  akis: boolean;
  bitis: string | null;
  model: string;
  /** İstemcinin istediği model/profil adı. */
  istenen: string | null;
  yenidenDeneme?: number;
  ret?: boolean;
  dusenDusunme?: number;
  maliyetUsd?: number | null;
  hata?: string;
}

export interface VekilOzeti {
  cagri: number;
  hataliCagri: number;
  istem: number;
  uretim: number;
  onbellekOkuma: number;
  onbellekYazma: number;
  modelSureMs: number;
  ilkTokenOrtMs: number | null;
  tahmini: boolean;
  maliyetUsd: number | null;
  ret: number;
}

export interface VekilSecenekleri {
  hedef: Exclude<Hedef, { tur: 'claude-code' }>;
  /** Ajanın /v1/models'tan okuyacağı bağlam uzunluğu. */
  baglam: number;
  efor?: string;
  /** OpenAI uyumlu uçlar için Bearer anahtarı (ortam değişkeninden okunmuş). */
  anahtar?: string;
  /** Claude: ANTHROPIC_API_KEY değeri. */
  claudeAnahtar?: string;
  claudeYedek?: boolean;
  /** Ollama'ya options.num_ctx (OpenAI uyumlu uç bunu yok sayabilir; uyarıya bakın). */
  ollamaNumCtx?: number;
  /** Her çağrı kaydının ekleneceği .jsonl. */
  kayitDosyasi?: string;
  /** Claude 429/5xx yeniden deneme sayısı. */
  yenidenDeneme?: number;
}

function json(res: ServerResponse, durum: number, govde: unknown): void {
  const s = JSON.stringify(govde);
  res.writeHead(durum, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s) });
  res.end(s);
}

function istekGovdesi(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (s += c));
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class KayitVekili {
  readonly kayitlar: CagriKaydi[] = [];
  private server: Server | null = null;
  private readonly o: VekilSecenekleri;
  private readonly t0 = performance.now();
  private readonly onbellek = new BlokOnbellegi();
  private sayac = 0;
  url = '';

  constructor(o: VekilSecenekleri) {
    this.o = o;
  }

  async baslat(): Promise<string> {
    this.server = createServer((req, res) => {
      this.isle(req, res).catch((err: Error) => {
        if (!res.headersSent) json(res, 500, { error: { message: `vekil: ${err.message}` } });
        else res.end();
      });
    });
    this.server.keepAliveTimeout = 120_000;
    this.server.requestTimeout = 0;
    this.server.headersTimeout = 0;
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this.url;
  }

  async durdur(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (!s) return;
    s.closeAllConnections();
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }

  ozet(): VekilOzeti {
    const k = this.kayitlar;
    const ilk = k.map((x) => x.ilkTokenMs).filter((x): x is number => x !== null);
    const maliyetler = k.map((x) => x.maliyetUsd).filter((x): x is number => typeof x === 'number');
    return {
      cagri: k.length,
      hataliCagri: k.filter((x) => x.hata || x.durum >= 400).length,
      istem: k.reduce((a, x) => a + x.istem, 0),
      uretim: k.reduce((a, x) => a + x.uretim, 0),
      onbellekOkuma: k.reduce((a, x) => a + x.onbellekOkuma, 0),
      onbellekYazma: k.reduce((a, x) => a + x.onbellekYazma, 0),
      modelSureMs: k.reduce((a, x) => a + x.sureMs, 0),
      ilkTokenOrtMs: ilk.length ? Math.round(ilk.reduce((a, x) => a + x, 0) / ilk.length) : null,
      tahmini: k.some((x) => x.tahmini),
      maliyetUsd: this.o.hedef.tur === 'claude' ? maliyetler.reduce((a, x) => a + x, 0) : null,
      ret: k.filter((x) => x.ret).length,
    };
  }

  private kaydet(k: CagriKaydi): void {
    this.kayitlar.push(k);
    if (this.o.kayitDosyasi) {
      try {
        appendFileSync(this.o.kayitDosyasi, JSON.stringify(k) + '\n');
      } catch {
        /* kayıt dosyası yazılamadı: bellekteki kayıt yeter */
      }
    }
  }

  private hedefModeli(): string {
    const h = this.o.hedef;
    return h.tur === 'profil' ? (h.ad ?? '') : h.model;
  }

  private async isle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const yol = (req.url ?? '/').split('?')[0]!;
    if (req.method === 'GET' && (yol === '/api/health' || yol === '/health')) {
      json(res, 200, { ok: true, version: 'olcum-vekil', hedef: this.o.hedef.etiket });
      return;
    }
    if (req.method === 'GET' && yol === '/v1/models') {
      const adlar = ['ajan', 'hizli', 'derin', 'sohbet', this.hedefModeli()].filter((x, i, a) => x && a.indexOf(x) === i);
      json(res, 200, {
        object: 'list',
        data: adlar.map((id) => ({ id, object: 'model', owned_by: 'olcum-vekil', context_length: this.o.baglam, available: true, ...(this.o.efor ? { efor: this.o.efor } : {}) })),
      });
      return;
    }
    if (req.method === 'POST' && yol === '/api/rag/search') {
      await istekGovdesi(req);
      json(res, 200, { hits: [], modes: { keyword: true, vector: false, rerank: false }, notes: ['Ölçüm koşusunda doküman araması kapalı.'], tookMs: 0 });
      return;
    }
    if (req.method === 'POST' && (yol === '/v1/chat/completions' || yol === '/chat/completions')) {
      const metin = await istekGovdesi(req);
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(metin) as Record<string, unknown>;
      } catch {
        json(res, 400, { error: { message: 'Geçersiz JSON' } });
        return;
      }
      const ac = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) ac.abort();
      });
      if (this.o.hedef.tur === 'claude') await this.claudeIlet(body, res, ac.signal);
      else await this.openaiIlet(body, res, ac.signal);
      return;
    }
    json(res, 404, { error: { message: `vekil: ${req.method} ${yol} desteklenmiyor` } });
  }

  // ------------------------------------------------------------ OpenAI uyumlu uçlar (profil, ollama, openai)

  private async openaiIlet(body: Record<string, unknown>, res: ServerResponse, signal: AbortSignal): Promise<void> {
    const h = this.o.hedef as Exclude<Hedef, { tur: 'claude' | 'claude-code' }>;
    const n = ++this.sayac;
    const bas = performance.now();
    const istenen = typeof body.model === 'string' ? body.model : null;
    const akis = body.stream === true;
    const giden: Record<string, unknown> = { ...body };
    if (h.tur === 'profil') {
      if (h.ad) giden.model = h.ad;
    } else giden.model = h.model;
    if (akis) giden.stream_options = { ...((body.stream_options as object | undefined) ?? {}), include_usage: true };
    if (h.tur === 'ollama' && this.o.ollamaNumCtx) giden.options = { ...((body.options as object | undefined) ?? {}), num_ctx: this.o.ollamaNumCtx };
    const url = h.tur === 'profil' ? sohbetUcu(h.sunucu) : sohbetUcu(h.url);
    const kayit: CagriKaydi = {
      n,
      baslangicMs: Math.round(bas - this.t0),
      sureMs: 0,
      ilkTokenMs: null,
      istem: 0,
      uretim: 0,
      onbellekOkuma: 0,
      onbellekYazma: 0,
      tahmini: false,
      durum: 0,
      akis,
      bitis: null,
      model: String(giden.model ?? ''),
      istenen,
    };
    const basliklar: Record<string, string> = { 'content-type': 'application/json', accept: akis ? 'text/event-stream' : 'application/json' };
    if (this.o.anahtar) basliklar.authorization = `Bearer ${this.o.anahtar}`;
    let yanit;
    try {
      yanit = await httpIstek(url, { method: 'POST', headers: basliklar, body: JSON.stringify(giden), signal });
    } catch (err) {
      kayit.sureMs = Math.round(performance.now() - bas);
      kayit.hata = `hedefe ulaşılamadı (${url}): ${(err as Error).message}`;
      kayit.durum = 502;
      this.kaydet(kayit);
      if (!res.headersSent) json(res, 502, { error: { message: kayit.hata } });
      return;
    }
    kayit.durum = yanit.durum;
    const ct = String(yanit.basliklar['content-type'] ?? '');
    const ileriBaslik: Record<string, string> = { 'content-type': ct || 'application/json' };
    const be = yanit.basliklar['x-yonga-backend'];
    if (typeof be === 'string') ileriBaslik['x-yonga-backend'] = be;
    if (yanit.durum >= 400 || !akis || !ct.includes('text/event-stream')) {
      const govde = await govdeMetni(yanit.govde);
      kayit.sureMs = Math.round(performance.now() - bas);
      kayit.ilkTokenMs = kayit.sureMs;
      if (yanit.durum >= 400) kayit.hata = govde.slice(0, 500);
      else {
        try {
          const j = JSON.parse(govde) as { usage?: Record<string, unknown>; choices?: { finish_reason?: string; message?: { content?: string } }[] };
          this.kullanimOku(kayit, j.usage);
          kayit.bitis = j.choices?.[0]?.finish_reason ?? null;
          if (!j.usage) {
            kayit.tahmini = true;
            kayit.uretim = Math.ceil((j.choices?.[0]?.message?.content ?? '').length / 4);
            kayit.istem = Math.ceil(JSON.stringify(giden.messages ?? '').length / 4);
          }
        } catch {
          /* JSON değil: olduğu gibi ilet */
        }
      }
      this.kaydet(kayit);
      res.writeHead(yanit.durum, ileriBaslik);
      res.end(govde);
      return;
    }
    res.writeHead(yanit.durum, { ...ileriBaslik, 'cache-control': 'no-cache' });
    let parca = 0;
    let kullanimVar = false;
    const sse = new SseOkuyucu((veri) => {
      if (veri === '[DONE]') return;
      let c: { usage?: Record<string, unknown> | null; choices?: { delta?: Record<string, unknown>; finish_reason?: string | null }[]; timings?: unknown; error?: unknown };
      try {
        c = JSON.parse(veri);
      } catch {
        return;
      }
      if (c.error) kayit.hata = JSON.stringify(c.error).slice(0, 500);
      if (c.usage) {
        kullanimVar = true;
        this.kullanimOku(kayit, c.usage);
      }
      const ch = c.choices?.[0];
      if (ch?.delta) {
        const d = ch.delta;
        if (d.content || d.reasoning_content || d.reasoning || d.tool_calls) {
          parca++;
          if (kayit.ilkTokenMs === null) kayit.ilkTokenMs = Math.round(performance.now() - bas);
        }
      }
      if (ch?.finish_reason) kayit.bitis = ch.finish_reason;
    });
    yanit.govde.setEncoding('utf8');
    try {
      for await (const p of yanit.govde) {
        const s = p as string;
        res.write(s);
        sse.besle(s);
      }
      sse.bitir();
    } catch (err) {
      kayit.hata = `akış koptu: ${(err as Error).message}`;
    }
    if (!kullanimVar) {
      kayit.tahmini = true;
      kayit.uretim = parca;
      kayit.istem = Math.ceil(JSON.stringify(giden.messages ?? '').length / 4);
    }
    kayit.sureMs = Math.round(performance.now() - bas);
    this.kaydet(kayit);
    res.end();
  }

  private kullanimOku(kayit: CagriKaydi, u: Record<string, unknown> | null | undefined): void {
    if (!u) return;
    kayit.istem = Number(u.prompt_tokens ?? 0);
    kayit.uretim = Number(u.completion_tokens ?? 0);
    const det = u.prompt_tokens_details as { cached_tokens?: number } | undefined;
    if (det?.cached_tokens) kayit.onbellekOkuma = det.cached_tokens;
  }

  // ------------------------------------------------------------ Anthropic

  private async claudeIlet(body: Record<string, unknown>, res: ServerResponse, signal: AbortSignal): Promise<void> {
    const h = this.o.hedef as Extract<Hedef, { tur: 'claude' }>;
    const n = ++this.sayac;
    const bas = performance.now();
    const akis = body.stream === true;
    const kayit: CagriKaydi = {
      n,
      baslangicMs: Math.round(bas - this.t0),
      sureMs: 0,
      ilkTokenMs: null,
      istem: 0,
      uretim: 0,
      onbellekOkuma: 0,
      onbellekYazma: 0,
      tahmini: false,
      durum: 0,
      akis,
      bitis: null,
      model: h.model,
      istenen: typeof body.model === 'string' ? body.model : null,
    };
    if (!this.o.claudeAnahtar) {
      kayit.durum = 401;
      kayit.hata = 'ANTHROPIC_API_KEY ortam değişkeni yok';
      this.kaydet(kayit);
      json(res, 401, { error: { message: kayit.hata } });
      return;
    }
    const istek = anthropicIstegi(body, { model: h.model, efor: this.o.efor, yedek: this.o.claudeYedek, onbellek: this.onbellek });
    const basliklar: Record<string, string> = {
      'content-type': 'application/json',
      'x-api-key': this.o.claudeAnahtar,
      'anthropic-version': ANTHROPIC_SURUM,
    };
    if (istek.betalar.length) basliklar['anthropic-beta'] = istek.betalar.join(',');
    const maks = this.o.yenidenDeneme ?? 4;
    let yanit;
    for (let deneme = 0; ; deneme++) {
      try {
        yanit = await httpIstek(`${h.url}/v1/messages`, { method: 'POST', headers: basliklar, body: JSON.stringify(istek.govde), signal });
      } catch (err) {
        if (deneme < maks && !signal.aborted) {
          await bekle(2000 * 2 ** deneme);
          continue;
        }
        kayit.durum = 502;
        kayit.hata = `Anthropic API'ye ulaşılamadı: ${(err as Error).message}`;
        kayit.sureMs = Math.round(performance.now() - bas);
        this.kaydet(kayit);
        if (!res.headersSent) json(res, 502, { error: { message: kayit.hata } });
        return;
      }
      if ([429, 500, 502, 503, 529].includes(yanit.durum) && deneme < maks && !signal.aborted) {
        await govdeMetni(yanit.govde).catch(() => '');
        const ra = Number(yanit.basliklar['retry-after']);
        kayit.yenidenDeneme = deneme + 1;
        await bekle(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : 2000 * 2 ** deneme);
        continue;
      }
      break;
    }
    kayit.durum = yanit.durum;
    if (yanit.durum >= 400) {
      const govde = await govdeMetni(yanit.govde);
      let mesaj = govde.slice(0, 500);
      try {
        const j = JSON.parse(govde) as { error?: { message?: string; type?: string } };
        if (j.error?.message) mesaj = `${j.error.type ?? 'hata'}: ${j.error.message}`;
      } catch {
        /* düz metin */
      }
      kayit.hata = mesaj;
      kayit.sureMs = Math.round(performance.now() - bas);
      this.kaydet(kayit);
      json(res, yanit.durum, { error: { message: `Claude: ${mesaj}` } });
      return;
    }
    const ceviri = new AnthropicAkisCevirici(
      (s) => {
        if (akis) res.write(s);
      },
      this.onbellek,
      h.model,
      bas,
    );
    if (akis) res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'x-yonga-backend': `claude:${h.model}` });
    const sse = new SseOkuyucu((veri) => ceviri.olay(veri));
    yanit.govde.setEncoding('utf8');
    try {
      for await (const p of yanit.govde) sse.besle(p as string);
      sse.bitir();
    } catch (err) {
      ceviri.sonuc.hata = `akış koptu: ${(err as Error).message}`;
    }
    if (!ceviri.bitti) {
      if (akis && ceviri.sonuc.hata) res.write(`data: ${JSON.stringify({ error: { message: ceviri.sonuc.hata } })}\n\n`);
      ceviri.kapat();
    }
    const s = ceviri.sonuc;
    kayit.ilkTokenMs = s.ilkTokenMs;
    kayit.istem = s.kullanim.girdi + s.kullanim.onbellekOkuma + s.kullanim.onbellekYazma;
    kayit.uretim = s.kullanim.cikti;
    kayit.onbellekOkuma = s.kullanim.onbellekOkuma;
    kayit.onbellekYazma = s.kullanim.onbellekYazma;
    kayit.bitis = s.bitis;
    kayit.ret = s.ret || undefined;
    if (s.dusenDusunme) kayit.dusenDusunme = s.dusenDusunme;
    if (s.hata) kayit.hata = s.hata;
    kayit.maliyetUsd = maliyet(h.model, s.kullanim);
    kayit.sureMs = Math.round(performance.now() - bas);
    this.kaydet(kayit);
    if (akis) res.end();
    else json(res, 200, ceviri.tamYanit());
  }
}

/** Hedefin modeller ucuna kısa erişim denemesi (koşu öncesi). null = erişilebilir. */
export async function hedefErisimi(h: Hedef, anahtar?: string): Promise<string | null> {
  if (h.tur === 'claude' || h.tur === 'claude-code') return null;
  const taban = h.tur === 'profil' ? h.sunucu : h.url;
  try {
    const r = await httpIstek(modelUcu(taban), { headers: anahtar ? { authorization: `Bearer ${anahtar}` } : {}, signal: AbortSignal.timeout(5000) });
    await govdeMetni(r.govde);
    if (r.durum >= 500) return `${modelUcu(taban)} → HTTP ${r.durum}`;
    return null;
  } catch (err) {
    return `${taban} adresine ulaşılamadı: ${(err as Error).message}`;
  }
}
