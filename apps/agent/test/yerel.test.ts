// Yerel ajanın terminalsiz kullanımı: istemci anahtarı, arka planda açma/kapatma, anahtarsız açılan sayfa, Gateway'e haber.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Home } from '../src/home.ts';
import { startUiServer } from '../src/server.ts';
import { istemciBasliklari, istemciKimligi, netstatPid } from '../src/istemci.ts';
import { anmaTamamla, yoldanEkler } from '../src/ekler.ts';

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const ev = mkdtempSync(path.join(tmpdir(), 'yonga-yerel-'));
let gw: Server;
let gwUrl = '';
let port = 0;
let gwYanit: (url: string) => unknown = () => ({ ok: true });
const istekler: { url: string; headers: IncomingHttpHeaders; body: string }[] = [];

const bosPort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => resolve(p));
    });
  });

function yonga(...args: string[]): Promise<{ kod: number | null; cikti: string }> {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN, ...args], { env: { ...process.env, YONGA_HOME: ev, YONGA_SUNUCU: '' } });
    let cikti = '';
    c.stdout.on('data', (d: Buffer) => (cikti += d.toString()));
    c.stderr.on('data', (d: Buffer) => (cikti += d.toString()));
    c.on('close', (kod) => resolve({ kod, cikti }));
  });
}

before(async () => {
  gw = createServer((req, res) => {
    let body = '';
    req.on('data', (d: Buffer) => (body += d.toString()));
    req.on('end', () => {
      istekler.push({ url: req.url ?? '', headers: req.headers, body });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(gwYanit(req.url ?? '')));
    });
  });
  await new Promise<void>((r) => gw.listen(0, '127.0.0.1', r));
  gwUrl = `http://127.0.0.1:${(gw.address() as AddressInfo).port}`;
  port = await bosPort();
  writeFileSync(path.join(ev, 'config.json'), JSON.stringify({ sunucu: gwUrl, port }));
});
after(async () => {
  await yonga('ui', '--kapat', '--zorla');
  gw.closeAllConnections();
  gw.close();
  rmSync(ev, { recursive: true, force: true, maxRetries: 5 });
});

test('istemci anahtarı bir kez üretilir, sonra aynı kalır; ASCII dışı bilgisayar adı başlığa yazılabilir', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'yonga-kimlik-'));
  try {
    const a = istemciKimligi(d);
    assert.match(a.kimlik, /^[0-9a-f]{64}$/);
    assert.deepEqual(istemciKimligi(d), a);
    writeFileSync(path.join(d, 'istemci.json'), 'bozuk');
    assert.notEqual(istemciKimligi(d).kimlik, a.kimlik, 'bozuk dosya yenilenir');
    assert.equal(istemciBasliklari({ kimlik: a.kimlik, ad: 'ÇELİK-PC' })['x-yonga-istemci-ad'], encodeURIComponent('ÇELİK-PC'));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test('CLI kaynağı ve yerel sohbet: ayar, akış, düzenleme, kopya, hata; anahtar geri verilmez, Gateway sohbeti etkilenmez', { timeout: 60_000 }, async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'yonga-sohbet-'));
  const p2 = await bosPort();
  const betik = path.join(d, 'sahte.js');
  writeFileSync(betik, "let g='';process.stdin.on('data',c=>g+=c);process.stdin.on('end',()=>{if(g.includes('BOZUL')){process.stderr.write('kota doldu');process.exit(2)}const s=g.split('[KULLANICI]').at(-1).split('#')[0].trim();for(const x of ['yankı: ',s])process.stdout.write(x)})");
  // Home klasörü ortam değişkeninden alır: gerçek ~/.yonga'ya dokunulmasın.
  const onceki = process.env.YONGA_HOME;
  process.env.YONGA_HOME = d;
  const home = new Home();
  if (onceki === undefined) delete process.env.YONGA_HOME;
  else process.env.YONGA_HOME = onceki;
  assert.equal(home.dir, d);
  const srv = await startUiServer({ home, cfg: { ...home.agentConfig(), server: gwUrl }, port: p2, token: 'deneme', webDist: d, dev: false, defaultMode: 'sor', defaultEffort: 'normal' });
  const A = `${srv.url}/agent/api`;
  const istek = async (m: string, yol: string, govde?: unknown) => {
    const r = await fetch(A + yol, { method: m, headers: { 'x-yonga-anahtar': 'deneme', ...(govde ? { 'content-type': 'application/json' } : {}) }, body: govde ? JSON.stringify(govde) : undefined });
    const metin = await r.text();
    return { durum: r.status, metin, j: () => JSON.parse(metin) };
  };
  try {
    assert.equal((await istek('GET', '/cli/modeller')).metin, '[]', 'başta hepsi kapalı');
    const k = await istek('PUT', '/cli/sahte', { tur: 'genel', etiket: 'Sahte', komut: process.execPath, argumanlar: [betik], etkin: true, apiAnahtari: 'cok-gizli', apiAnahtariDegiskeni: 'SAHTE_KEY' });
    assert.equal(k.durum, 200, k.metin);
    assert.ok(!k.metin.includes('cok-gizli'));
    assert.ok(readFileSync(path.join(d, 'cli.json'), 'utf8').includes('cok-gizli'));
    assert.equal((await istek('PUT', '/cli/sahte', { baglam: 9000 })).j().kaynaklar.find((x: { ad: string }) => x.ad === 'sahte').anahtarVar, true, 'anahtar verilmeyince korunur');
    assert.equal((await istek('PUT', '/cli/sahte', { komut: '' })).durum, 400);
    assert.equal((await istek('POST', '/cli/sahte/dene', {})).j().ok, true);
    assert.deepEqual((await istek('GET', '/cli/modeller')).j(), [{ ad: 'cli:sahte', etiket: 'Sahte' }]);

    const s = (await istek('POST', '/sohbet', { model: 'cli:sahte' })).j();
    assert.match(s.id, /^y-[0-9a-f]{16}$/);
    const olaylar = (m: string) => m.split('\n\n').filter((x) => x.startsWith('data:')).map((x) => JSON.parse(x.slice(5)));
    const g = olaylar((await istek('POST', `/sohbet/${s.id}/messages`, { content: 'selam', model: 'cli:sahte' })).metin);
    assert.equal(g[0].type, 'start');
    assert.equal(g.filter((e) => e.type === 'delta').map((e) => e.text).join(''), 'yankı: selam');
    assert.equal(g.at(-1).type, 'done');
    // Düzenleme: soru ve sonrası değişir
    await istek('POST', `/sohbet/${s.id}/messages`, { content: 'yeni', model: 'cli:sahte', yerineGec: 1 });
    const c = (await istek('GET', `/sohbet/${s.id}`)).j();
    assert.deepEqual(c.messages.map((m: { content: string }) => m.content), ['yeni', 'yankı: yeni']);
    assert.equal(c.model, 'cli:sahte');
    // CLI hatası yalnızca bu yanıtı düşürür
    const h = olaylar((await istek('POST', `/sohbet/${s.id}/messages`, { content: 'BOZUL', model: 'cli:sahte' })).metin);
    assert.match(h.find((e) => e.type === 'error').message, /kota doldu/);
    await istek('PUT', '/cli/sahte', { etkin: false });
    const kapali = await istek('POST', `/sohbet/${s.id}/messages`, { content: 'x', model: 'cli:sahte' });
    assert.equal(kapali.durum, 400);
    assert.match(kapali.metin, /kapalı/);
    assert.equal((await istek('GET', `/sohbet/${s.id}`)).j().messages.length, 3, 'reddedilen mesaj kaydedilmez');
    // Gateway'deki sohbetten kopya
    gwYanit = (url) => (url === '/api/conversations/g1' ? { id: 'g1', title: 'Eski', profileId: 'sohbet', messages: [{ id: 11, role: 'user', content: 'a' }, { id: 12, role: 'assistant', content: 'b' }, { id: 13, role: 'user', content: 'c' }] } : { ok: true });
    const kp = (await istek('POST', '/sohbet', { model: 'cli:sahte', kopya: 'g1', once: 13 })).j();
    assert.deepEqual(kp.messages.map((m: { id: number; content: string }) => [m.id, m.content]), [[1, 'a'], [2, 'b']]);
    assert.equal((await istek('GET', '/sohbet')).j().length, 2);
    assert.deepEqual((await istek('DELETE', `/sohbet/${kp.id}/messages/1`)).j().silinen, [1, 2]);
    assert.equal((await istek('DELETE', `/sohbet/${kp.id}`)).durum, 200);
    assert.equal((await istek('GET', `/sohbet/${kp.id}`)).durum, 404);
    assert.equal((await istek('GET', '/sohbet/..%2Fcli')).durum, 404);
    assert.ok(!istekler.some((i) => i.url.includes('/messages')), 'mesajlar Gateway\'e gitmedi');
  } finally {
    srv.close();
    rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('netstat çıktısından bağlantının süreci bulunur (durum adı ve diğer satırlar karıştırmaz)', () => {
  const metin = [
    'Etkin Bağlantılar',
    '  TCP    127.0.0.1:8781         0.0.0.0:0              LISTENING       100',
    '  TCP    127.0.0.1:8781         127.0.0.1:50123        ESTABLISHED     100',
    '  TCP    127.0.0.1:50123        127.0.0.1:8781         KURULDU         4242',
    '  TCP    127.0.0.1:50124        127.0.0.1:8781         TIME_WAIT       0',
  ].join('\r\n');
  assert.equal(netstatPid(metin, 50123, 8781), 4242);
  assert.equal(netstatPid(metin, 50124, 8781), null);
  assert.equal(netstatPid('', 1, 2), null);
});

test('ajan ekleri: yükleme denetimi, mesajla projeye geçiş, görsel ucu, @ arama, terminal ekleri', { timeout: 60_000 }, async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'yonga-ajan-ek-'));
  const root = path.join(d, 'proje');
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'src', 'uart.c'), 'int uart;\n');
  const onceki = process.env.YONGA_HOME;
  process.env.YONGA_HOME = path.join(d, 'ev');
  const home = new Home();
  if (onceki === undefined) delete process.env.YONGA_HOME;
  else process.env.YONGA_HOME = onceki;
  const srv = await startUiServer({ home, cfg: { ...home.agentConfig(), server: gwUrl }, port: await bosPort(), token: 'deneme', webDist: d, dev: false, defaultMode: 'sor', defaultEffort: 'normal' });
  const A = `${srv.url}/agent/api`;
  const ist = (m: string, yol: string, govde?: Buffer | object, anahtar = 'deneme') =>
    fetch(A + yol, { method: m, headers: { 'x-yonga-anahtar': anahtar }, body: govde === undefined ? undefined : Buffer.isBuffer(govde) ? govde : JSON.stringify(govde) });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  try {
    assert.equal((await ist('POST', '/ekler?ad=a.txt', Buffer.from('x'), 'yanlis')).status, 401);
    const ikili = await ist('POST', '/ekler?ad=fw.bin', Buffer.from([0, 1, 0, 2, 255, 0]));
    assert.equal(ikili.status, 415);
    assert.match(await ikili.text(), /Desteklenmeyen ikili/);
    assert.equal((await ist('POST', '/ekler?ad=bos.txt', Buffer.alloc(0))).status, 415);
    assert.match(await (await ist('POST', '/ekler?ad=a.webp', Buffer.from('RIFF1234WEBPVP8 '))).text(), /WebP/);
    assert.equal((await ist('POST', '/ekler?ad=bozuk.pdf', Buffer.from('%PDF-1.4 bozuk'))).status, 415);
    const yukle = async (ad: string, b: Buffer) => (await (await ist('POST', `/ekler?ad=${encodeURIComponent(ad)}`, b)).json()) as { id: string; ad: string; tur: string };
    const g = await yukle('şema.png', png);
    assert.deepEqual([g.ad, g.tur], ['şema.png', 'gorsel']);
    const n = await yukle('../../not.txt', Buffer.from('dış not'));
    assert.equal(n.ad, 'not.txt');
    const silinen = await yukle('sil.txt', Buffer.from('x'));
    assert.equal((await ist('DELETE', `/ekler/${silinen.id}`)).status, 200);
    assert.equal((await ist('DELETE', '/ekler/..%2F..')).status, 400);

    assert.deepEqual(await (await ist('GET', `/dosyalar?klasor=${encodeURIComponent(root)}&q=uart`)).json(), [{ yol: 'src/uart.c', klasor: false }]);
    assert.equal((await ist('GET', `/dosyalar?klasor=${encodeURIComponent(path.parse(root).root)}&q=a`)).status, 400, 'ajanın açılamayacağı klasör aranmaz');

    gwYanit = (url) => (url === '/api/modeller' ? [{ ad: 'ana', eforlar: ['normal'], baglam: 32768, gorsel: true }] : {});
    const s = (await (await ist('POST', '/sessions', { root, mode: 'sor' })).json()) as { id: string };
    assert.equal((await ist('POST', `/sessions/${s.id}/messages`, { text: 'x', ekler: [silinen.id] })).status, 400, 'eksik ekle gönderilmez');
    assert.equal((await ist('POST', `/sessions/${s.id}/messages`, { text: '', ekler: [] })).status, 400);
    const r = await ist('POST', `/sessions/${s.id}/messages`, { text: '', ekler: [g.id, n.id] });
    assert.equal(r.status, 202, await r.clone().text());
    type Olay = { ev: { t: string; metin?: string; text?: string; ekler?: { yol: string; tur: string }[] } };
    let olaylar: Olay[] = [];
    for (let i = 0; i < 100 && !olaylar.some((e) => e.ev.t === 'baglam'); i++) {
      await new Promise((x) => setTimeout(x, 100));
      olaylar = ((await (await ist('GET', `/sessions/${s.id}`)).json()) as { events: Olay[] }).events;
    }
    const u = olaylar.find((e) => e.ev.t === 'user')!.ev;
    assert.equal(u.text, 'Ekteki dosyaları incele.');
    assert.deepEqual(u.ekler!.map((e) => [e.yol, e.tur]), [[`.yonga/ekler/${s.id}/şema.png`, 'gorsel'], [`.yonga/ekler/${s.id}/not.txt`, 'dosya']]);
    assert.equal(olaylar.find((e) => e.ev.t === 'baglam')!.ev.metin, '', 'içerik tarayıcıya gönderilmez');
    assert.deepEqual(readdirSync(path.join(home.dir, 'ekler')), [], 'bekleme klasörü boşaldı');
    const resim = await ist('GET', `/sessions/${s.id}/ek?yol=${encodeURIComponent(u.ekler![0]!.yol)}`);
    assert.equal(resim.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await resim.arrayBuffer()), png);
    for (const yol of ['src/uart.c', '../../ev/config.json', u.ekler![1]!.yol]) assert.equal((await ist('GET', `/sessions/${s.id}/ek?yol=${encodeURIComponent(yol)}`)).status, 404, yol);
    await ist('POST', `/sessions/${s.id}/stop`);

    // Terminal: proje dışındaki dosya kopyalanır, içindeki olduğu yerde kalır
    writeFileSync(path.join(d, 'dis.txt'), 'dış');
    assert.deepEqual(yoldanEkler(root, 'ekler/t', ['src/uart.c', '../dis.txt']), ['src/uart.c', '.yonga/ekler/t/dis.txt']);
    assert.ok(existsSync(path.join(d, 'dis.txt')));
    assert.throws(() => yoldanEkler(root, 'ekler/t', ['yok.txt']), /bulunamadı/);
    const liste = [{ yol: 'src/', klasor: true }, { yol: 'src/uart.c', klasor: false }, { yol: 'src/uart.h', klasor: false }];
    assert.deepEqual(anmaTamamla('bak @sr', liste), [['src/'], 'sr']);
    assert.deepEqual(anmaTamamla('@src/u', liste), [['src/uart.c', 'src/uart.h'], 'src/u']);
    assert.deepEqual(anmaTamamla('bak', liste), [[], 'bak']);
  } finally {
    srv.close();
    gwYanit = () => ({ ok: true });
    rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('ui --arka: penceresiz başlar, ikinci çağrı aynı kopyayı kullanır, Gateway haberdar olur, --kapat kapatır', { timeout: 90_000 }, async () => {
  const r = await yonga('ui', '--arka', '--acma');
  assert.equal(r.kod, 0, r.cikti);
  assert.match(r.cikti, /arka planda çalışıyor/);
  const url = `http://127.0.0.1:${port}`;
  const kimlik = (JSON.parse(readFileSync(path.join(ev, 'istemci.json'), 'utf8')) as { kimlik: string }).kimlik;
  const anahtar = readFileSync(path.join(ev, 'ui-anahtar'), 'utf8').trim();

  const haber = istekler.find((i) => i.url === '/api/istemci/ajan');
  assert.ok(haber, 'Gateway haber aldı');
  assert.equal(haber.headers['x-yonga-istemci'], kimlik);
  assert.equal((JSON.parse(haber.body) as { port: number }).port, port);
  assert.ok(!readFileSync(path.join(ev, 'yerel-ajan.log'), 'utf8').includes(anahtar), 'anahtar günlüğe yazılmaz');

  const r2 = await yonga('ui', '--arka', '--acma');
  assert.equal(r2.kod, 0);
  assert.match(r2.cikti, /zaten açık/);

  // Anahtarsız sayfa
  assert.equal((await fetch(`${url}/api/me`)).status, 401);
  assert.equal((await fetch(`${url}/agent/anahtar`, { method: 'POST' })).status, 401, 'özel başlık şart');
  const kotu = await fetch(`${url}/agent/anahtar`, { method: 'POST', headers: { 'x-yonga-arayuz': '1', origin: 'http://kotu.example' } });
  assert.equal(kotu.status, 403, 'başka kaynaktan istek reddedilir');
  if (process.platform === 'win32') {
    const iyi = await fetch(`${url}/agent/anahtar`, { method: 'POST', headers: { 'x-yonga-arayuz': '1' } });
    assert.equal(iyi.status, 200);
    assert.equal(((await iyi.json()) as { anahtar: string }).anahtar, anahtar);
  }

  // Vekil: tarayıcının gönderdiği istemci anahtarı ezilir, yerel arayüz anahtarı Gateway'e gitmez
  await fetch(`${url}/api/conversations`, { headers: { 'x-yonga-anahtar': anahtar, 'x-yonga-istemci': 'x'.repeat(64) } });
  const v = istekler.filter((i) => i.url === '/api/conversations').at(-1)!;
  assert.equal(v.headers['x-yonga-istemci'], kimlik);
  assert.equal(v.headers['x-yonga-anahtar'], undefined);

  assert.match((await yonga('ui', '--kapat', '--kok', 'C:\\baska-kurulum')).cikti, /Çalışan yerel ajan yok/, 'başka kurulum kapatamaz');
  const k = await yonga('ui', '--kapat');
  assert.equal(k.kod, 0, k.cikti);
  await assert.rejects(fetch(`${url}/`));
  assert.equal((JSON.parse(istekler.filter((i) => i.url === '/api/istemci/ajan').at(-1)!.body) as { port: null }).port, null, 'kapanınca haber verir');
});
