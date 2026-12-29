// Gateway'in OpenAI uyumlu /v1/chat/completions ucuna akışlı istemci.
//
// Neden fetch değil de node:http? Node'un fetch'i (undici) yanıt başlığı ve gövde için 300 sn'lik varsayılan
// zaman aşımı uygular. Büyük model RAM'de çalışırken (derin efor) ilk token dakikalar sürebilir; bu süreyi
// kendimiz yönetiriz: "ilk yanıt" ve "durma" (iki veri parçası arası) süreleri efora göre ayarlanır, 0 = sınırsız.
//
// Dayanıklılık: ağ hatası, 5xx/429/408 ve akış ortasında kopma (finish_reason ya da [DONE] gelmeden biten akış)
// artan beklemeyle yeniden denenir. Kopan denemenin kısmi çıktısı atılır; tüketiciye `retry` parçası gider ki
// biriktirdiklerini sıfırlasın. Toplam deneme penceresi ilk hatadan itibaren ölçülür (etkileşimli 2 dk, iş 30 dk).
import { request as httpRequest, type Agent, type IncomingMessage, type ClientRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { RepeatDetector, type RepeatHit, type RepeatOptions } from './repeat.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  /** Düşünen modellerde (GLM, DeepSeek) aynı tur içindeki araç döngüsünde geri gönderilir. */
  reasoning_content?: string;
  /** Mesajla verilen görseller (proje köküne göre yol); istek kurulurken çok parçalı içeriğe çevrilir, bu alan gitmez. */
  gorseller?: string[];
}

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export type StreamPart =
  | { type: 'backend'; name: string | null }
  | { type: 'delta'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool'; index: number; id?: string; name?: string; args?: string }
  | { type: 'finish'; reason: string | null }
  | { type: 'usage'; prompt: number; completion: number }
  /**
   * Deneme başarısız oldu, `waitMs` sonra yeniden denenecek. `partial` true ise bu denemeden gelen kısmi çıktı
   * (delta/reasoning/tool) geçersizdir: tüketici biriktirdiklerini atmalıdır.
   */
  | { type: 'retry'; attempt: number; reason: string; waitMs: number; partial: boolean }
  /**
   * Tekrar döngüsü yeniden denemelerden sonra da sürdü; akış burada biter. Tüketici o kanalda (içerik ya da düşünme)
   * biriktirdiği metni `keep` karakterde kesmelidir (döngüden önceki kısım + bir tekrar kalır).
   */
  | { type: 'loop'; channel: 'content' | 'reasoning'; keep: number; period: number; repeats: number; sample: string };

export class ModelError extends Error {
  readonly retryable: boolean;
  readonly status: number | null;
  /** Sunucunun Retry-After başlığı (ms); yoksa 0. */
  retryAfterMs = 0;
  constructor(message: string, retryable = false, status: number | null = null) {
    super(message);
    this.retryable = retryable;
    this.status = status;
  }
}

export interface ModelEndpoint {
  /** Gateway kök adresi, ör. http://10.0.0.5:8780 */
  server: string;
  /** Gateway profili: ajan, hizli, derin, sohbet … */
  profile: string;
  /** Ek istek başlıkları (x-yonga-efor, x-yonga-oncelik). */
  headers?: Record<string, string>;
  /** İstek gönderildikten sonra ilk veri parçasına kadar en fazla bekleme (ms). 0/undefined = sınırsız. */
  firstByteTimeoutMs?: number;
  /** Akış sürerken iki veri parçası arasında en fazla bekleme (ms). 0/undefined = sınırsız. */
  idleTimeoutMs?: number;
  /** Gateway yerine başka bir OpenAI uyumlu hizmet (cli-hizmet.ts): uç yolu, bağlantı ve kendi hata iletileri. */
  dis?: { yol: string; agent: Agent; agHatasi(err: unknown): ModelError; durumHatasi(status: number, msg: string, gecici: boolean): ModelError };
}

export interface RetryPolicy {
  /** İlk hatadan itibaren yeniden deneme için toplam süre (ms). 0 = hiç yeniden deneme. */
  windowMs: number;
  /** İlk bekleme (ms); her denemede iki katına çıkar. */
  baseDelayMs?: number;
  /** En uzun tek bekleme (ms). */
  maxDelayMs?: number;
}

export const DEFAULT_RETRY: RetryPolicy = { windowMs: 120_000, baseDelayMs: 2000, maxDelayMs: 60_000 };

/**
 * Tekrar döngüsü koruması: içerik ya da düşünme akışı aynı metni yinelemeye başlarsa o deneme kesilir ve istek,
 * gövdeye tekrar cezası eklenerek beklemeden yeniden gönderilir. `retries` kez sonra da döngü sürerse akış `loop`
 * parçasıyla biter. Ceza yalnızca döngüye giren çağrının yeniden denemesinde kullanılır: kod yazarken tekrar
 * eden belirteçler meşrudur, varsayılan örneklemeye eklenmez.
 */
export interface LoopGuard {
  retries: number;
  /** n. yeniden denemede gövdeye eklenecek alanlar; dizi kısaysa sonuncusu kullanılır. */
  retryBodies: Record<string, unknown>[];
  detector?: Partial<RepeatOptions>;
}

/**
 * presence_penalty OpenAI'nin standart alanıdır (llama.cpp, vLLM, SGLang, Ollama tanır; Qwen 0–2 arasını sonsuz
 * tekrara karşı önerir). dry_* llama.cpp'nin DRY örnekleyicisidir: daha önce geçmiş bir diziyi uzatmayı cezalandırır,
 * uzun döngülere karşı en etkili yoldur; tanımayan sunucular bu alanları yok sayar.
 */
export const DEFAULT_LOOP_GUARD: LoopGuard = {
  retries: 2,
  retryBodies: [
    { presence_penalty: 1.5 },
    { presence_penalty: 1.5, dry_multiplier: 0.8, dry_base: 1.75, dry_allowed_length: 4 },
  ],
};

function loopReason(hit: RepeatHit, channel: 'content' | 'reasoning'): string {
  const where = channel === 'reasoning' ? 'düşünmesi' : 'yanıtı';
  return `Modelin ${where} aynı metni tekrar eden bir döngüye girdi (${hit.period} karakterlik parça ${hit.repeats} kez: "${hit.sample.replace(/\s+/g, ' ').trim()}")`;
}

function joinUrl(server: string, p: string): URL {
  return new URL(`${server.replace(/\/+$/, '')}${p}`);
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Gateway'in "profile model atanmamış" yanıtı: yeniden denemek boşuna, kullanıcıya ne yapacağı söylenir. */
function noModelAssigned(text: string): boolean {
  try {
    const j = JSON.parse(text) as { error?: { code?: string } };
    return j.error?.code === 'model_atanmamis';
  } catch {
    return false;
  }
}

export const MODEL_YOK_NOTU =
  'Sunucuda bu iş için tanımlı model yok. Model eklemek için sunucuda: yonga-kurulum modeller-ekle <GGUF klasörü> ' +
  "(ya da modeller-kur <model paketi>); Yönetim → Modeller'den elle de tanımlanabilir.";

/** 403 iletisi: Gateway'in kendi açıklaması (IP adresi ve ne yapılacağı) korunur, öneri ikinci kez eklenmez. */
function erisimReddi(msg: string): string {
  const m = msg.replace(/[.\s]+$/, '');
  return `Gateway erişimi reddetti: ${m}.${/\bIP\b/.test(m) ? '' : ' Bu bilgisayarın IP adresi Gateway izin listesinde olmalı (Yönetim → Erişim).'}`;
}

function parseErrorBody(text: string, status: number): string {
  try {
    const j = JSON.parse(text) as { error?: string | { message?: string }; message?: unknown; detail?: unknown };
    const e = j.error;
    if (typeof e === 'string') return e;
    if (e?.message) return e.message;
    if (typeof j.message === 'string' && j.message) return j.message;
    if (typeof j.detail === 'string' && j.detail) return j.detail;
  } catch {
    /* JSON değil */
  }
  return text.slice(0, 300) || `HTTP ${status}`;
}

function netError(server: string, err: unknown): ModelError {
  const e = err as NodeJS.ErrnoException;
  return new ModelError(`Gateway'e ulaşılamadı (${server}): ${e.code ?? e.message}`, true);
}

function readAll(res: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let s = '';
    res.setEncoding('utf8');
    res.on('data', (c: string) => {
      if (s.length < 64 * 1024) s += c;
    });
    res.on('end', () => resolve(s));
    res.on('error', () => resolve(s));
    res.on('close', () => resolve(s));
  });
}

/** Bekleme (iptal edilebilir). */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error('iptal'));
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal.reason ?? new Error('iptal'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

interface OpenResult {
  res: IncomingMessage;
  req: ClientRequest;
  /** Veri geldikçe çağrılır: durma zamanlayıcısını yeniler. */
  touch: () => void;
  done: () => void;
}

/**
 * POST isteği aç; 2xx dışı yanıtta ModelError fırlatır. Zaman aşımları istek başından ilk veri parçasına kadar
 * (firstByte) ve sonra her parça arasında (idle) uygulanır; aşılırsa yanıt "durdu" hatasıyla yok edilir.
 */
function open(ep: ModelEndpoint, path: string, body: Record<string, unknown>, signal: AbortSignal): Promise<OpenResult> {
  const url = joinUrl(ep.server, ep.dis?.yol ?? path);
  const data = Buffer.from(JSON.stringify({ ...body, model: ep.profile }));
  const fn = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let target: { destroy(e: Error): void } | null = null;
    let gotFirst = false;
    const clear = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const arm = (ms: number | undefined, what: string) => {
      clear();
      if (!ms || ms <= 0) return;
      timer = setTimeout(() => {
        timer = null;
        const s = Math.round(ms / 1000);
        target?.destroy(new ModelError(`Model ${what} (${s} sn veri gelmedi)`, true));
      }, ms);
      timer.unref?.();
    };

    const req = fn(
      url,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': data.length, ...ep.headers },
        agent: ep.dis?.agent,
        signal,
      },
      (res) => {
        target = res;
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          clear();
          void readAll(res).then((text) => {
            const msg = parseErrorBody(text, status);
            if (status === 403 && !ep.dis) return reject(new ModelError(erisimReddi(msg), false, 403));
            if (status === 503 && !ep.dis && noModelAssigned(text)) return reject(new ModelError(`${msg} ${MODEL_YOK_NOTU}`, false, 503));
            const e = ep.dis?.durumHatasi(status, msg, RETRYABLE_STATUS.has(status)) ?? new ModelError(`Model hatası (HTTP ${status}): ${msg}`, RETRYABLE_STATUS.has(status), status);
            const ra = Number(res.headers['retry-after']);
            if (Number.isFinite(ra) && ra > 0) e.retryAfterMs = Math.min(ra, 3600) * 1000;
            reject(e);
          });
          return;
        }
        const touch = () => {
          if (!gotFirst) gotFirst = true;
          arm(ep.idleTimeoutMs, 'akışı durdu');
        };
        res.on('close', clear);
        resolve({ res, req, touch, done: clear });
      },
    );
    target = req;
    arm(ep.firstByteTimeoutMs, 'ilk yanıtı gecikti');
    req.on('error', (err) => {
      clear();
      if (signal.aborted) reject(signal.reason ?? err);
      else if (err instanceof ModelError) reject(err);
      else reject(ep.dis?.agHatasi(err) ?? netError(ep.server, err));
    });
    req.end(data);
  });
}

/** Tek bir akış denemesi. Kopma, durma ve akış içi hata ModelError olarak fırlar. */
async function* streamOnce(ep: ModelEndpoint, body: Record<string, unknown>, signal: AbortSignal): AsyncGenerator<StreamPart> {
  const o = await open(ep, '/v1/chat/completions', { ...body, stream: true, stream_options: { include_usage: true } }, signal);
  yield { type: 'backend', name: (o.res.headers['x-yonga-backend'] as string | undefined) ?? null };
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  let doneMarker = false;
  try {
    try {
      for await (const chunk of o.res as AsyncIterable<Buffer>) {
        o.touch();
        buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
        let sep: number;
        while ((sep = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          for (const line of block.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data) continue;
            if (data === '[DONE]') {
              doneMarker = true;
              continue;
            }
            let ch: {
              error?: { message?: string } | string;
              usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
              choices?: {
                delta?: {
                  content?: string | null;
                  reasoning_content?: string | null;
                  reasoning?: string | null;
                  tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
                };
                finish_reason?: string | null;
              }[];
            };
            try {
              ch = JSON.parse(data);
            } catch {
              continue;
            }
            if (ch.error) {
              // Akış başladıktan sonra gelen hata çoğunlukla sunucu tarafı bir kesintidir (arka uç düştü vb.).
              throw new ModelError(`Model akış hatası: ${typeof ch.error === 'string' ? ch.error : (ch.error.message ?? 'bilinmeyen')}`, true);
            }
            if (ch.usage) yield { type: 'usage', prompt: ch.usage.prompt_tokens ?? 0, completion: ch.usage.completion_tokens ?? 0 };
            const choice = ch.choices?.[0];
            if (!choice) continue;
            const d = choice.delta ?? {};
            const r = d.reasoning_content ?? d.reasoning;
            if (r) yield { type: 'reasoning', text: r };
            if (d.content) yield { type: 'delta', text: d.content };
            for (const tc of d.tool_calls ?? []) {
              yield { type: 'tool', index: tc.index ?? 0, id: tc.id, name: tc.function?.name, args: tc.function?.arguments };
            }
            if (choice.finish_reason) {
              finished = true;
              yield { type: 'finish', reason: choice.finish_reason };
            }
          }
        }
      }
    } catch (err) {
      if (signal.aborted) throw signal.reason ?? err;
      if (err instanceof ModelError) throw err;
      // finish_reason geldikten sonra kopma (yalnızca usage/[DONE] kayboldu): yanıt tamamdır.
      if (finished) return;
      throw new ModelError(`Akış yarıda kesildi: ${(err as NodeJS.ErrnoException).code ?? (err as Error).message}`, true);
    }
    if (!finished && !doneMarker) throw new ModelError('Akış yarıda kesildi (yanıt tamamlanmadan bağlantı kapandı)', true);
  } finally {
    o.done();
    if (!o.res.complete) o.res.destroy();
  }
}

/** Yeniden deneme beklemesi: 2, 4, 8 … sn (en çok maxDelay), ±%20 dağıtılmış. Pencere aşılacaksa null. */
function nextDelay(policy: RetryPolicy, failures: number, firstFailureAt: number, hint: number): number | null {
  const base = policy.baseDelayMs ?? 2000;
  const max = policy.maxDelayMs ?? 60_000;
  let wait = Math.min(max, base * 2 ** Math.max(0, failures - 1));
  wait = Math.round(wait * (0.8 + Math.random() * 0.4));
  if (hint > wait) wait = Math.min(hint, max);
  const elapsed = Date.now() - firstFailureAt;
  if (elapsed + wait > policy.windowMs) {
    // Pencerenin sonuna sığan son bir deneme.
    const left = policy.windowMs - elapsed;
    return left >= 500 ? left : null;
  }
  return wait;
}

/**
 * Akışlı sohbet isteği; geçici hatalarda pencere dolana kadar yeniden dener. Kalıcı hata (4xx) ya da pencere
 * dolarsa son hata fırlatılır. Kullanıcı iptali (signal) beklemeyi ve isteği hemen keser.
 * `guard` verilirse içerik ve düşünme akışı tekrar döngüsüne karşı izlenir (bkz. LoopGuard).
 */
export async function* streamChat(
  ep: ModelEndpoint,
  body: Record<string, unknown>,
  signal: AbortSignal,
  policy: RetryPolicy = DEFAULT_RETRY,
  guard?: LoopGuard,
): AsyncGenerator<StreamPart> {
  let failures = 0;
  let firstFailureAt = 0;
  let loops = 0;
  let reqBody = body;
  for (let attempt = 1; ; attempt++) {
    let produced = false;
    const det = guard ? { content: new RepeatDetector(guard.detector), reasoning: new RepeatDetector(guard.detector) } : null;
    let loop: { channel: 'content' | 'reasoning'; hit: RepeatHit } | null = null;
    try {
      for await (const p of streamOnce(ep, reqBody, signal)) {
        if (p.type === 'delta' || p.type === 'reasoning' || p.type === 'tool') produced = true;
        yield p;
        if (det && (p.type === 'delta' || p.type === 'reasoning')) {
          const channel = p.type === 'delta' ? 'content' : 'reasoning';
          const hit = det[channel].push(p.text);
          if (hit) {
            // Döngüden çıkmak isteği bırakır: streamOnce'ın finally'si yanıtı kapatır, Gateway ve model sunucusu
            // bağlantı kopunca üretimi durdurur.
            loop = { channel, hit };
            break;
          }
        }
      }
      if (!loop) return;
    } catch (err) {
      if (signal.aborted) throw err;
      if (!(err instanceof ModelError) || !err.retryable) throw err;
      failures++;
      if (!firstFailureAt) firstFailureAt = Date.now();
      const wait = nextDelay(policy, failures, firstFailureAt, err.retryAfterMs);
      if (wait === null) {
        const secs = Math.round((Date.now() - firstFailureAt) / 1000);
        throw new ModelError(`${err.message} — ${failures} deneme, ${secs} sn sonra vazgeçildi`, false, err.status);
      }
      yield { type: 'retry', attempt, reason: err.message, waitMs: wait, partial: produced };
      await sleep(wait, signal);
      continue;
    }
    // Tekrar döngüsü (guard yalnızca burada tanımlıdır).
    const g = guard!;
    const { channel, hit } = loop;
    if (loops >= g.retries) {
      yield { type: 'loop', channel, keep: hit.keep, period: hit.period, repeats: hit.repeats, sample: hit.sample };
      return;
    }
    loops++;
    const extra = g.retryBodies[Math.min(loops, g.retryBodies.length) - 1] ?? {};
    reqBody = { ...body, ...extra };
    yield { type: 'retry', attempt, reason: `${loopReason(hit, channel)}; tekrar cezasıyla yeniden isteniyor`, waitMs: 0, partial: true };
  }
}

export interface CompleteResult {
  content: string;
  usage: { prompt: number; completion: number } | null;
}

/** Akışsız istek (özetleme vb.). Geçici hatalarda `policy` penceresi içinde yeniden dener. */
export async function completeChat(
  ep: ModelEndpoint,
  messages: ChatMessage[],
  signal: AbortSignal,
  maxTokens = 2000,
  policy: RetryPolicy = DEFAULT_RETRY,
): Promise<CompleteResult> {
  let failures = 0;
  let firstFailureAt = 0;
  for (;;) {
    try {
      const o = await open(ep, '/v1/chat/completions', { messages, stream: false, max_tokens: maxTokens }, signal);
      o.touch();
      let text: string;
      try {
        text = await new Promise<string>((resolve, reject) => {
          let s = '';
          o.res.setEncoding('utf8');
          o.res.on('data', (c: string) => {
            o.touch();
            s += c;
          });
          o.res.on('end', () => resolve(s));
          o.res.on('error', reject);
          o.res.on('close', () => (o.res.complete ? resolve(s) : reject(new ModelError('Yanıt yarıda kesildi', true))));
        });
      } catch (err) {
        if (signal.aborted) throw signal.reason ?? err;
        throw err instanceof ModelError ? err : new ModelError(`Yanıt yarıda kesildi: ${(err as Error).message}`, true);
      } finally {
        o.done();
      }
      const j = JSON.parse(text) as {
        choices?: { message?: { content?: string | null } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      return {
        content: j.choices?.[0]?.message?.content ?? '',
        usage: j.usage ? { prompt: j.usage.prompt_tokens ?? 0, completion: j.usage.completion_tokens ?? 0 } : null,
      };
    } catch (err) {
      if (signal.aborted) throw err;
      if (!(err instanceof ModelError) || !err.retryable) throw err;
      failures++;
      if (!firstFailureAt) firstFailureAt = Date.now();
      const wait = nextDelay(policy, failures, firstFailureAt, err.retryAfterMs);
      if (wait === null) throw err;
      await sleep(wait, signal);
    }
  }
}

// ---------------------------------------------------------------- profil bilgisi (gerçek bağlam uzunluğu)

export interface ProfileMeta {
  id: string;
  /** Gateway'in bildirdiği bağlam penceresi (token); bilinmiyorsa null. */
  contextLength: number | null;
  available: boolean | null;
}

const metaCache = new Map<string, { at: number; list: ProfileMeta[] }>();

/** Basit GET (JSON). Kısa zaman aşımıyla; hata olursa null. */
export function getJson(url: string, timeoutMs: number, headers: Record<string, string> = {}): Promise<unknown> {
  const u = new URL(url);
  const fn = u.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve) => {
    const req = fn(u, { method: 'GET', headers, timeout: timeoutMs }, (res) => {
      void readAll(res).then((text) => {
        if ((res.statusCode ?? 0) >= 300) return resolve(null);
        try {
          resolve(JSON.parse(text));
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('zaman aşımı')));
    req.on('error', () => resolve(null));
    req.end();
  });
}

/**
 * Gateway'e neden ulaşılamadığını tek cümleyle söyler (yonga modeller gibi komutların hata iletisi için): ağ hatası
 * (adres, port, kapalı sunucu, güvenlik duvarı), 403 (IP izin listesinde değil) ya da başka bir HTTP durumu.
 */
export function gatewayTanisi(server: string, timeoutMs = 5000): Promise<string> {
  const base = server.replace(/\/+$/, '');
  let u: URL;
  try {
    u = new URL(`${base}/api/me`);
  } catch {
    return Promise.resolve(`Geçersiz Gateway adresi: ${server}`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return Promise.resolve(`Geçersiz Gateway adresi: ${server} (http://sunucu:8780 biçiminde olmalı)`);
  const fn = u.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve) => {
    const req = fn(u, { method: 'GET', timeout: timeoutMs }, (res) => {
      void readAll(res).then((text) => {
        const s = res.statusCode ?? 0;
        if (s === 403) return resolve(erisimReddi(parseErrorBody(text, s)));
        if (s >= 200 && s < 300) return resolve(`Gateway (${base}) yanıt veriyor ama istenen bilgiyi vermedi; sürümü eski olabilir.`);
        resolve(`Gateway hata döndürdü (${base}, HTTP ${s}): ${parseErrorBody(text, s)}`);
      });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('zaman aşımı'), { code: 'zaman aşımı' })));
    req.on('error', (e: NodeJS.ErrnoException) =>
      resolve(`Gateway'e ulaşılamıyor (${base}: ${e.code ?? e.message}). Adresi ve portu denetleyin: sunucu açık mı, güvenlik duvarı bu porta gelen bağlantıya izin veriyor mu?`),
    );
    req.end();
  });
}

/**
 * `GET {sunucu}/v1/models` → profiller ve bağlam uzunlukları. Sonuç 5 dk önbelleklenir.
 * Gateway alanı vermiyorsa (eski sürüm) contextLength null olur.
 */
export async function profileMeta(server: string, force = false): Promise<ProfileMeta[] | null> {
  const key = server.replace(/\/+$/, '');
  const hit = metaCache.get(key);
  if (!force && hit && Date.now() - hit.at < 5 * 60_000) return hit.list;
  const j = (await getJson(`${key}/v1/models`, 5000)) as { data?: { id?: unknown; context_length?: unknown; available?: unknown }[] } | null;
  if (!j || !Array.isArray(j.data)) return null;
  const list: ProfileMeta[] = j.data
    .filter((m) => typeof m.id === 'string')
    .map((m) => ({
      id: m.id as string,
      contextLength: typeof m.context_length === 'number' && m.context_length > 0 ? Math.floor(m.context_length) : null,
      available: typeof m.available === 'boolean' ? m.available : null,
    }));
  metaCache.set(key, { at: Date.now(), list });
  return list;
}

export interface SelectableModel {
  ad: string;
  etiket: string;
  eforlar: string[];
  durum: string;
  baglam: number | null;
  /** Görsel girdi desteği; bilinmiyorsa null. */
  gorsel: boolean | null;
}

/** GET /api/modeller: elle seçilebilen modeller (Gateway sunucu adları). Eski Gateway'de null. */
export async function selectableModels(server: string): Promise<SelectableModel[] | null> {
  const j = await getJson(`${server.replace(/\/+$/, '')}/api/modeller`, 5000);
  if (!Array.isArray(j)) return null;
  return (j as Record<string, unknown>[])
    .filter((m) => typeof m.ad === 'string')
    .map((m) => ({
      ad: m.ad as string,
      etiket: typeof m.etiket === 'string' && m.etiket ? m.etiket : (m.ad as string),
      eforlar: Array.isArray(m.eforlar) ? m.eforlar.filter((e): e is string => typeof e === 'string') : [],
      durum: typeof m.durum === 'string' ? m.durum : 'unknown',
      baglam: typeof m.baglam === 'number' && m.baglam > 0 ? Math.floor(m.baglam) : null,
      gorsel: typeof m.gorsel === 'boolean' ? m.gorsel : null,
    }));
}

/** Bağlam sınırı için güvenlik payı: tahmin hatası ve üretilecek yanıt için pencerenin %10'u (en az 1024). */
export function usableContext(contextLength: number): number {
  return Math.max(2048, contextLength - Math.max(1024, Math.round(contextLength * 0.1)));
}
