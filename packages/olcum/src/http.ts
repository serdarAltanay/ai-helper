// node:http/https ile istek. Node fetch'in (undici) 300 sn başlık/gövde zaman aşımları büyük istemlerde ve
// yavaş modellerde ilk token'dan önce kopmaya yol açar; ölçümde zaman aşımını biz yönetiriz.
import http from 'node:http';
import https from 'node:https';
import type { Readable } from 'node:stream';

export interface HttpYaniti {
  durum: number;
  basliklar: http.IncomingHttpHeaders;
  govde: Readable;
}

export interface HttpIstegi {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export function httpIstek(url: string, o: HttpIstegi = {}): Promise<HttpYaniti> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const headers: Record<string, string> = { ...(o.headers ?? {}) };
    if (o.body !== undefined) headers['content-length'] = String(Buffer.byteLength(o.body));
    const req = mod.request(
      u,
      { method: o.method ?? (o.body !== undefined ? 'POST' : 'GET'), headers, agent: false },
      (res) => resolve({ durum: res.statusCode ?? 0, basliklar: res.headers, govde: res }),
    );
    req.setNoDelay(true);
    req.on('error', reject);
    if (o.signal) {
      if (o.signal.aborted) {
        req.destroy(new Error('iptal edildi'));
        return;
      }
      o.signal.addEventListener('abort', () => req.destroy(new Error('iptal edildi')), { once: true });
    }
    if (o.body !== undefined) req.end(o.body);
    else req.end();
  });
}

export async function govdeMetni(g: Readable): Promise<string> {
  g.setEncoding('utf8');
  let s = '';
  for await (const c of g) s += c as string;
  return s;
}

/** Kısa JSON isteği (sağlık/bilgi sorguları). Hata ya da zaman aşımında null. */
export async function jsonAl(url: string, o: HttpIstegi & { zamanAsimiMs?: number } = {}): Promise<{ durum: number; json: unknown } | null> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), o.zamanAsimiMs ?? 4000);
  try {
    const r = await httpIstek(url, { ...o, signal: o.signal ? AbortSignal.any([o.signal, ac.signal]) : ac.signal });
    const metin = await govdeMetni(r.govde);
    let json: unknown = null;
    try {
      json = JSON.parse(metin);
    } catch {
      json = null;
    }
    return { durum: r.durum, json };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * SSE satır ayrıştırıcı: parçaları besleyin, her "data:" satırı (ve varsa "event:" adı) için geri çağırır.
 * Hem OpenAI ("data: {...}") hem Anthropic ("event: x\ndata: {...}") akışına uyar.
 */
export class SseOkuyucu {
  private tampon = '';
  private olay: string | null = null;
  private readonly cb: (veri: string, olay: string | null) => void;
  constructor(cb: (veri: string, olay: string | null) => void) {
    this.cb = cb;
  }
  besle(parca: string): void {
    this.tampon += parca;
    let i: number;
    while ((i = this.tampon.indexOf('\n')) >= 0) {
      const satir = this.tampon.slice(0, i).replace(/\r$/, '');
      this.tampon = this.tampon.slice(i + 1);
      this.satir(satir);
    }
  }
  bitir(): void {
    if (this.tampon) this.satir(this.tampon.replace(/\r$/, ''));
    this.tampon = '';
  }
  private satir(s: string): void {
    if (!s) {
      this.olay = null;
      return;
    }
    if (s.startsWith('event:')) this.olay = s.slice(6).trim();
    else if (s.startsWith('data:')) this.cb(s.slice(5).trim(), this.olay);
  }
}

/** Taban adresten sohbet ucu: ".../v1" ile bitiyorsa "/chat/completions", değilse "/v1/chat/completions". */
export function sohbetUcu(taban: string): string {
  const b = taban.replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(b)) return b;
  return /\/v\d+$/.test(b) ? `${b}/chat/completions` : `${b}/v1/chat/completions`;
}

/** Taban adresin kökü (".../v1" atılır): llama.cpp /props, /tokenize; Ollama /api/... için. */
export function kokAdres(taban: string): string {
  return taban.replace(/\/+$/, '').replace(/\/chat\/completions$/, '').replace(/\/v\d+$/, '');
}

export function modelUcu(taban: string): string {
  const b = taban.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  return /\/v\d+$/.test(b) ? `${b}/models` : `${b}/v1/models`;
}
