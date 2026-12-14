// Gateway uçtan uca: geçici veritabanı + aynı süreçte sahte model sunucusu (mock-llm). Gerçek model gerekmez.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Backend, Profile, RouterBilgisi, SecilebilirModel, SunucuDurumu, V1Model } from '@yonga/protocol';
import { startMockLlm, type MockLlm } from '../dev/mock-llm.ts';
import { chatStream, sleep, startGateway, user, waitFor, type TestGateway } from './yardimci.ts';

let mock: MockLlm;
let gw: TestGateway;
let backendId: number;

const chatBodies = () => mock.istekler.filter((r) => r.yol === '/v1/chat/completions').map((r) => r.govde!);
const lastChat = () => chatBodies().at(-1)!;

before(async () => {
  mock = await startMockLlm({ tokenDelayMs: 2, sessiz: true, mod: 'router', nCtx: 32768 });
  gw = await startGateway();
  backendId = await gw.addBackend('mock-1', `${mock.url}/v1`);
  for (const p of ['sohbet', 'ajan', 'hizli', 'yuksek', 'derin'] as const) await gw.setChain(p, [backendId]);
});

after(async () => {
  await gw?.close();
  await mock?.close();
});

describe('profil ayarları', () => {
  test('derin profili ve varsayılan ayarlar listede', async () => {
    const r = await gw.admin<Profile[]>('GET', '/api/admin/profiles');
    assert.equal(r.status, 200);
    assert.deepEqual(
      r.json.map((p) => p.id),
      ['sohbet', 'ajan', 'hizli', 'yuksek', 'derin', 'embedding', 'rerank'],
    );
    const yuksek = r.json.find((p) => p.id === 'yuksek')!;
    assert.equal(yuksek.ayarlar.dusunmeButcesi, 32768);
    assert.equal(yuksek.ayarlar.varsayilan.max_tokens, 65536);
    const derin = r.json.find((p) => p.id === 'derin')!;
    assert.equal(derin.ayarlar.dusunmeButcesi, -1);
    assert.equal(derin.ayarlar.baslikZamanAsimiSn, 3600);
    assert.equal(r.json.find((p) => p.id === 'hizli')!.ayarlar.dusunmeButcesi, 0);
  });

  test('PUT ayarlar: doğrulama, kısmi güncelleme, bilinmeyen profil', async () => {
    assert.equal((await gw.admin('PUT', '/api/admin/profiles/yok/ayarlar', {})).status, 404);
    const bad = await gw.admin<{ error: string }>('PUT', '/api/admin/profiles/sohbet/ayarlar', { dusunmeButcesi: 'çok' });
    assert.equal(bad.status, 400);
    const ok = await gw.admin('PUT', '/api/admin/profiles/sohbet/ayarlar', {
      varsayilan: { temperature: 0.3, top_k: 20, chat_template_kwargs: { ek: 1 } },
      yuksek: { max_tokens: 999, temperature: 0.5 },
      dusunmeButcesi: 0,
      yuksekDusunmeButcesi: -1,
      baslikZamanAsimiSn: 60,
      durmaZamanAsimiSn: 30,
    });
    assert.equal(ok.status, 200);
    // Yalnızca bir alan: diğerleri korunur.
    assert.equal((await gw.admin('PUT', '/api/admin/profiles/sohbet/ayarlar', { durmaZamanAsimiSn: 45 })).status, 200);
    const p = (await gw.admin<Profile[]>('GET', '/api/admin/profiles')).json.find((x) => x.id === 'sohbet')!;
    assert.equal(p.ayarlar.durmaZamanAsimiSn, 45);
    assert.equal(p.ayarlar.baslikZamanAsimiSn, 60);
    assert.deepEqual(p.ayarlar.yuksek, { max_tokens: 999, temperature: 0.5 });
    const audit = await gw.admin<{ action: string }[]>('GET', '/api/admin/audit?q=profil.ayarlar');
    assert.ok(audit.json.length >= 2);
  });

  test('varsayılan birleştirme: istemci kazanır, düşünme kapalı', async () => {
    const r = await fetch(`${gw.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'sohbet', messages: user('merhaba'), temperature: 0.9 }),
    });
    assert.equal(r.status, 200);
    await r.json();
    const b = lastChat();
    assert.equal(b.model, 'mock-model');
    assert.equal(b.temperature, 0.9);
    assert.equal(b.top_k, 20);
    assert.deepEqual(b.chat_template_kwargs, { ek: 1, enable_thinking: false });
    assert.equal(b.max_tokens, undefined);
  });

  test('x-yonga-efor: yuksek → yüksek ayarları ve yüksek bütçe', async () => {
    const r = await fetch(`${gw.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-yonga-efor': 'yuksek' },
      body: JSON.stringify({ model: 'sohbet', messages: user('zor soru') }),
    });
    await r.json();
    const b = lastChat();
    assert.equal(b.max_tokens, 999);
    assert.equal(b.temperature, 0.5);
    assert.equal(b.top_k, 20);
    // Yüksek eforda bütçe -1 (sınırsız): düşünme kapatılmaz.
    assert.deepEqual(b.chat_template_kwargs, { ek: 1 });
  });

  test('web sohbeti: efor başlığı sohbete yazılır ve ayarlar uygulanır', async () => {
    const conv = await gw.admin<{ id: string }>('POST', '/api/conversations', { profileId: 'sohbet' });
    assert.equal(conv.status, 201);
    const res = await fetch(`${gw.url}/api/conversations/${conv.json.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-yonga-efor': 'yuksek' },
      body: JSON.stringify({ content: 'efor denemesi', profileId: 'sohbet' }),
    });
    const text = await res.text();
    assert.match(text, /"type":"done"/);
    assert.equal(lastChat().max_tokens, 999);
    const c = await gw.admin<{ efor: string; profileId: string }>('GET', `/api/conversations/${conv.json.id}`);
    assert.equal(c.json.efor, 'yuksek');
    // derin de web sohbetinde seçilebilir
    const profiles = await gw.admin<{ id: string }[]>('GET', '/api/profiles');
    assert.ok(profiles.json.some((p) => p.id === 'derin'));
  });
});

describe('düşünme bütçesi', () => {
  test('sınır aşılınca control ucuna reasoning_end gönderilir', async () => {
    await gw.admin('PUT', '/api/admin/profiles/ajan/ayarlar', { dusunmeButcesi: 20, varsayilan: {} });
    const before = mock.kontroller.length;
    const r = await chatStream(gw.url, { model: 'ajan', messages: user('[uzun-dusunme] bu soruyu düşün') });
    assert.equal(r.status, 200);
    assert.ok(r.done, 'akış [DONE] ile bitmeli');
    assert.match(r.text, /bütçe nedeniyle kesildi/);
    const k = mock.kontroller.slice(before);
    assert.equal(k.length, 1);
    assert.equal(k[0]!.action, 'reasoning_end');
    assert.equal(k[0]!.model, 'mock-model');
    assert.equal(k[0]!.id, (r.events[0] as { id: string }).id);
    assert.equal(lastChat().reasoning_control, true);
    // "adım N. " ≈ 8 karakter = 2 token tahmini → ~10 parçada kesilir. Kesme ile sunucuya ulaşma arasında
    // birkaç parça daha gelebilir; ama 5000'e yaklaşmamalı.
    const parts = r.reasoning.split('adım').length - 1;
    assert.ok(parts >= 9 && parts < 300, `düşünme parçası: ${parts}`);
  });

  test('akışsız istekte bütçe uygulanamaz (reasoning_control gönderilmez)', async () => {
    const r = await fetch(`${gw.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'ajan', messages: user('kısa') }),
    });
    await r.json();
    assert.equal(lastChat().reasoning_control, undefined);
  });
});

describe('zaman aşımları', () => {
  test('durma zaman aşımında akış kesilir ve istemciye hata olayı yazılır', async () => {
    await gw.admin('PUT', '/api/admin/profiles/hizli/ayarlar', { durmaZamanAsimiSn: 1 });
    const t0 = Date.now();
    const r = await chatStream(gw.url, { model: 'hizli', messages: user('[durgun]') });
    const ms = Date.now() - t0;
    assert.equal(r.status, 200);
    assert.ok(!r.done);
    assert.match(r.text, /Başladım/);
    const err = r.events.find((e) => e.error) as { error: { message: string } } | undefined;
    assert.ok(err, 'hata olayı yok');
    assert.match(err.error.message, /durma zaman aşımı/);
    assert.ok(ms < 5000, `çok uzun sürdü: ${ms} ms`);
    // Kuyruk yeri bırakılmış olmalı.
    const b = (await gw.admin<Backend[]>('GET', '/api/admin/backends')).json.find((x) => x.id === backendId)!;
    assert.equal(b.active, 0);
  });

  test('model sunucusu koparsa istemci hata olayı alır', async () => {
    const r = await chatStream(gw.url, { model: 'hizli', messages: user('[kopma]') });
    assert.ok(!r.done);
    assert.match(r.text, /yarıda/);
    assert.ok(r.events.some((e) => e.error));
  });
});

describe('eşzamanlılık ve kuyruk', () => {
  test('PATCH maxConcurrent/contextLength; geçersiz değer reddedilir', async () => {
    const bad = await gw.admin('PATCH', `/api/admin/backends/${backendId}`, { maxConcurrent: -1 });
    assert.equal(bad.status, 400);
    const ok = await gw.admin<Backend>('PATCH', `/api/admin/backends/${backendId}`, { maxConcurrent: 1 });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.maxConcurrent, 1);
    assert.equal(ok.json.contextLength, null);
  });

  test('sıra: etkileşimli istek arka plan işinin önüne geçer', async () => {
    const start = chatBodies().length;
    const a = chatStream(gw.url, { model: 'hizli', messages: user('[yavas] A') });
    await waitFor(() => chatBodies().length > start, 3000, 'A sunucuya ulaşmadı');
    const b = chatStream(gw.url, { model: 'hizli', messages: user('[yavas] B') }, { 'x-yonga-oncelik': 'arka-plan' });
    await sleep(50);
    const c = chatStream(gw.url, { model: 'hizli', messages: user('[yavas] C') });
    await waitFor(
      async () => {
        const be = (await gw.admin<Backend[]>('GET', '/api/admin/backends')).json.find((x) => x.id === backendId)!;
        return be.active === 1 && be.queued === 2 && be.queuedBackground === 1;
      },
      3000,
      'kuyruk sayıları',
    );
    await Promise.all([a, b, c]);
    const order = chatBodies()
      .slice(start)
      .map((x) => String((x.messages as { content: string }[]).at(-1)!.content).slice(-1));
    assert.deepEqual(order, ['A', 'C', 'B']);
  });

  test('kuyrukta bekleyen istemci koparsa istek düşer ve sunucuya gitmez', async () => {
    const start = chatBodies().length;
    const a = chatStream(gw.url, { model: 'hizli', messages: user('[yavas] D') });
    await waitFor(() => chatBodies().length > start, 3000, 'D sunucuya ulaşmadı');
    const ac = new AbortController();
    const e = chatStream(gw.url, { model: 'hizli', messages: user('[yavas] E') }, {}, ac.signal).catch(() => 'iptal');
    const queued = async () => (await gw.admin<Backend[]>('GET', '/api/admin/backends')).json.find((x) => x.id === backendId)!.queued;
    await waitFor(async () => (await queued()) === 1, 3000, 'E kuyruğa girmedi');
    ac.abort();
    assert.equal(await e, 'iptal');
    await waitFor(async () => (await queued()) === 0, 3000, 'E kuyruktan düşmedi');
    await a;
    await sleep(100);
    const contents = chatBodies()
      .slice(start)
      .map((x) => String((x.messages as { content: string }[]).at(-1)!.content));
    assert.deepEqual(contents, ['[yavas] D']);
    await gw.admin('PATCH', `/api/admin/backends/${backendId}`, { maxConcurrent: 0 });
  });

  test('aynı router: başka model çalışırken istek bekler, web sohbeti nedenini görür', async () => {
    // İkinci kayıt aynı router'da başka model (P1: yerel-ana / yerel-derin).
    const buyukId = await gw.addBackend('mock-buyuk', `${mock.url}/v1`, { model: 'mock-buyuk' });
    await gw.setChain('derin', [buyukId]);
    const start = chatBodies().length;
    const derin = chatStream(gw.url, { model: 'derin', messages: user('[yavas] DERİN') }, { 'x-yonga-oncelik': 'arka-plan' });
    await waitFor(() => chatBodies().length > start, 3000, 'derin isteği sunucuya ulaşmadı');

    const conv = await gw.admin<{ id: string }>('POST', '/api/conversations', { profileId: 'sohbet' });
    const sohbet = fetch(`${gw.url}/api/conversations/${conv.json.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'SOHBET', profileId: 'sohbet' }),
    }).then((r) => r.text());
    const ana = async () => (await gw.admin<Backend[]>('GET', '/api/admin/backends')).json.find((x) => x.id === backendId)!;
    await waitFor(async () => (await ana()).queued === 1, 3000, 'sohbet isteği kuyruğa girmedi');
    assert.match((await ana()).queueNote ?? '', /"mock-buyuk" \(1 istek\) çalışıyor; bitince "mock-model" yüklenecek/);
    assert.equal(chatBodies().length, start + 1, 'sohbet, derin bitmeden sunucuya gitmemeli');

    const [, text] = await Promise.all([derin, sohbet]);
    const bekliyor = text.indexOf('"type":"bekliyor"');
    assert.ok(bekliyor >= 0 && bekliyor < text.indexOf('"type":"start"'), 'bekliyor olayı start\'tan önce gelmeli');
    assert.match(text, /"type":"done"/);
    const order = chatBodies()
      .slice(start)
      .map((x) => String((x.messages as { content: string }[]).at(-1)!.content));
    assert.deepEqual(order, ['[yavas] DERİN', 'SOHBET']);
    const audit = await gw.admin<{ action: string; detail: string }[]>('GET', '/api/admin/audit?q=sohbet');
    assert.ok(audit.json.some((e) => /kuyrukta \d+ sn/.test(e.detail)), 'denetimde bekleme süresi');

    await gw.setChain('derin', [backendId]);
    await gw.admin('DELETE', `/api/admin/backends/${buyukId}`);
  });
});

describe('/v1/models', () => {
  test('profil alanları, efor ve bağlam uzunluğu (router otomatik, elle, tek model)', async () => {
    const list = async () => ((await (await fetch(`${gw.url}/v1/models`)).json()) as { data: V1Model[] }).data;
    let data = await list();
    const byId = (id: string) => data.find((m) => m.id === id)!;
    assert.deepEqual(Object.keys(byId('sohbet')).sort(), ['available', 'context_length', 'description', 'efor', 'id', 'object', 'owned_by']);
    assert.equal(byId('hizli').efor, 'hizli');
    assert.equal(byId('sohbet').efor, 'normal');
    assert.equal(byId('ajan').efor, 'normal');
    assert.equal(byId('derin').efor, 'derin');
    assert.equal(byId('embedding').efor, null);
    // Router modu: /props model ister → /models içindeki memory.effective.n_ctx
    assert.equal(byId('sohbet').context_length, 32768);
    assert.equal(byId('sohbet').available, true);
    // Zinciri boş profil
    assert.equal(byId('rerank').available, false);
    assert.equal(byId('rerank').context_length, null);

    // Elle girilen değer önceliklidir.
    await gw.admin('PATCH', `/api/admin/backends/${backendId}`, { contextLength: 12345 });
    data = await list();
    assert.equal(byId('ajan').context_length, 12345);
    await gw.admin('PATCH', `/api/admin/backends/${backendId}`, { contextLength: null });

    // Tek model llama-server: /props → default_generation_settings.n_ctx
    const tek = await startMockLlm({ tokenDelayMs: 1, sessiz: true, mod: 'tek', nCtx: 8192 });
    try {
      const id = await gw.addBackend('mock-tek', `${tek.url}/v1`, { contextLength: null });
      await gw.setChain('rerank', [id]);
      data = await list();
      assert.equal(byId('rerank').context_length, 8192);
      const be = (await gw.admin<Backend[]>('GET', '/api/admin/backends')).json.find((x) => x.id === id)!;
      assert.equal(be.detectedContextLength, 8192);
      await gw.setChain('rerank', []);
    } finally {
      await tek.close();
    }
  });
});

describe('model seçimi', () => {
  test('GET /api/modeller, x-yonga-model (önce seçilen, bilinmeyen 400) ve web sohbetinde model', async () => {
    const ikinci = await startMockLlm({ tokenDelayMs: 1, sessiz: true, mod: 'tek', nCtx: 8192 });
    const id2 = await gw.addBackend('mock-2', `${ikinci.url}/v1`, { etiket: '  İkinci model  ' });
    const ikinciSohbet = () => ikinci.istekler.filter((r) => r.yol === '/v1/chat/completions').length;
    try {
      await gw.setChain('hizli', [id2, backendId]);
      const list = (await (await fetch(`${gw.url}/api/modeller`)).json()) as SecilebilirModel[];
      assert.deepEqual(
        list.map((m) => [m.ad, m.etiket, m.eforlar]),
        [
          ['mock-2', 'İkinci model', ['hizli']],
          ['mock-1', 'mock-1', ['normal', 'yuksek', 'derin']],
        ],
      );
      // etiket yönetimden değişir
      await gw.admin('PATCH', `/api/admin/backends/${backendId}`, { etiket: 'Ana model' });
      const be = (await gw.admin<Backend[]>('GET', '/api/admin/backends')).json.find((b) => b.id === backendId)!;
      assert.equal(be.etiket, 'Ana model');

      // sohbet profili + x-yonga-model: mock-2 → istek mock-2'ye gider (zincirde olmasa da, efor ayarları sohbet profilinden)
      const r1 = await chatStream(gw.url, { model: 'sohbet', messages: user('seçili model') }, { 'x-yonga-model': 'mock-2' });
      assert.equal(r1.status, 200);
      assert.equal(ikinciSohbet(), 1);
      // "otomatik" = seçim yok
      await chatStream(gw.url, { model: 'sohbet', messages: user('otomatik') }, { 'x-yonga-model': 'otomatik' });
      assert.equal(ikinciSohbet(), 1);
      // bilinmeyen model: 400, seçilebilenler listelenir
      const bad = await fetch(`${gw.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-yonga-model': 'yok-boyle' },
        body: JSON.stringify({ model: 'sohbet', messages: user('x') }),
      });
      assert.equal(bad.status, 400);
      assert.match(((await bad.json()) as { error: { message: string } }).error.message, /mock-2/);

      // Web sohbeti: gövdede model
      const conv = await gw.admin<{ id: string }>('POST', '/api/conversations', { profileId: 'sohbet' });
      const send = (model: string) =>
        fetch(`${gw.url}/api/conversations/${conv.json.id}/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'web', profileId: 'sohbet', model }),
        });
      assert.match(await (await send('mock-2')).text(), /"type":"done"/);
      assert.equal(ikinciSohbet(), 2);
      const yok = await send('yok-boyle');
      assert.equal(yok.status, 400);
      // devre dışı sunucu seçilemez
      await gw.admin('PATCH', `/api/admin/backends/${id2}`, { enabled: false });
      assert.ok(!((await (await fetch(`${gw.url}/api/modeller`)).json()) as SecilebilirModel[]).some((m) => m.ad === 'mock-2'));
    } finally {
      await gw.setChain('hizli', [backendId]);
      await gw.admin('DELETE', `/api/admin/backends/${id2}`);
      await gw.admin('PATCH', `/api/admin/backends/${backendId}`, { etiket: '' });
      await ikinci.close();
    }
  });
});

describe('Yönetim → Sunucu', () => {
  test('denetleyici yokken: sistem bilgisi var, yeniden başlatma reddedilir, yetkisiz istek reddedilir', async () => {
    const r = await gw.admin<SunucuDurumu>('GET', '/api/admin/sunucu');
    assert.equal(r.status, 200);
    assert.equal(r.json.denetleyici, null);
    assert.equal(r.json.sistem.gpuHata, 'GPU bulunamadı');
    assert.ok(r.json.sistem.ramToplamMiB > 0);
    assert.ok(r.json.sistem.disk && r.json.sistem.disk.toplamMiB > 0);
    assert.deepEqual(r.json.gunlukler, []);
    const restart = await gw.admin('POST', '/api/admin/sunucu/yeniden-baslat', { hedef: 'gateway' });
    assert.equal(restart.status, 409);
    const anon = await fetch(`${gw.url}/api/admin/sunucu`);
    assert.equal(anon.status, 401);
  });

  test('sahte denetleyici dosyalarıyla: motorlar, günlük, komutlar, router modelleri', async () => {
    const dir = gw.supervisorDir;
    mkdirSync(path.join(dir, 'gunluk'), { recursive: true });
    writeFileSync(
      path.join(dir, 'denetleyici.json'),
      JSON.stringify({
        pid: process.pid,
        durum: 'calisiyor',
        surum: '0.6.0',
        hazir: true,
        cocukPid: process.pid,
        port: 8780,
        gorev: true,
        baslangic: new Date().toISOString(),
        yenidenBaslatma: 0,
        sonHata: null,
        guncelleme: new Date().toISOString(),
        motorlar: [
          { ad: 'ana', pid: 4242, durum: 'calisiyor', port: mock.port, router: true, yenidenBaslatma: 1, sonHata: 'çıktı (kod 1)', baslama: new Date().toISOString(), exe: 'llama-server.exe' },
          { ad: 'gomme', pid: null, durum: 'durdu', port: 1, router: false, yenidenBaslatma: 0, sonHata: null, baslama: null, exe: 'llama-server.exe' },
        ],
      }),
    );
    const lines = Array.from({ length: 300 }, (_, i) => `satır ${i + 1}`).join('\r\n') + '\r\n';
    writeFileSync(path.join(dir, 'gunluk', 'gateway-20261206.log'), lines);
    writeFileSync(path.join(dir, 'gunluk', 'motor-ana-20261206.log'), 'motor başladı\n');

    const r = await gw.admin<SunucuDurumu>('GET', '/api/admin/sunucu');
    assert.ok(r.json.denetleyici);
    assert.equal(r.json.denetleyici.calisiyor, true);
    assert.equal(r.json.denetleyici.surum, '0.6.0');
    assert.deepEqual(
      r.json.denetleyici.motorlar.map((m) => [m.ad, m.durum, m.router]),
      [
        ['ana', 'calisiyor', true],
        ['gomme', 'durdu', false],
      ],
    );
    assert.deepEqual(r.json.gunlukler.map((g) => g.ad).sort(), ['gateway-20261206.log', 'motor-ana-20261206.log']);

    const tail = await gw.admin<{ satirlar: string[] }>('GET', '/api/admin/sunucu/gunluk?dosya=gateway-20261206.log');
    assert.equal(tail.json.satirlar.length, 200);
    assert.equal(tail.json.satirlar.at(-1), 'satır 300');
    assert.equal(tail.json.satirlar[0], 'satır 101');
    assert.equal((await gw.admin('GET', '/api/admin/sunucu/gunluk?dosya=..%2Fdenetleyici.json')).status, 404);

    // Komutlar: atomik dosya, önceki komut alınmadıysa ikincisi reddedilir.
    const komut = path.join(dir, 'komut');
    assert.equal((await gw.admin('POST', '/api/admin/sunucu/yeniden-baslat', { hedef: 'gateway' })).status, 200);
    assert.equal(readFileSync(komut, 'utf8'), 'yeniden-baslat');
    assert.ok(!existsSync(`${komut}.tmp`));
    assert.equal((await gw.admin('POST', '/api/admin/sunucu/yeniden-baslat', { hedef: 'motor', ad: 'ana' })).status, 409);
    rmSync(komut);
    assert.equal((await gw.admin('POST', '/api/admin/sunucu/yeniden-baslat', { hedef: 'motor', ad: 'ana' })).status, 200);
    assert.equal(readFileSync(komut, 'utf8'), 'motor-yeniden-baslat ana');
    rmSync(komut);
    assert.equal((await gw.admin('POST', '/api/admin/sunucu/yeniden-baslat', { hedef: 'motor', ad: 'yok' })).status, 404);
    const audit = await gw.admin<{ detail: string }[]>('GET', '/api/admin/audit?q=sunucu.yeniden-baslat');
    assert.deepEqual(audit.json.map((a) => a.detail).sort(), ['Gateway', 'motor ana']);

    // Router modelleri: denetleyicideki router motorunun portundan.
    const m = await gw.admin<RouterBilgisi[]>('GET', '/api/admin/sunucu/modeller');
    assert.equal(m.json.length, 1);
    assert.equal(m.json[0]!.ad, 'ana');
    assert.equal(m.json[0]!.kaynak, 'motor');
    assert.deepEqual(
      m.json[0]!.modeller.map((x) => [x.id, x.durum]),
      [
        ['mock-model', 'loaded'],
        ['mock-buyuk', 'unloaded'],
      ],
    );
    const load = await gw.admin('POST', '/api/admin/sunucu/model', { kok: m.json[0]!.kok, model: 'mock-buyuk', islem: 'yukle' });
    assert.equal(load.status, 200);
    const m2 = await gw.admin<RouterBilgisi[]>('GET', '/api/admin/sunucu/modeller');
    assert.equal(m2.json[0]!.modeller.find((x) => x.id === 'mock-buyuk')!.durum, 'loaded');
    // Bilinmeyen adrese istek attırılamaz.
    assert.equal((await gw.admin('POST', '/api/admin/sunucu/model', { kok: 'http://10.9.9.9:1', model: 'x', islem: 'yukle' })).status, 404);

    // Bayat durum dosyası: denetleyici çalışmıyor sayılır.
    const st = JSON.parse(readFileSync(path.join(dir, 'denetleyici.json'), 'utf8')) as Record<string, unknown>;
    st.guncelleme = new Date(Date.now() - 60_000).toISOString();
    writeFileSync(path.join(dir, 'denetleyici.json'), JSON.stringify(st));
    const stale = await gw.admin<SunucuDurumu>('GET', '/api/admin/sunucu');
    assert.equal(stale.json.denetleyici!.calisiyor, false);
    assert.equal((await gw.admin('POST', '/api/admin/sunucu/yeniden-baslat', { hedef: 'gateway' })).status, 409);
  });
});

describe('model atanmamış', () => {
  test('zinciri boş profil 503 + code model_atanmamis döndürür (istemci yeniden denemez)', async () => {
    await gw.setChain('hizli', []);
    try {
      const r = await fetch(`${gw.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'hizli', messages: user('x') }),
      });
      assert.equal(r.status, 503);
      const j = (await r.json()) as { error: { code?: string; message: string } };
      assert.equal(j.error.code, 'model_atanmamis');
      assert.match(j.error.message, /hizli/);
    } finally {
      await gw.setChain('hizli', [backendId]);
    }
  });
});
