// Sahte OpenAI uyumlu model sunucusu: testler ve "sahte-model" komutu (GPU/model olmadan düzeneği uçtan uca sınamak için).
// Senaryo: sırayla verilecek yanıtlar (son yanıt tekrarlanır) ya da istek başına yanıt üreten işlev.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface SahteYanit {
  icerik?: string;
  dusunce?: string;
  araclar?: { ad: string; argumanlar: Record<string, unknown> }[];
  /** usage değerleri; verilmezse metin boyundan tahmin. */
  istem?: number;
  uretim?: number;
  /** HTTP hata döndür. */
  hata?: { durum: number; mesaj: string };
}

export interface SahteSecenekleri {
  yanit?: (body: Record<string, unknown>, n: number) => SahteYanit;
  senaryo?: SahteYanit[];
  port?: number;
  /** Parçalar arası bekleme (ms). */
  parcaGecikmeMs?: number;
  /** İlk parçadan önce bekleme (ms). */
  ilkGecikmeMs?: number;
  /** llama.cpp gibi davran: /props, /tokenize, "timings". */
  llama?: boolean;
  /** usage gönderme (tahmin yolunu sınamak için). */
  usageYok?: boolean;
}

export interface SahteSunucu {
  url: string;
  istekler: Record<string, unknown>[];
  kapat(): Promise<void>;
}

const bekle = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

function govde(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (s += c));
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

function json(res: ServerResponse, d: number, b: unknown) {
  res.writeHead(d, { 'content-type': 'application/json' });
  res.end(JSON.stringify(b));
}

/** Metni ~4 karakterlik "token"lara böler. */
function parcala(s: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += 4) out.push(s.slice(i, i + 4));
  return out;
}

export async function sahteModelBaslat(o: SahteSecenekleri = {}): Promise<SahteSunucu> {
  const istekler: Record<string, unknown>[] = [];
  let n = 0;
  const server: Server = createServer(async (req, res) => {
    const yol = (req.url ?? '/').split('?')[0]!;
    try {
      if (req.method === 'GET' && (yol === '/v1/models' || yol === '/models')) return json(res, 200, { object: 'list', data: [{ id: 'sahte', object: 'model', context_length: 65536 }] });
      if (req.method === 'GET' && (yol === '/health' || yol === '/api/health')) return json(res, 200, { status: 'ok' });
      if (o.llama && req.method === 'GET' && yol === '/props') return json(res, 200, { default_generation_settings: { n_ctx: 65536 }, total_slots: 4, build_info: 'sahte', model_path: 'C:/m/sahte.gguf' });
      if (o.llama && req.method === 'POST' && yol === '/tokenize') {
        const b = JSON.parse(await govde(req)) as { content?: string };
        return json(res, 200, { tokens: Array.from({ length: Math.ceil((b.content ?? '').length / 4) }, (_, i) => i) });
      }
      if (req.method !== 'POST' || !/\/chat\/completions$/.test(yol)) return json(res, 404, { error: 'yok' });
      const body = JSON.parse(await govde(req)) as Record<string, unknown>;
      istekler.push(body);
      const k = n++;
      const maks = Number(body.max_tokens ?? 64);
      const y: SahteYanit = o.yanit
        ? o.yanit(body, k)
        : o.senaryo?.length
          ? o.senaryo[Math.min(k, o.senaryo.length - 1)]!
          : { icerik: Array.from({ length: maks }, () => 'kod ').join('') };
      if (y.hata) return json(res, y.hata.durum, { error: { message: y.hata.mesaj } });
      const istem = y.istem ?? Math.ceil(JSON.stringify(body.messages ?? '').length / 4);
      const parcalar = parcala(y.icerik ?? '');
      const dusParca = parcala(y.dusunce ?? '');
      const uretim = y.uretim ?? parcalar.length + dusParca.length + (y.araclar?.length ?? 0);
      const finish = y.araclar?.length ? 'tool_calls' : 'stop';
      const tcs = (y.araclar ?? []).map((a, i) => ({ id: `cagri_${k}_${i}`, type: 'function', function: { name: a.ad, arguments: JSON.stringify(a.argumanlar) } }));
      const t0 = performance.now();
      if (body.stream !== true) {
        await bekle(o.ilkGecikmeMs ?? 0);
        return json(res, 200, {
          id: `sahte-${k}`,
          object: 'chat.completion',
          model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content: y.icerik ?? '', ...(y.dusunce ? { reasoning_content: y.dusunce } : {}), ...(tcs.length ? { tool_calls: tcs } : {}) }, finish_reason: finish }],
          ...(o.usageYok ? {} : { usage: { prompt_tokens: istem, completion_tokens: uretim, total_tokens: istem + uretim } }),
        });
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const yaz = (c: unknown) => res.write(`data: ${JSON.stringify(c)}\n\n`);
      const chunk = (delta: unknown, fr: string | null = null) => ({ id: `sahte-${k}`, object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: fr }] });
      await bekle(o.ilkGecikmeMs ?? 0);
      yaz(chunk({ role: 'assistant', content: '' }));
      const ilk = performance.now();
      for (const p of dusParca) {
        yaz(chunk({ reasoning_content: p }));
        await bekle(o.parcaGecikmeMs ?? 0);
      }
      for (const p of parcalar) {
        yaz(chunk({ content: p }));
        await bekle(o.parcaGecikmeMs ?? 0);
      }
      tcs.forEach((t, i) => yaz(chunk({ tool_calls: [{ index: i, id: t.id, type: 'function', function: { name: t.function.name, arguments: t.function.arguments } }] })));
      const son = performance.now();
      yaz({
        ...chunk({}, finish),
        ...(o.llama
          ? {
              timings: {
                prompt_n: istem,
                prompt_ms: ilk - t0,
                prompt_per_second: istem / Math.max(0.001, (ilk - t0) / 1000),
                predicted_n: uretim,
                predicted_ms: son - ilk,
                predicted_per_second: uretim / Math.max(0.001, (son - ilk) / 1000),
                cache_n: 0,
              },
            }
          : {}),
      });
      if (!o.usageYok) yaz({ id: `sahte-${k}`, object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: istem, completion_tokens: uretim, total_tokens: istem + uretim } });
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err) {
      if (!res.headersSent) json(res, 500, { error: { message: (err as Error).message } });
      else res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(o.port ?? 0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    istekler,
    kapat: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
