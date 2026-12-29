// Ayar dosyasından ekleme uçları: önizleme gizli değer vermez, uyarlama doğrudan bağlanır, "olduğu gibi" sahte bir
// OpenCode'u dosyanın kendisiyle çalıştırır, durum uçları neyin eksik olduğunu söyler.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Home } from '../src/home.ts';
import { startUiServer, type UiServer } from '../src/server.ts';

const d = mkdtempSync(path.join(tmpdir(), 'yonga-ayar-'));
const bin = path.join(d, 'bin');
let hizmet: Server;
let kok = '';
let srv: UiServer;
const yetkiler: (string | undefined)[] = [];
const eskiYol = process.env.PATH;

before(async () => {
  hizmet = createServer((req, res) => {
    yetkiler.push(req.headers.authorization);
    req.resume();
    if (req.url === '/v1/models') return void res.writeHead(200).end(JSON.stringify({ data: [{ id: 'liste-1' }, { id: 'liste-2' }] }));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'tamam' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((r) => hizmet.listen(0, '127.0.0.1', r));
  kok = `http://127.0.0.1:${(hizmet.address() as AddressInfo).port}/v1`;
  mkdirSync(bin);
  // Gerçek PATH kullanılmaz: bu bilgisayarda OpenCode kurulu olsa da test aynı sonucu verir.
  process.env.PATH = [bin, path.dirname(process.execPath)].join(path.delimiter);
  const onceki = process.env.YONGA_HOME;
  process.env.YONGA_HOME = d;
  const home = new Home();
  if (onceki === undefined) delete process.env.YONGA_HOME;
  else process.env.YONGA_HOME = onceki;
  assert.equal(home.dir, d);
  const bos = createServer();
  await new Promise<void>((r) => bos.listen(0, '127.0.0.1', r));
  const port = (bos.address() as AddressInfo).port;
  await new Promise((r) => bos.close(r));
  srv = await startUiServer({ home, cfg: { ...home.agentConfig(), server: 'http://127.0.0.1:9' }, port, token: 'deneme', webDist: d, dev: false, defaultMode: 'sor', defaultEffort: 'normal' });
});
after(async () => {
  process.env.PATH = eskiYol;
  await srv.close();
  hizmet.close();
  rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});

const istek = async (m: string, yol: string, govde?: unknown) => {
  const r = await fetch(`${srv.url}/agent/api/cli${yol}`, { method: m, headers: { 'x-yonga-anahtar': 'deneme', ...(govde ? { 'content-type': 'application/json' } : {}) }, body: govde ? JSON.stringify(govde) : undefined });
  const metin = await r.text();
  return { durum: r.status, metin, j: JSON.parse(metin) };
};
const dosya = (options: object = {}, models: object = { hizli: { name: 'Hızlı' }, derin: {} }) => [
  { ad: 'opencode.json', metin: JSON.stringify({ model: 'acme/derin', provider: { acme: { npm: '@ai-sdk/openai-compatible', name: 'Acme AI', options: { baseURL: kok, apiKey: 'cok-gizli-anahtar', headers: { 'X-Gizli': 'baslik-degeri' }, ...options }, models } } }) },
];

test('önizleme kaydetmez ve gizli değer vermez; uyarlanan hizmet anahtarla doğrudan çalışır', async () => {
  const dosyalar = dosya();
  const on = await istek('POST', '/ice-aktar/onizle', { dosyalar });
  assert.equal(on.durum, 200, on.metin);
  assert.ok(!/cok-gizli|baslik-degeri/.test(on.metin));
  assert.deepEqual([on.j.kaynaklar[0].hedef, on.j.kaynaklar[0].anahtar, on.j.kaynaklar[0].yerine, on.j.opencode.bulunan], [kok, 'dosyada', false, null]);
  assert.ok(!existsSync(path.join(d, 'cli.json')), 'önizleme hiçbir şey yazmaz');

  const e = await istek('POST', '/ice-aktar', { dosyalar, bicim: 'uyarla', secilen: ['acme'] });
  assert.equal(e.durum, 200, e.metin);
  assert.ok(!/cok-gizli|baslik-degeri/.test(e.metin));
  assert.deepEqual(e.j.eklenen, ['acme']);
  assert.deepEqual((await istek('GET', '/modeller')).j, [{ ad: 'cli:acme/derin', etiket: 'Acme AI · derin' }, { ad: 'cli:acme/hizli', etiket: 'Acme AI · Hızlı' }]);
  assert.deepEqual((await istek('GET', '/durum')).j.map((x: { ad: string; durum: string }) => [x.ad, x.durum]), [['acme', 'hazir']]);
  const dene = await istek('POST', '/acme/dene', { model: 'derin' });
  assert.equal(dene.j.metin, 'tamam', dene.metin);
  assert.equal(yetkiler.at(-1), 'Bearer cok-gizli-anahtar');
  assert.deepEqual((await istek('GET', '/acme/modeller')).j, ['liste-1', 'liste-2']);

  // Anahtarsız aynı dosya: kayıtlı anahtar aynı adreste korunur, başka adrese taşınmaz.
  await istek('POST', '/ice-aktar', { dosyalar: dosya({ apiKey: undefined }), bicim: 'uyarla' });
  assert.equal((await istek('GET', '')).j.kaynaklar.find((k: { ad: string }) => k.ad === 'acme').anahtarVar, true);
  await istek('POST', '/ice-aktar', { dosyalar: dosya({ apiKey: undefined, baseURL: kok.replace('127.0.0.1', 'localhost') }), bicim: 'uyarla' });
  assert.equal((await istek('GET', '')).j.kaynaklar.find((k: { ad: string }) => k.ad === 'acme').anahtarVar, false);
  // Elle girilen anahtar; dosyada model yoksa hizmetin listesi
  const m = await istek('POST', '/ice-aktar', { dosyalar: dosya({ apiKey: '{env:YONGA_TEST_YOK}' }, {}), bicim: 'uyarla', anahtarlar: { acme: 'elle' } });
  assert.match(m.j.notlar[0], /2 model alındı/);
  assert.equal(yetkiler.at(-1), 'Bearer elle');
});

test('hatalar: bozuk dosya, seçim yok, dosyasız istek', async () => {
  const b = await istek('POST', '/ice-aktar/onizle', { dosyalar: [{ ad: 'opencode.json', metin: '{"provider": ' }] });
  assert.equal(b.durum, 400);
  assert.match(b.metin, /JSON okunamadı/);
  assert.equal((await istek('POST', '/ice-aktar', { dosyalar: dosya(), bicim: 'uyarla', secilen: [] })).durum, 400);
  assert.equal((await istek('POST', '/ice-aktar/onizle', {})).durum, 400);
});

test('olduğu gibi: OpenCode kurulu değilse söyler, kuruluysa dosyanın kendisiyle çalışır, silinince dosya da gider', async () => {
  const dosyalar = dosya();
  const e = await istek('POST', '/ice-aktar', { dosyalar, bicim: 'dosya' });
  assert.deepEqual(e.j.eklenen, ['opencode-acme'], e.metin);
  const kopya = path.join(d, 'cli-ayar', 'opencode-acme', 'opencode.json');
  assert.equal(readFileSync(kopya, 'utf8'), dosyalar[0]!.metin);
  const yok = (await istek('GET', '/durum?ad=opencode-acme')).j;
  assert.equal(yok[0].durum, 'yok');
  assert.match(yok[0].metin, /OpenCode bu bilgisayarda kurulu değil/);

  const js = path.join(bin, 'opencode.js');
  writeFileSync(js, `let g='';process.stdin.on('data',c=>g+=c);process.stdin.on('end',()=>{const a=JSON.parse(require('fs').readFileSync('opencode.json','utf8'));process.stdout.write([process.argv.slice(2).join(' '),Object.keys(a.provider)[0],require('path').basename(process.env.OPENCODE_CONFIG),g.length>0].join('|'))})`);
  if (process.platform === 'win32') writeFileSync(path.join(bin, 'opencode.cmd'), `@ECHO off\r\n"%_prog%"  "%dp0%\\opencode.js" %*\r\n`);
  else writeFileSync(path.join(bin, 'opencode'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 });
  assert.equal((await istek('GET', '/durum?ad=opencode-acme&taze=1')).j[0].durum, 'hazir');
  const dene = (await istek('POST', '/opencode-acme/dene', { model: 'acme/derin' })).j;
  assert.equal(dene.metin, 'run --model acme/derin|acme|opencode.json|true');
  // OpenCode'un bağlanacağı hizmet kapanınca
  await istek('PUT', '/opencode-acme', { adres: 'http://127.0.0.1:9/v1' });
  assert.equal((await istek('GET', '/durum?ad=opencode-acme')).j[0].durum, 'kapali');
  await istek('DELETE', '/opencode-acme');
  assert.ok(!existsSync(path.dirname(kopya)));
});

test('Ollama kapalıyken durum "açık değil" der', async () => {
  writeFileSync(path.join(bin, process.platform === 'win32' ? 'ollama.exe' : 'ollama'), '');
  const k = await istek('PUT', '/ollama', { etkin: true, modeller: ['x'] });
  assert.equal(k.durum, 200, k.metin);
  const onceki = process.env.OLLAMA_HOST;
  try {
    process.env.OLLAMA_HOST = '127.0.0.1:9';
    const y = (await istek('GET', '/durum?ad=ollama&taze=1')).j[0];
    assert.equal(y.durum, 'kapali');
    assert.match(y.metin, /Ollama açık değil: 127\.0\.0\.1:9/);
    process.env.OLLAMA_HOST = new URL(kok).host;
    assert.equal((await istek('GET', '/durum?ad=ollama&taze=1')).j[0].durum, 'hazir');
  } finally {
    if (onceki === undefined) delete process.env.OLLAMA_HOST;
    else process.env.OLLAMA_HOST = onceki;
  }
});
