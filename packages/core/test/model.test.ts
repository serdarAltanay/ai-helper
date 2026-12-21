// Model istemcisi ve oturum döngüsünün dayanıklılık testleri. Her test kendi küçük sahte sunucusunu açar (port 0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AgentEvent } from '@yonga/protocol';
import { DEFAULT_LOOP_GUARD, gatewayTanisi, ModelError, streamChat, usableContext, type StreamPart } from '../src/model.ts';
import { EFFORT_DEFAULTS, effortRoute } from '../src/effort.ts';
import { AgentSession, DEFAULT_AGENT_CONFIG, type AgentConfig } from '../src/session.ts';

interface Req {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
}

type Handler = (req: Req, res: ServerResponse, n: number) => void | Promise<void>;

async function fakeServer(handler: Handler): Promise<{ url: string; reqs: Req[]; close: () => Promise<void> }> {
  const reqs: Req[] = [];
  let n = 0;
  const srv = createServer((req, res) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (s += c));
    req.on('end', () => {
      const r: Req = { method: req.method ?? 'GET', url: req.url ?? '/', headers: req.headers, body: s ? (JSON.parse(s) as Record<string, unknown>) : {} };
      if (r.url === '/v1/chat/completions') {
        reqs.push(r);
        void handler(r, res, n++);
      } else void handler(r, res, -1);
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    reqs,
    close: () =>
      new Promise((r) => {
        srv.closeAllConnections();
        srv.close(() => r());
      }),
  };
}

const chunk = (delta: Record<string, unknown>, finish: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason: finish }] });
const text = (t: string) => chunk({ content: t });
const finish = (reason: string) => chunk({}, reason);
const usage = (p: number, c: number) => ({ choices: [], usage: { prompt_tokens: p, completion_tokens: c } });
const toolCall = (id: string, name: string, args: string) => chunk({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: args } }] });

function sse(res: ServerResponse, chunks: unknown[], done = true): void {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
  if (done) res.end('data: [DONE]\n\n');
}

async function collect(gen: AsyncGenerator<StreamPart>): Promise<StreamPart[]> {
  const out: StreamPart[] = [];
  for await (const p of gen) out.push(p);
  return out;
}

const fast = { windowMs: 10_000, baseDelayMs: 50, maxDelayMs: 200 };
const deltas = (parts: StreamPart[]) => parts.filter((p) => p.type === 'delta').map((p) => (p as { text: string }).text).join('');

test('akış: ortada kopma → kısmi çıktı atılır, yeniden denenir', async () => {
  const srv = await fakeServer((_r, res, n) => {
    if (n === 0) {
      sse(res, [text('yarım '), text('yanıt')], false);
      setTimeout(() => res.socket?.destroy(), 30);
      return;
    }
    sse(res, [text('tam '), text('yanıt'), finish('stop'), usage(10, 2)]);
  });
  try {
    const parts = await collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast));
    const retry = parts.find((p) => p.type === 'retry');
    assert.ok(retry && retry.type === 'retry' && retry.partial, 'kısmi çıktı atıldı olarak işaretlenir');
    const after = parts.slice(parts.indexOf(retry!) + 1);
    assert.equal(deltas(after), 'tam yanıt');
    assert.equal(srv.reqs.length, 2);
  } finally {
    await srv.close();
  }
});

test('akış: [DONE] ve finish_reason gelmeden kapanan akış kopma sayılır', async () => {
  const srv = await fakeServer((_r, res, n) => {
    if (n === 0) {
      sse(res, [text('a')], false);
      res.end();
      return;
    }
    sse(res, [text('b'), finish('stop')]);
  });
  try {
    const parts = await collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast));
    assert.equal(parts.filter((p) => p.type === 'retry').length, 1);
  } finally {
    await srv.close();
  }
});

test('503 "model atanmamış" yeniden denenmez, ne yapılacağı söylenir', async () => {
  const srv = await fakeServer((_r, res) => {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: '"ajan" profiline atanmış etkin bir model sunucusu yok.', type: 'service_unavailable', code: 'model_atanmamis' } }));
  });
  try {
    await assert.rejects(
      collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast)),
      (e: unknown) => e instanceof ModelError && e.status === 503 && !e.retryable && /modeller-ekle/.test(e.message),
    );
    assert.equal(srv.reqs.length, 1, 'tek istek');
  } finally {
    await srv.close();
  }
});

test('503 sonrası toparlanma; 400 yeniden denenmez', async () => {
  const srv = await fakeServer((r, res, n) => {
    if ((r.body.messages as unknown[]).length === 1) {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'bağlam aşıldı' } }));
      return;
    }
    if (n === 0) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'arka uç yok' } }));
      return;
    }
    sse(res, [text('tamam'), finish('stop')]);
  });
  try {
    const parts = await collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast));
    const retry = parts.find((p) => p.type === 'retry');
    assert.ok(retry && retry.type === 'retry' && !retry.partial);
    assert.match((retry as { reason: string }).reason, /HTTP 503/);
    assert.equal(deltas(parts), 'tamam');

    const before = srv.reqs.length;
    await assert.rejects(
      collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [{ role: 'user', content: 'x' }] }, new AbortController().signal, fast)),
      (e: unknown) => e instanceof ModelError && e.status === 400 && /bağlam aşıldı/.test(e.message),
    );
    assert.equal(srv.reqs.length - before, 1, '4xx tekrar denenmez');
  } finally {
    await srv.close();
  }
});

test('yeniden deneme penceresi dolunca son hata fırlar', async () => {
  const srv = await fakeServer((_r, res) => {
    res.writeHead(502);
    res.end('kötü ağ geçidi');
  });
  try {
    const t0 = Date.now();
    await assert.rejects(
      collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, { windowMs: 800, baseDelayMs: 100, maxDelayMs: 200 })),
      /HTTP 502.*vazgeçildi/,
    );
    assert.ok(Date.now() - t0 < 3000);
    assert.ok(srv.reqs.length >= 3);
  } finally {
    await srv.close();
  }
});

test('403: Gateway iletisi korunur, öneri ve nokta ikilenmez; yeniden denenmez', async () => {
  const srv = await fakeServer((_r, res) => {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Bu bilgisayarın (10.0.0.7) erişim izni yok. IP adresini yöneticiye iletin.', ip: '10.0.0.7' }));
  });
  try {
    await assert.rejects(
      collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast)),
      (e: unknown) =>
        e instanceof ModelError &&
        e.status === 403 &&
        !e.retryable &&
        e.message === 'Gateway erişimi reddetti: Bu bilgisayarın (10.0.0.7) erişim izni yok. IP adresini yöneticiye iletin.',
    );
    assert.equal(srv.reqs.length, 1, 'tek istek');
  } finally {
    await srv.close();
  }
});

test('gatewayTanisi: izin yok, ulaşılamıyor, eski sürüm, geçersiz adres ayrı ayrı söylenir', async () => {
  const srv = await fakeServer((r, res) => {
    if (r.url === '/api/me' && r.headers['x-durum'] !== undefined) return void res.end();
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Bu bilgisayarın (10.0.0.7) erişim izni yok. IP adresini yöneticiye iletin.' }));
  });
  const ok = await fakeServer((_r, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ip":"127.0.0.1","role":"user"}');
  });
  try {
    assert.equal(await gatewayTanisi(srv.url + '/'), 'Gateway erişimi reddetti: Bu bilgisayarın (10.0.0.7) erişim izni yok. IP adresini yöneticiye iletin.');
    assert.match(await gatewayTanisi(ok.url), /yanıt veriyor ama istenen bilgiyi vermedi; sürümü eski olabilir/);
    assert.match(await gatewayTanisi('http://127.0.0.1:9'), /^Gateway'e ulaşılamıyor \(http:\/\/127\.0\.0\.1:9: ECONNREFUSED\)\. Adresi ve portu denetleyin/);
    assert.equal(await gatewayTanisi('sunucu:8780'), 'Geçersiz Gateway adresi: sunucu:8780 (http://sunucu:8780 biçiminde olmalı)');
  } finally {
    await srv.close();
    await ok.close();
  }
});

test('ağ hatası (sunucu yok) yeniden denenebilir hata olarak raporlanır', async () => {
  await assert.rejects(
    collect(streamChat({ server: 'http://127.0.0.1:9', profile: 'ajan' }, { messages: [] }, new AbortController().signal, { windowMs: 300, baseDelayMs: 100 })),
    /Gateway'e ulaşılamadı/,
  );
});

test('yavaş akış: durma zaman aşımı kopma sayılır; zaman aşımı yoksa yavaş yanıt beklenir', async () => {
  const srv = await fakeServer((_r, res, n) => {
    if (n === 0) {
      sse(res, [text('x')], false); // sonra sessizlik
      return;
    }
    // İlk yanıt 1.2 sn gecikir (istem işleme gibi), parçalar arası 300 ms.
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify(text('yavaş '))}\n\n`);
      setTimeout(() => {
        res.write(`data: ${JSON.stringify(text('ama tam'))}\n\n`);
        res.end(`data: ${JSON.stringify(finish('stop'))}\n\ndata: [DONE]\n\n`);
      }, 300);
    }, 1200);
  });
  try {
    const parts = await collect(
      streamChat({ server: srv.url, profile: 'ajan', idleTimeoutMs: 400, firstByteTimeoutMs: 0 }, { messages: [] }, new AbortController().signal, fast),
    );
    const retry = parts.find((p) => p.type === 'retry');
    assert.match((retry as { reason: string }).reason, /akışı durdu/);
    assert.equal(deltas(parts.slice(parts.indexOf(retry!) + 1)), 'yavaş ama tam');
  } finally {
    await srv.close();
  }
});

test('ilk yanıt zaman aşımı: veri gelmezse yeniden denenir', async () => {
  const srv = await fakeServer((_r, res, n) => {
    if (n === 0) return; // hiç yanıt yok
    sse(res, [text('geldi'), finish('stop')]);
  });
  try {
    const parts = await collect(streamChat({ server: srv.url, profile: 'ajan', firstByteTimeoutMs: 300 }, { messages: [] }, new AbortController().signal, fast));
    assert.match((parts.find((p) => p.type === 'retry') as { reason: string }).reason, /ilk yanıtı gecikti/);
    assert.equal(deltas(parts), 'geldi');
  } finally {
    await srv.close();
  }
});

test('kullanıcı durdurması yeniden deneme beklemesini hemen keser', async () => {
  const srv = await fakeServer((_r, res) => {
    res.writeHead(503);
    res.end('{}');
  });
  try {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 300);
    const t0 = Date.now();
    await assert.rejects(collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, ac.signal, { windowMs: 60_000, baseDelayMs: 20_000 })));
    assert.ok(Date.now() - t0 < 2000, 'bekleme iptal edildi');
  } finally {
    await srv.close();
  }
});

test('efor eşlemesi: profil ve başlıklar', () => {
  const p = { normal: 'ajan', hizli: 'hizli', derin: 'derin' };
  assert.deepEqual(effortRoute('hizli', p), { profile: 'hizli', headers: {} });
  assert.deepEqual(effortRoute('normal', p), { profile: 'ajan', headers: {} });
  assert.deepEqual(effortRoute('yuksek', p), { profile: 'ajan', headers: { 'x-yonga-efor': 'yuksek' } });
  assert.deepEqual(effortRoute('derin', p), { profile: 'derin', headers: {} });
  assert.deepEqual(effortRoute('yuksek', { normal: 'kod', hizli: 'h', derin: 'd' }).profile, 'kod', 'profil adları config\'ten');
  assert.ok(EFFORT_DEFAULTS.derin.maxSteps > EFFORT_DEFAULTS.normal.maxSteps && EFFORT_DEFAULTS.normal.maxSteps > EFFORT_DEFAULTS.hizli.maxSteps);
  assert.ok(EFFORT_DEFAULTS.derin.firstByteSec >= 3600, 'derin eforda ilk token dakikalar sürebilir');
  // İstemci, Gateway'in profil zaman aşımlarından (P1 kurulum varsayılanları: başlık / durma sn) önce vazgeçmemeli.
  const gateway = { hizli: [300, 120], normal: [1800, 600], yuksek: [1800, 600], derin: [3600, 1800] } as const;
  for (const [effort, [head, idle]] of Object.entries(gateway)) {
    const d = EFFORT_DEFAULTS[effort as keyof typeof gateway];
    assert.ok(d.firstByteSec > head && d.idleSec > idle, `${effort}: istemci süreleri Gateway'inkinden uzun olmalı`);
  }
});

// ---------------------------------------------------------------- oturum düzeyi

function tmpProject(): string {
  return mkdtempSync(path.join(tmpdir(), 'yonga-model-test-'));
}

function sessionFor(root: string, server: string, extra: Partial<AgentConfig> = {}) {
  const events: AgentEvent[] = [];
  const cfg: AgentConfig = { ...DEFAULT_AGENT_CONFIG, server, retryWindowSec: 10, ...extra };
  const s = AgentSession.create(root, 'otomatik', cfg, { emit: (e) => events.push(e), askPermission: async () => ({ decision: 'hayir' }) });
  const summary = () => {
    const t = [...events].reverse().find((e) => e.t === 'turn_end');
    return t && t.t === 'turn_end' ? t.summary : null;
  };
  return { s, events, summary };
}

test('oturum: efor başlıkları, gerçek bağlam uzunluğu, token toplamı ve kopma kaydı', async () => {
  const root = tmpProject();
  const srv = await fakeServer((r, res, n) => {
    if (r.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'ajan', context_length: 32768 }, { id: 'derin', context_length: 262144 }] }));
      return;
    }
    if (n === 0) {
      sse(res, [text('kopacak')], false);
      setTimeout(() => res.socket?.destroy(), 20);
      return;
    }
    sse(res, [text('bitti'), finish('stop'), usage(1200, 34)]);
  });
  try {
    const { s, events, summary } = sessionFor(root, srv.url, { effort: 'yuksek', extraHeaders: { 'x-yonga-oncelik': 'arka-plan' } });
    await s.send('merhaba');
    const sum = summary()!;
    assert.equal(sum.error, undefined);
    assert.equal(sum.retries, 1);
    assert.equal(sum.steps, 1);
    assert.deepEqual(sum.tokens, { prompt: 1200, completion: 34 });
    assert.equal(sum.effort, 'yuksek');
    assert.equal(sum.context?.limit, usableContext(32768), 'Gateway context_length (payla) kullanılır');
    assert.equal(srv.reqs[1]!.headers['x-yonga-efor'], 'yuksek');
    assert.equal(srv.reqs[1]!.headers['x-yonga-oncelik'], 'arka-plan');
    assert.equal(srv.reqs[1]!.body.model, 'ajan', 'Gateway yuksek profilini tanımıyor (eski sürüm): normal profil + başlık');
    assert.ok(events.some((e) => e.t === 'model_retry' && e.discarded), 'kopma olay günlüğüne yazılır');
    const assistant = events.filter((e) => e.t === 'assistant');
    assert.equal(assistant.length, 1);
    assert.equal(assistant[0]!.t === 'assistant' && assistant[0]!.content, 'bitti', 'kopan denemenin metni atılır');

    // Efor değişince profil ve bağlam değişir; config'te açık bağlam verilirse o kullanılır.
    s.setEffort('derin');
    await s.send('tekrar');
    assert.equal(srv.reqs.at(-1)!.body.model, 'derin');
    assert.equal(srv.reqs.at(-1)!.headers['x-yonga-efor'], undefined);
    assert.equal(summary()!.context?.limit, usableContext(262144));
    const fixed = sessionFor(root, srv.url, { contextTokens: 50_000 });
    await fixed.s.send('üç');
    assert.equal(fixed.summary()!.context?.limit, 50_000);
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('oturum: yüksek efor kendi profiline gider; elle seçilen model x-yonga-model başlığıyla ve kendi bağlamıyla', async () => {
  const root = tmpProject();
  const srv = await fakeServer((r, res) => {
    const json = (v: unknown) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(v));
    };
    if (r.url === '/v1/models') return json({ object: 'list', data: [{ id: 'ajan', context_length: 32768 }, { id: 'yuksek', context_length: 131072 }] });
    if (r.url === '/api/modeller') return json([{ ad: 'yerel-hizli', etiket: 'Qwen3.5-9B', eforlar: ['hizli'], durum: 'up', baglam: 65536 }]);
    sse(res, [text('tamam'), finish('stop')]);
  });
  try {
    const { s, summary } = sessionFor(root, srv.url, { effort: 'yuksek' });
    await s.send('bir');
    assert.equal(srv.reqs[0]!.body.model, 'yuksek', 'Gateway yuksek profilini tanıyor');
    assert.equal(srv.reqs[0]!.headers['x-yonga-efor'], 'yuksek');
    assert.equal(srv.reqs[0]!.headers['x-yonga-model'], undefined);
    assert.equal(summary()!.context?.limit, usableContext(131072));
    s.setModel('yerel-hizli');
    assert.equal(s.info().model, 'yerel-hizli');
    await s.send('iki');
    assert.equal(srv.reqs[1]!.headers['x-yonga-model'], 'yerel-hizli');
    assert.equal(summary()!.context?.limit, usableContext(65536), 'seçilen modelin bağlamı');
    s.setModel('otomatik');
    assert.equal(s.info().model, null);
    await s.send('üç');
    assert.equal(srv.reqs[2]!.headers['x-yonga-model'], undefined);
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("oturum: finish_reason length — yarım araç argümanı çalıştırılmaz, model bilgilendirilir; kesik metinde devam istenir", async () => {
  const root = tmpProject();
  const srv = await fakeServer((r, res, n) => {
    if (r.url === '/v1/models') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (n === 0) return sse(res, [toolCall('c1', 'write_file', '{"path":"a.c","content":"int ma'), finish('length')]);
    if (n === 1) return sse(res, [text('Kesik bir metin'), finish('length')]);
    sse(res, [text(' ve devamı.'), finish('stop')]);
  });
  try {
    const { s, events, summary } = sessionFor(root, srv.url);
    await s.send('a.c yaz');
    assert.equal(existsSync(path.join(root, 'a.c')), false, 'yarım argümanla dosya yazılmadı');
    const tr = events.find((e) => e.t === 'tool_result');
    assert.ok(tr && tr.t === 'tool_result' && !tr.ok && /üretim sınırına/.test(tr.output));
    const second = srv.reqs[1]!.body.messages as { role: string; content: string; tool_calls?: { function: { arguments: string } }[] }[];
    const asst = second.find((m) => m.role === 'assistant')!;
    assert.equal(asst.tool_calls![0]!.function.arguments, '{}', 'yarım JSON geçmişe girmez');
    assert.ok(second.some((m) => m.role === 'tool' && /üretim sınırına/.test(m.content)));
    const third = srv.reqs[2]!.body.messages as { role: string; content: string }[];
    assert.match(third.at(-1)!.content, /Kaldığın yerden kısaca devam et/);
    assert.ok(events.some((e) => e.t === 'steer'));
    assert.equal(summary()!.steps, 3);
    assert.equal(summary()!.context?.limit, 131_072, "Gateway bağlam bildirmezse eski varsayılan");

    // Yeniden yüklenen oturum aynı geçmişi kurar (steer dahil).
    const again = AgentSession.load(root, s.id, { ...DEFAULT_AGENT_CONFIG, server: srv.url }, { emit: () => {}, askPermission: async () => ({ decision: 'hayir' }) });
    assert.equal(again.turn, 1);
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('oturum: gözetimsiz kipte tehlikeli komut sorulmadan reddedilir ve nedeni modele bildirilir; adım sınırı işaretlenir', async () => {
  const root = tmpProject();
  let asked = 0;
  const srv = await fakeServer((r, res, n) => {
    if (r.url === '/v1/models') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (n === 0) return sse(res, [toolCall('k1', 'run_command', JSON.stringify({ command: 'Remove-Item -Recurse -Force build' })), finish('tool_calls')]);
    sse(res, [toolCall(`k${n + 1}`, 'list_dir', '{"path":"."}'), finish('tool_calls')]);
  });
  try {
    const events: AgentEvent[] = [];
    const cfg: AgentConfig = { ...DEFAULT_AGENT_CONFIG, server: srv.url, unattended: true, maxSteps: 3 };
    const s = AgentSession.create(root, 'otomatik', cfg, {
      emit: (e) => events.push(e),
      askPermission: async () => {
        asked++;
        return { decision: 'evet' };
      },
    });
    await s.send('build klasörünü temizle');
    assert.equal(asked, 0, 'kullanıcıya sorulmaz');
    const tr = events.find((e) => e.t === 'tool_result' && e.id === 'k1');
    assert.ok(tr && tr.t === 'tool_result' && tr.denied && /arka plan işi/i.test(tr.output) && /silme/.test(tr.output));
    const second = srv.reqs[1]!.body.messages as { role: string; content: string }[];
    assert.ok(second.some((m) => m.role === 'tool' && /reddedildi/.test(m.content)), 'neden modele iletilir');
    const end = events.find((e) => e.t === 'turn_end');
    assert.ok(end && end.t === 'turn_end' && end.summary.stepLimit && end.summary.steps === 3);
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- tekrar döngüsü koruması

const LOOP_UNIT = '`tests[i]` yerine ';
/** Modelin döngüye girdiği akış: kısa bir giriş, sonra aynı ifade yüzlerce kez (içerik ya da düşünme). */
const loopChunks = (channel: 'content' | 'reasoning' = 'content', intro = 'Önce testlere bakıyorum. ') => [
  chunk({ [channel === 'content' ? 'content' : 'reasoning_content']: intro }),
  ...Array.from({ length: 250 }, () => chunk({ [channel === 'content' ? 'content' : 'reasoning_content']: LOOP_UNIT })),
  finish('length'),
];

test('döngü: içerik tekrara girince deneme kesilir, tekrar cezasıyla yeniden istenir', async () => {
  const srv = await fakeServer((_r, res, n) => {
    if (n === 0) return sse(res, loopChunks());
    sse(res, [text('tamam'), finish('stop')]);
  });
  try {
    const parts = await collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast, DEFAULT_LOOP_GUARD));
    const retry = parts.find((p) => p.type === 'retry');
    assert.ok(retry && retry.type === 'retry' && retry.partial && retry.waitMs === 0);
    assert.match(retry.reason, /tekrar eden bir döngüye girdi/);
    assert.equal(deltas(parts.slice(parts.indexOf(retry) + 1)), 'tamam');
    assert.ok(deltas(parts.slice(0, parts.indexOf(retry))).length < 2500, 'döngü akışın sonuna kadar okunmaz');
    assert.equal(srv.reqs.length, 2);
    assert.equal(srv.reqs[0]!.body.presence_penalty, undefined, 'ilk istek varsayılan örneklemeyle');
    assert.equal(srv.reqs[1]!.body.presence_penalty, 1.5);
    assert.equal(parts.some((p) => p.type === 'loop'), false);
  } finally {
    await srv.close();
  }
});

test('döngü: yeniden denemelerde de sürerse akış loop parçasıyla biter; koruma yoksa dokunulmaz', async () => {
  const srv = await fakeServer((_r, res) => sse(res, loopChunks('reasoning')));
  try {
    const parts = await collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast, DEFAULT_LOOP_GUARD));
    assert.equal(parts.filter((p) => p.type === 'retry').length, 2);
    assert.equal(srv.reqs.length, 3);
    assert.equal(srv.reqs[2]!.body.dry_multiplier, 0.8, 'ikinci yeniden denemede DRY de eklenir');
    const loop = parts.at(-1)!;
    assert.ok(loop.type === 'loop' && loop.channel === 'reasoning' && loop.period === LOOP_UNIT.length);
    const lastAttempt = parts.slice(parts.findLastIndex((p) => p.type === 'retry') + 1);
    const reasoning = lastAttempt.filter((p) => p.type === 'reasoning').map((p) => (p as { text: string }).text).join('');
    assert.equal(reasoning.slice(0, loop.keep).split('`tests[i]` yerine').length - 1, 1, 'kesilen metinde tek tekrar kalır');

    const plain = await collect(streamChat({ server: srv.url, profile: 'ajan' }, { messages: [] }, new AbortController().signal, fast));
    assert.equal(plain.some((p) => p.type === 'retry' || p.type === 'loop'), false);
    assert.ok(plain.some((p) => p.type === 'finish'));
  } finally {
    await srv.close();
  }
});

test('oturum: döngüde kalan yanıt kesilir, modelden yinelemeden devam etmesi istenir; çıkamazsa tur hata ile biter', async () => {
  const root = tmpProject();
  let mode: 'bir-kez' | 'hep' = 'bir-kez';
  const srv = await fakeServer((r, res, n) => {
    if (r.url === '/v1/models') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (mode === 'hep' || n < 3) return sse(res, loopChunks());
    sse(res, [text('Düzeltildi.'), finish('stop')]);
  });
  try {
    const { s, events, summary } = sessionFor(root, srv.url);
    await s.send('testleri düzelt');
    const sum = summary()!;
    assert.equal(sum.error, undefined);
    assert.equal(sum.retries, 2, 'iki döngü yeniden denemesi');
    assert.equal(sum.steps, 2);
    assert.equal(srv.reqs.length, 4);
    assert.equal(srv.reqs[1]!.body.presence_penalty, 1.5);
    assert.equal(srv.reqs[2]!.body.dry_multiplier, 0.8);
    assert.equal(srv.reqs[3]!.body.presence_penalty, undefined, 'devam isteği varsayılan örneklemeyle');
    assert.ok(events.some((e) => e.t === 'model_retry' && /döngüye girdi/.test(e.reason)));
    assert.ok(events.some((e) => e.t === 'notice' && /tekrar döngüsünden çıkamadı/.test(e.text)));
    const first = events.find((e) => e.t === 'assistant');
    assert.ok(first && first.t === 'assistant');
    assert.ok(first.content.startsWith('Önce testlere bakıyorum.'));
    assert.equal(first.content.split('`tests[i]` yerine').length - 1, 1, 'geçmişe tekrarlanan kısım girmez');
    const last = srv.reqs[3]!.body.messages as { role: string; content: string }[];
    assert.match(last.at(-1)!.content, /Aynı cümleleri yineleme/);

    // Hiç çıkamazsa: iki kez devam istenir, sonra tur hata ile biter (arka plan işi de "hata" ile durur).
    mode = 'hep';
    const before = srv.reqs.length;
    await s.send('tekrar dene');
    const fail = summary()!;
    assert.match(fail.error ?? '', /döngüden çıkamadı/);
    assert.equal(srv.reqs.length - before, 9, 'üç model çağrısı × (1 + 2 yeniden deneme)');
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});
