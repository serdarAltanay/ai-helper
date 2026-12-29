// ajan komutunun uçtan uca testleri: --json biçimi (yonga-olcum sözleşmesi), arka plan işleri, inceleme.
// Her test kendi sahte model sunucusunu (port 0) ve geçici YONGA_HOME'u kullanır; gerçek ~/.yonga'a dokunulmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JobState } from '@yonga/protocol';
import { collectFindings } from '../src/incele.ts';

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));

interface Msg {
  role: string;
  content: string | null;
}
interface Req {
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: { model?: string; messages?: Msg[]; tools?: { function: { name: string } }[] };
}
type Reply = (req: Req, res: ServerResponse) => void;

async function fakeModel(reply: Reply) {
  const reqs: Req[] = [];
  const holder = { reply };
  const srv = createServer((req, res) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (s += c));
    req.on('end', () => {
      const r: Req = { url: req.url ?? '/', headers: req.headers, body: s ? JSON.parse(s) : {} };
      if (r.url === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end('{"ok":true}');
      }
      if (r.url === '/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ object: 'list', data: [{ id: 'ajan', context_length: 16384 }, { id: 'derin', context_length: 65536 }] }));
      }
      reqs.push(r);
      holder.reply(r, res);
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(srv.address() as { port: number }).port}`,
    reqs,
    set: (f: Reply) => (holder.reply = f),
    close: () =>
      new Promise<void>((r) => {
        srv.closeAllConnections();
        srv.close(() => r());
      }),
  };
}

function sse(res: ServerResponse, parts: { text?: string; tool?: { name: string; args: unknown }; usage?: [number, number] }, finishReason?: string) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const w = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  if (parts.text) w({ choices: [{ index: 0, delta: { content: parts.text } }] });
  if (parts.tool) {
    w({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `c${Date.now()}${Math.random().toString(16).slice(2, 6)}`, type: 'function', function: { name: parts.tool.name, arguments: JSON.stringify(parts.tool.args) } }] } }] });
  }
  w({ choices: [{ index: 0, delta: {}, finish_reason: finishReason ?? (parts.tool ? 'tool_calls' : 'stop') }] });
  if (parts.usage) w({ choices: [], usage: { prompt_tokens: parts.usage[0], completion_tokens: parts.usage[1] } });
  res.end('data: [DONE]\n\n');
}

/** Son kullanıcı mesajından sonraki araç sonucu sayısı (= bu turdaki adım). */
const stepOf = (r: Req) => {
  const m = r.body.messages ?? [];
  const last = m.map((x) => x.role).lastIndexOf('user');
  return m.slice(last + 1).filter((x) => x.role === 'tool').length;
};
const lastUser = (r: Req) => [...(r.body.messages ?? [])].reverse().find((m) => m.role === 'user')?.content ?? '';

function setup(config: Record<string, unknown> = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'yonga-cli-test-'));
  const home = path.join(base, 'home');
  const proj = path.join(base, 'proje');
  mkdirSync(home);
  mkdirSync(proj);
  writeFileSync(path.join(proj, 'main.c'), 'int main(void) { return 0; }\n');
  writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
  return { base, home, proj };
}

function run(args: string[], cwd: string, env: Record<string, string>, timeoutMs = 60_000): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [MAIN, ...args], { cwd, env: { ...process.env, NO_COLOR: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d: Buffer) => (out += d.toString()));
    p.stderr.on('data', (d: Buffer) => (err += d.toString()));
    const t = setTimeout(() => {
      p.kill();
      reject(new Error(`zaman aşımı: ${args.join(' ')}\n${out}\n${err}`));
    }, timeoutMs);
    p.on('close', (code) => {
      clearTimeout(t);
      resolve({ code, out, err });
    });
  });
}

function readState(proj: string, id: string): JobState {
  return JSON.parse(readFileSync(path.join(proj, '.yonga', 'isler', id, 'durum.json'), 'utf8')) as JobState;
}

async function waitFor<T>(fn: () => T | null | undefined | false | Promise<T | null>, timeoutMs: number, what: string): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* dosya henüz yok */
    }
    if (Date.now() > until) throw new Error(`beklenen olmadı: ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

const killQuiet = (pid: number | null | undefined) => {
  if (!pid) return;
  try {
    process.kill(pid);
  } catch {
    /* zaten yok */
  }
};

test('--json: satır başına JSON olay, son satır sözleşmedeki özet; çıkış kodu', async () => {
  const srv = await fakeModel((r, res) => {
    // Kod dışı dosya: C/C++ dosyası yazılsaydı tur sonu derleme denetimi modeli bir kez daha çağırırdı (verify.test.ts).
    if (stepOf(r) === 0) return sse(res, { tool: { name: 'write_file', args: { path: 'notlar.md', content: 'not\n' } }, usage: [100, 7] });
    sse(res, { text: 'Tamam, notlar.md yazıldı.', usage: [140, 9] });
  });
  const { base, home, proj } = setup();
  try {
    const env = { YONGA_HOME: home, YONGA_SUNUCU: srv.url };
    const r = await run(['yeni dosya yaz', '--json', '--mod', 'otomatik', '--efor', 'hizli'], proj, env);
    assert.equal(r.code, 0, r.err);
    const lines = r.out.trim().split('\n');
    const parsed = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.ok(parsed.slice(0, -1).every((e) => typeof e.t === 'string'), 'olay satırları AgentEvent');
    assert.ok(!parsed.some((e) => e.t === 'delta' || e.t === 'reasoning'), 'akış parçaları yazılmaz');
    const last = parsed.at(-1)!;
    assert.deepEqual(Object.keys(last), ['tur', 'basari', 'adim', 'token', 'sureMs', 'degisenDosyalar', 'oturum']);
    assert.equal(last.tur, 'ozet');
    assert.equal(last.basari, true);
    assert.equal(last.adim, 2);
    assert.deepEqual(last.token, { istem: 240, uretim: 16 });
    assert.deepEqual(last.degisenDosyalar, ['notlar.md']);
    assert.match(String(last.oturum), /^\d{8}-\d{6}-[0-9a-f]{6}$/);
    assert.equal(typeof last.sureMs, 'number');
    assert.equal(srv.reqs[0]!.body.model, 'hizli', '--efor hizli → hizli profili');

    // Model hatası: basari false, hata alanı, çıkış kodu 1.
    srv.set((_r, res) => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'istem çok uzun' } }));
    });
    const bad = await run(['bir şey yap', '--json', '--mod', 'otomatik'], proj, env);
    assert.equal(bad.code, 1);
    const sum = JSON.parse(bad.out.trim().split('\n').at(-1)!) as Record<string, unknown>;
    assert.equal(sum.basari, false);
    assert.match(String(sum.hata), /istem çok uzun/);

    // Kullanım hatası da özet satırıyla biter; çıkış kodu 2.
    const usage = await run(['bir şey yap', '--json', '--efor', 'yanlis'], proj, env);
    assert.equal(usage.code, 2);
    const u = JSON.parse(usage.out.trim().split('\n').at(-1)!) as Record<string, unknown>;
    assert.equal(u.tur, 'ozet');
    assert.equal(u.basari, false);
    assert.match(String(u.hata), /--efor/);
  } finally {
    await srv.close();
    rmSync(base, { recursive: true, force: true });
  }
});

test('yonga is: ayrık süreç, durum dosyası, adım sınırında otomatik devam, rapor', async () => {
  const srv = await fakeModel((r, res) => {
    if (/Otomatik devam/.test(lastUser(r)) && stepOf(r) === 0) return sse(res, { text: 'İş tamamlandı. Rapor: main.c incelendi.', usage: [50, 10] });
    sse(res, { tool: { name: 'list_dir', args: { path: '.' } }, usage: [40, 5] });
  });
  const { base, home, proj } = setup({ maksAdim: 2 });
  let pid: number | null = null;
  try {
    // Gateway adresi ortamdan değil --sunucu ile: ayrık iş sürecine durum dosyasıyla taşınmalı
    const env = { YONGA_HOME: home, YONGA_SUNUCU: '' };
    writeFileSync(path.join(base, 'istek.txt'), 'proje disindaki gereksinim\n');
    const r = await run(['is', 'baslat', 'projeyi incele', '--ek', '../istek.txt', '--efor', 'derin', '--sure', '1sa', '--sunucu', srv.url, '--json'], proj, env);
    assert.equal(r.code, 0, r.err);
    const started = JSON.parse(r.out) as JobState;
    pid = started.pid;
    const dir = path.join(proj, '.yonga', 'isler', started.id);
    assert.ok(existsSync(path.join(dir, 'durum.json')));
    assert.deepEqual(started.ekler, [`.yonga/isler/${started.id}/ekler/istek.txt`]);
    const st = await waitFor(() => {
      const s = readState(proj, started.id);
      return s.durum === 'bitti' || s.durum === 'hata' ? s : null;
    }, 45_000, 'iş bitmeli');
    assert.equal(st.durum, 'bitti', st.hata ?? '');
    assert.ok(st.devam >= 1, 'adım sınırında kendiliğinden devam etti');
    assert.equal(st.tur, 2);
    assert.equal(st.adim, 3);
    assert.deepEqual(st.token, { istem: 130, uretim: 20 });
    assert.equal(st.efor, 'derin');
    assert.equal(st.mod, 'otomatik');
    assert.equal(st.sunucu, srv.url);
    assert.ok(st.oturum);
    assert.equal(st.pid, null);
    assert.ok(srv.reqs.every((q) => q.headers['x-yonga-oncelik'] === 'arka-plan'), 'arka plan önceliği');
    assert.ok(srv.reqs.every((q) => q.body.model === 'derin'));
    assert.match(JSON.stringify(srv.reqs[0]!.body), /proje disindaki gereksinim/, 'ek içeriği modele verildi');
    const rapor = readFileSync(path.join(dir, 'rapor.md'), 'utf8');
    assert.match(rapor, /# İş raporu/);
    assert.match(rapor, /İş tamamlandı/);
    const gunluk = readFileSync(path.join(dir, 'gunluk.txt'), 'utf8');
    assert.match(gunluk, /Adım sınırı: iş kendiliğinden sürüyor/);

    const liste = await run(['is', 'liste', '--json'], proj, env);
    assert.equal((JSON.parse(liste.out) as JobState[])[0]!.id, started.id);
  } finally {
    killQuiet(pid);
    await srv.close();
    rmSync(base, { recursive: true, force: true });
  }
});

test('yonga is: çöken iş "kesildi" görünür, yonga is devam aynı oturumdan sürdürür; durdur düzgün durdurur', async () => {
  let hang = true;
  const srv = await fakeModel((r, res) => {
    if (hang) return; // yanıt yok: model uzun düşünüyor
    if (/yeniden başlatıldı/.test(lastUser(r))) return sse(res, { text: 'Kaldığım yerden tamamladım.' });
    sse(res, { text: 'tamam' });
  });
  const { base, home, proj } = setup();
  const pids: (number | null)[] = [];
  try {
    const env = { YONGA_HOME: home, YONGA_SUNUCU: srv.url };
    const r = await run(['is', 'baslat', 'uzun iş', '--json'], proj, env);
    assert.equal(r.code, 0, r.err);
    const id = (JSON.parse(r.out) as JobState).id;
    const running = await waitFor(() => {
      const s = readState(proj, id);
      return s.durum === 'calisiyor' && srv.reqs.length > 0 ? s : null;
    }, 30_000, 'iş çalışmalı');
    pids.push(running.pid);
    killQuiet(running.pid); // çökme
    const durum = await waitFor(async () => {
      const d = await run(['is', 'durum', id, '--json'], proj, env);
      const s = JSON.parse(d.out) as JobState;
      return s.durum === 'kesildi' ? s : null;
    }, 20_000, 'kesildi görünmeli');
    assert.match(String(durum.hata), /beklenmedik/);

    hang = false;
    const dv = await run(['is', 'devam', id.slice(-6)], proj, env);
    assert.equal(dv.code, 0, dv.err + dv.out);
    const done = await waitFor(() => {
      const s = readState(proj, id);
      return s.durum === 'bitti' || s.durum === 'hata' ? s : null;
    }, 40_000, 'devam eden iş bitmeli');
    pids.push(done.pid);
    assert.equal(done.durum, 'bitti', done.hata ?? '');
    assert.equal(done.yenidenBaslatma, 1);
    assert.equal(done.oturum, running.oturum, 'aynı oturum');
    assert.match(readFileSync(path.join(proj, '.yonga', 'isler', id, 'rapor.md'), 'utf8'), /Kaldığım yerden tamamladım/);

    // durdur: yanıt bekleyen iş işaret dosyasıyla düzgünce durur.
    hang = true;
    const r2 = await run(['is', 'baslat', 'durdurulacak iş', '--json'], proj, env);
    const id2 = (JSON.parse(r2.out) as JobState).id;
    const s2 = await waitFor(() => {
      const s = readState(proj, id2);
      return s.durum === 'calisiyor' ? s : null;
    }, 30_000, 'ikinci iş çalışmalı');
    pids.push(s2.pid);
    const st = await run(['is', 'durdur', id2], proj, env);
    assert.equal(st.code, 0, st.err);
    const stopped = readState(proj, id2);
    assert.equal(stopped.durum, 'durduruldu');
    assert.ok(existsSync(path.join(proj, '.yonga', 'isler', id2, 'rapor.md')));
  } finally {
    for (const p of pids) killQuiet(p);
    await srv.close();
    rmSync(base, { recursive: true, force: true });
  }
});

test('yonga incele: report_finding bulguları --json ile; dosya değiştirilmez', async () => {
  const srv = await fakeModel((r, res) => {
    const tools = (r.body.tools ?? []).map((t) => t.function.name);
    assert.ok(tools.includes('report_finding') && !tools.includes('write_file') && !tools.includes('edit_file'), 'salt okunur araçlar + bulgu aracı');
    const step = stepOf(r);
    if (step === 0) return sse(res, { tool: { name: 'read_file', args: { path: 'main.c' } } });
    if (step === 1) {
      return sse(res, {
        tool: { name: 'report_finding', args: { dosya: 'main.c', satir: 1, onem: 'yüksek', tur: 'taşma', aciklama: 'Örnek bulgu', oneri: 'sınır denetimi ekle' } },
      });
    }
    if (step === 2) return sse(res, { tool: { name: 'report_finding', args: { dosya: 'main.c', satir: 0, onem: 'orta', tur: 'ub', aciklama: 'geçersiz satır' } } });
    sse(res, { text: '1 bulgu.', usage: [300, 20] });
  });
  const { base, home, proj } = setup();
  try {
    const before = readFileSync(path.join(proj, 'main.c'), 'utf8');
    const r = await run(['incele', 'main.c', '--json', '--profil', 'ikinci-goz'], proj, { YONGA_HOME: home, YONGA_SUNUCU: srv.url });
    assert.equal(r.code, 0, r.err);
    const out = JSON.parse(r.out.trim()) as { tur: string; basari: boolean; bulgular: Record<string, unknown>[]; profil: string; ozet: string };
    assert.equal(out.tur, 'inceleme');
    assert.equal(out.basari, true);
    assert.equal(out.profil, 'ikinci-goz');
    assert.ok(srv.reqs.every((q) => q.body.model === 'ikinci-goz'), '--profil ile farklı model');
    assert.deepEqual(out.bulgular, [{ dosya: 'main.c', satir: 1, onem: 'yuksek', tur: 'tasma', aciklama: 'Örnek bulgu', oneri: 'sınır denetimi ekle' }]);
    assert.equal(out.ozet, '1 bulgu.');
    assert.equal(readFileSync(path.join(proj, 'main.c'), 'utf8'), before);
  } finally {
    await srv.close();
    rmSync(base, { recursive: true, force: true });
  }
});

test('incele: araç çağrısı yoksa son yanıttaki JSON bloğu bulgu olarak okunur', () => {
  const f = collectFindings([
    {
      t: 'assistant',
      turn: 1,
      content: 'Bulgular:\n```json\n{"bulgular":[{"dosya":"a.c","satir":3,"onem":"kritik","tur":"register","aciklama":"W1C bayrağında RMW"}]}\n```',
      reasoning: '',
      toolCalls: [],
      backend: null,
    },
  ]);
  assert.deepEqual(f, [{ dosya: 'a.c', satir: 3, onem: 'kritik', tur: 'register', aciklama: 'W1C bayrağında RMW' }]);
});
