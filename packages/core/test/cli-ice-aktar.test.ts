// Ayar dosyasından model kaynağı çıkarma ve OpenAI uyumlu hizmete doğrudan bağlanma. Gerçek hizmete çıkılmaz: sahte
// hizmet bu bilgisayarda açılan küçük bir HTTP sunucusudur.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AgentEvent } from '@yonga/protocol';
import { hizmetDurumu, hizmetModelleri } from '../src/cli-hizmet.ts';
import { iceAktarmaOku } from '../src/cli-ice-aktar.ts';
import { cliKaydi, cliKaynagi, cliModelleri, cliYaz, streamCli, type CliKaynagi } from '../src/cli-model.ts';
import type { StreamPart } from '../src/model.ts';
import { AgentSession, DEFAULT_AGENT_CONFIG } from '../src/session.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'yonga-ice-'));
const oku = (metin: unknown, ek: { ad: string; metin: string }[] = [], env: NodeJS.ProcessEnv = {}) =>
  iceAktarmaOku([{ ad: 'opencode.json', metin: typeof metin === 'string' ? metin : JSON.stringify(metin) }, ...ek], { ev: dir, env });

interface Istek {
  yol: string;
  yetki: string | undefined;
  basliklar: IncomingMessage['headers'];
  govde: { model?: string; messages?: { role: string; content: unknown; reasoning_content?: string }[]; tools?: unknown[]; [k: string]: unknown };
}
const istekler: Istek[] = [];
let yanitla: (i: Istek, res: import('node:http').ServerResponse) => void = () => {};
let sunucu: Server;
let adres = '';
before(async () => {
  sunucu = createServer((req, res) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => {
      const i: Istek = { yol: req.url!, yetki: req.headers.authorization, basliklar: req.headers, govde: s ? JSON.parse(s) : {} };
      istekler.push(i);
      yanitla(i, res);
    });
  });
  await new Promise<void>((r) => sunucu.listen(0, '127.0.0.1', r));
  adres = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}/v1`;
});
after(() => {
  sunucu.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
const sse = (res: import('node:http').ServerResponse, ...parcalar: unknown[]) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const p of parcalar) res.write(`data: ${JSON.stringify(p)}\n\n`);
  res.end('data: [DONE]\n\n');
};
const metin = (s: string, bitis: string | null = null) => ({ choices: [{ delta: { content: s }, finish_reason: bitis }] });
const hizmet = (o: Partial<CliKaynagi> = {}) => cliKaydi({ ad: 'deneme', tur: 'hizmet', etiket: 'Deneme AI', etkin: true, adres, modeller: ['m1'], apiAnahtari: 'gizli-anahtar-1', ...o });
async function topla(k: CliKaynagi, model: string | null = 'm1'): Promise<StreamPart[]> {
  const out: StreamPart[] = [];
  for await (const p of streamCli({ kaynak: k, model, messages: [{ role: 'user', content: 'merhaba' }], dir }, new AbortController().signal)) out.push(p);
  return out;
}

test('opencode.json: yaygın biçim; yorum, sondaki virgül, seçili model, sınırlar, seçenekler', () => {
  const i = oku(`\uFEFF{
    // ekip ayarı
    "$schema": "https://opencode.ai/config.json",
    "model": "acme/kod-buyuk",
    "provider": {
      "acme": {
        "npm": "@ai-sdk/openai-compatible",
        "name": "Acme AI",
        "options": { "baseURL": "https://ai.acme.example/v1/", "apiKey": "sk-acme//1", "headers": { "X-Ekip": "gömülü", }, },
        "models": {
          "kod-kucuk": { "name": "Kod Küçük" }, /* hızlı */
          "kod-buyuk": { "name": "Kod Büyük", "limit": { "context": 128000, "output": 16000 }, "options": { "reasoningEffort": "high", "store": false }, "interleaved": { "field": "reasoning_content" } },
        },
      },
    },
    "mcp": { "x": { "type": "local", "command": ["x"] } },
  }`);
  const [a] = i.kaynaklar;
  assert.equal(i.kaynaklar.length, 1);
  assert.equal(a!.engel, null);
  assert.equal(a!.anahtar, 'dosyada');
  const k = a!.kayit;
  assert.deepEqual([k.ad, k.tur, k.etiket, k.adres, k.apiAnahtari, k.etkin], ['acme', 'hizmet', 'Acme AI', 'https://ai.acme.example/v1', 'sk-acme//1', true]);
  assert.deepEqual(k.modeller, ['kod-buyuk', 'kod-kucuk'], 'dosyada seçili model başta');
  assert.deepEqual(k.modelBilgisi['kod-buyuk'], { etiket: 'Kod Büyük', baglam: 128000, cikti: 16000, dusunceGeri: true, govde: { reasoning_effort: 'high' } });
  assert.deepEqual(k.basliklar, { 'X-Ekip': 'gömülü' });
  assert.match(i.uyarilar[0]!, /mcp/);
  assert.deepEqual(i.opencode!.modeller, ['acme/kod-buyuk', 'acme/kod-kucuk']);
  assert.match(i.opencode!.metin, /\/\/ ekip ayarı/, 'olduğu gibi kullanımda dosya değişmez');
  cliYaz(dir, [k]);
  assert.deepEqual(cliModelleri(dir).map((m) => [m.ad, m.etiket]), [['cli:acme/kod-buyuk', 'Acme AI · Kod Büyük'], ['cli:acme/kod-kucuk', 'Acme AI · Kod Küçük']]);
  assert.equal(cliKaynagi(dir, 'cli:acme/kod-buyuk').kaynak.baglam, 112000, 'yanıta ayrılan yer bağlamdan düşülür');
});

test('opencode.json: yeni biçim, yalnızca parça, tek sağlayıcı ve hazır CLI ile aynı ad', () => {
  const yeni = oku({ model: { providerID: 'özel.ai', model: 'b' }, providers: { 'özel.ai': { package: '@opencode/ai/providers/openai-compatible', settings: { baseURL: 'http://127.0.0.1:9/v1', apiKey: 'k1' }, models: { a: { modelID: 'uzun/a b', disabled: true }, b: { modelID: 'satıcı b', name: 'B', limit: { context: 64000 } } } } } });
  assert.equal(yeni.kaynaklar[0]!.kayit.ad, 'ozel-ai');
  assert.deepEqual(yeni.kaynaklar[0]!.kayit.modeller, ['b']);
  assert.equal(yeni.kaynaklar[0]!.kayit.modelBilgisi.b!.kimlik, 'satıcı b');
  const govde = { npm: '@ai-sdk/openai-compatible', options: { baseURL: 'http://localhost:11434/v1' }, models: { 'qwen:7b': {} } };
  const parca = oku(`"provider": ${JSON.stringify({ ollama: govde })},`);
  assert.equal(parca.kaynaklar[0]!.kayit.ad, 'ollama-hizmet', 'hazır Ollama kaydının yerine geçmez');
  assert.equal(parca.kaynaklar[0]!.anahtar, 'yok');
  assert.equal(JSON.parse(parca.opencode!.metin).provider.ollama.npm, '@ai-sdk/openai-compatible');
  assert.equal(oku({ ...govde, name: 'Tek' }).kaynaklar[0]!.kayit.ad, 'tek');
  assert.equal(oku({ bir: govde, iki: govde }).kaynaklar.length, 2);
});

test('anahtar: ortam değişkeni, dosya, auth.json, sağlayıcının env listesi, başlık', () => {
  const p = (options: object, ek: object = {}) => ({ provider: { acme: { npm: '@ai-sdk/openai-compatible', options: { baseURL: 'https://a.example/v1', ...options }, models: { m: {} }, ...ek } } });
  const bak = (i: ReturnType<typeof oku>) => [i.kaynaklar[0]!.anahtar, i.kaynaklar[0]!.kayit.apiAnahtari, i.kaynaklar[0]!.kayit.apiAnahtariDegiskeni];
  assert.deepEqual(bak(oku(p({ apiKey: '{env:ACME_KEY}' }), [], { ACME_KEY: 'x' })), ['ortam', '', 'ACME_KEY'], 'değişkenin değeri kopyalanmaz');
  assert.deepEqual(bak(oku(p({ apiKey: '{env:ACME_KEY}' }))), ['eksik', '', 'ACME_KEY']);
  writeFileSync(path.join(dir, 'anahtar.txt'), 'dosyadaki\r\n');
  assert.deepEqual(bak(oku(p({ apiKey: '{file:~/anahtar.txt}' }))), ['dosyada', 'dosyadaki', '']);
  assert.deepEqual(bak(oku(p({ apiKey: '{file:./gizli.key}' }), [{ ad: 'gizli.key', metin: 'birlikte\n' }])), ['dosyada', 'birlikte', '']);
  const yok = oku(p({ apiKey: '{file:./gizli.key}' }));
  assert.equal(yok.kaynaklar[0]!.anahtar, 'eksik');
  assert.match(yok.kaynaklar[0]!.uyarilar[0]!, /gizli\.key/);
  const auth = { ad: 'auth.json', metin: JSON.stringify({ acme: { type: 'api', key: 'auth-anahtari' }, baska: { type: 'oauth', access: 'z' } }) };
  assert.deepEqual(bak(oku(p({}), [auth])), ['dosyada', 'auth-anahtari', '']);
  assert.deepEqual(bak(oku(p({}, { env: ['ACME_KEY'] }))), ['eksik', '', 'ACME_KEY']);
  assert.equal(oku(p({ headers: { Authorization: 'Bearer {env:ACME_KEY}' } }), [], { ACME_KEY: 'x' }).kaynaklar[0]!.kayit.basliklar.Authorization, 'Bearer {env:ACME_KEY}');
  assert.throws(() => iceAktarmaOku([auth]), /opencode\.json/);
});

test('bağlanılamayan ve tanınmayan dosyalar nedenini söyler', () => {
  const anthropic = oku({ provider: { a: { npm: '@ai-sdk/anthropic', options: { baseURL: 'https://a.example' }, models: { m: {} } } } });
  assert.match(anthropic.kaynaklar[0]!.engel!, /anthropic/);
  assert.equal(anthropic.kaynaklar[0]!.kayit.etkin, false);
  assert.match(oku({ provider: { openrouter: { models: { m: {} } } } }).kaynaklar[0]!.engel!, /adresi/);
  assert.match(oku({ provider: { a: { options: { baseURL: 'ftp://x/v1' } } } }).kaynaklar[0]!.engel!, /http/);
  assert.match(oku({ provider: { a: { options: { baseURL: 'https://u:p@x/v1' } } } }).kaynaklar[0]!.engel!, /parola/);
  assert.throws(() => oku('{\n "provider": {\n  "a" 5\n }\n}'), /3\. satır/);
  assert.throws(() => oku('model = "x"'), /JSON dosyası değil/);
  assert.throws(() => oku('  '), /boş/);
  assert.throws(() => oku({ $schema: 'https://opencode.ai/config.json', model: 'a/b' }), /"provider" bölümü/);
  assert.throws(() => oku({ editor: 1, tema: 2 }), /tanınmayan ayar dosyası.*editor, tema/);
});

test('Yonga kaydı: hizmet açık, komut çalıştıran kayıt kapalı eklenir', () => {
  const i = oku({ surum: 1, kaynaklar: [{ ad: 'h', tur: 'hizmet', adres: 'https://a.example/v1', modeller: ['m'], apiAnahtari: 'x' }, { ad: 'k', tur: 'genel', komut: 'C:\\x.exe', etkin: true }, { ad: 'Bozuk Ad' }] });
  assert.deepEqual(i.kaynaklar.map((k) => [k.kayit.ad, k.kayit.etkin]), [['h', true], ['k', false]]);
  assert.match(i.uyarilar[0]!, /Geçersiz CLI adı/);
});

test('hizmet: istek biçimi, akış, kullanım, görünen ad; standart dışı alan gitmez', async () => {
  yanitla = (_, res) => sse(res, { choices: [{ delta: { reasoning_content: 'düşün' } }] }, metin('Mer'), metin('haba', 'stop'), { choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } });
  istekler.length = 0;
  const k = hizmet({ basliklar: { 'X-Ekip': 'e1' }, modelBilgisi: { m1: { etiket: 'Model Bir', kimlik: 'satici/m 1', cikti: 99_000, govde: { temperature: 0.2 } } } });
  const p = await topla(k);
  assert.deepEqual(p[0], { type: 'backend', name: 'Deneme AI · Model Bir' });
  assert.equal(p.map((x) => (x.type === 'delta' ? x.text : '')).join(''), 'Merhaba');
  assert.ok(p.some((x) => x.type === 'reasoning'));
  assert.deepEqual(p.find((x) => x.type === 'usage'), { type: 'usage', prompt: 7, completion: 2 });
  const i = istekler[0]!;
  assert.deepEqual([i.yol, i.yetki, i.basliklar['x-ekip'], i.govde.model, i.govde.max_tokens, i.govde.temperature, i.govde.stream], ['/v1/chat/completions', 'Bearer gizli-anahtar-1', 'e1', 'satici/m 1', 32000, 0.2, true]);
  assert.equal('tools' in i.govde, false);
  await assert.rejects(topla(k, null), /model adı gerekli/);
});

test('hizmet hataları: kapalı program, reddedilen anahtar (maskeli), eksik değişken, kota, durum denetimi', async () => {
  yanitla = (_, res) => res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'bad key gizli-anahtar-1' } }));
  await assert.rejects(topla(hizmet()), (e: Error) => /API anahtarını kabul etmedi \(HTTP 401\): bad key •••/.test(e.message));
  assert.equal((await hizmetDurumu(hizmet())).durum, 'anahtar');
  yanitla = (_, res) => res.writeHead(429).end(JSON.stringify({ message: 'günlük kota doldu' }));
  await assert.rejects(topla(hizmet()), /kota \(HTTP 429\): günlük kota doldu/);
  yanitla = (_, res) => res.writeHead(404).end('yok');
  await assert.rejects(topla(hizmet()), /"m1" modeli ya da adres bulunamadı/);
  assert.equal((await hizmetDurumu(hizmet())).durum, 'hazir', '/models ucu olmayan hizmet de ayaktadır');
  yanitla = (_, res) => res.writeHead(200).end(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm2' }] }));
  assert.deepEqual(await hizmetModelleri(hizmet()), ['m1', 'm2']);
  const eksik = hizmet({ apiAnahtari: '', apiAnahtariDegiskeni: 'YONGA_TEST_OLMAYAN_ANAHTAR' });
  assert.equal((await hizmetDurumu(eksik)).durum, 'anahtar');
  await assert.rejects(topla(eksik), /YONGA_TEST_OLMAYAN_ANAHTAR ortam değişkeninden bekliyor/);

  const bos = createServer();
  await new Promise<void>((r) => bos.listen(0, '127.0.0.1', r));
  const port = (bos.address() as AddressInfo).port;
  await new Promise((r) => bos.close(r));
  const kapali = hizmet({ adres: `http://127.0.0.1:${port}/v1` });
  const t = Date.now();
  await assert.rejects(topla(kapali), new RegExp(`Deneme AI açık değil: bu bilgisayarda 127\\.0\\.0\\.1:${port}`));
  assert.ok(Date.now() - t < 5000, 'kapalı programda beklenmez');
  assert.equal((await hizmetDurumu(kapali)).durum, 'kapali');
});

test('proxy: uzak adrese HTTP_PROXY ile gidilir, bu bilgisayardaki adrese gidilmez', async () => {
  const onceki = process.env.HTTP_PROXY;
  process.env.HTTP_PROXY = new URL(adres).origin;
  try {
    istekler.length = 0;
    yanitla = (_, res) => sse(res, metin('proxyden', 'stop'));
    await topla(hizmet({ adres: 'http://ai.uzak.example/v1' }));
    assert.equal(istekler[0]!.yol, 'http://ai.uzak.example/v1/chat/completions');
    await topla(hizmet());
    assert.equal(istekler[1]!.yol, '/v1/chat/completions');
  } finally {
    if (onceki === undefined) delete process.env.HTTP_PROXY;
    else process.env.HTTP_PROXY = onceki;
  }
});

test('ajan oturumu hizmetle çalışır: hizmetin kendi araç çağrısı yürür, kopan akış yeniden denenir, Gateway aranmaz', async () => {
  const proje = mkdtempSync(path.join(dir, 'proje-'));
  writeFileSync(path.join(proje, 'a.txt'), 'gizli sayı 42');
  let n = 0;
  yanitla = (i, res) => {
    n++;
    if (n === 1) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify(metin('yarım'))}\n\n`);
      setTimeout(() => res.destroy(), 20);
      return;
    }
    const sonuc = i.govde.messages!.find((m) => m.role === 'tool');
    if (!sonuc) return sse(res, { choices: [{ delta: { reasoning_content: 'oku' } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_file', arguments: '{"path":' } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] }, finish_reason: 'tool_calls' }] });
    sse(res, metin(/42/.test(String(sonuc.content)) ? 'Sayı 42.' : 'göremedim', 'stop'));
  };
  istekler.length = 0;
  const d = mkdtempSync(path.join(dir, 'ayar-'));
  cliYaz(d, [hizmet()]);
  const olaylar: AgentEvent[] = [];
  const s = AgentSession.create(proje, 'sor', { ...DEFAULT_AGENT_CONFIG, server: 'http://127.0.0.1:9', cliDir: d, model: 'cli:deneme/m1' }, { emit: (e) => olaylar.push(e), askPermission: async () => ({ decision: 'hayir' }) });
  await s.send('sayı kaç?');
  const metinler = JSON.stringify(olaylar);
  assert.match(metinler, /Sayı 42\./);
  assert.ok(olaylar.some((e) => e.t === 'model_retry'), 'kopan akış yeniden denendi');
  const ilk = istekler[0]!.govde;
  assert.ok((ilk.tools as unknown[]).length > 5);
  assert.ok(istekler.every((i) => i.govde.messages!.every((m) => m.reasoning_content === undefined)), 'standart dışı alan gönderilmez');
});
