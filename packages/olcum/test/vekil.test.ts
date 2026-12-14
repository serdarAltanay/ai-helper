// Kayıt vekili: OpenAI uyumlu geçiş (token kaydı, model yeniden yazma), usage yokken tahmin, Claude çevirisi
// (sahte Anthropic sunucusu — gerçek API asla çağrılmaz) ve --json çıktısı ayrıştırma.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { ajanCiktisiniAyristir } from '../src/ajanCikti.ts';
import { hedefCoz as hedefCozHam, type Hedef, type HedefSecenekleri } from '../src/hedef.ts';

const hedefCoz = (s: string, o?: HedefSecenekleri) => hedefCozHam(s, o) as Exclude<Hedef, { tur: 'claude-code' }>;
type Kullanim = { prompt_tokens: number; completion_tokens: number };
import { sahteModelBaslat } from '../src/sahte.ts';
import { KayitVekili } from '../src/vekil.ts';

/** Vekile OpenAI akış isteği; içerik, araç çağrıları ve usage döner. */
async function sohbet(url: string, body: Record<string, unknown>) {
  const r = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const metin = await r.text();
  if (body.stream !== true) return { durum: r.status, json: JSON.parse(metin) as Record<string, unknown>, icerik: '', dusunce: '', araclar: [] as { id: string; ad: string; arg: string }[], usage: null as Kullanim | null, bitis: null };
  let icerik = '';
  let dusunce = '';
  let usage: Kullanim | null = null;
  let bitis: string | null = null;
  const araclar: { id: string; ad: string; arg: string }[] = [];
  for (const s of metin.split('\n')) {
    if (!s.startsWith('data: ') || s === 'data: [DONE]') continue;
    const j = JSON.parse(s.slice(6)) as { choices?: { delta?: Record<string, unknown>; finish_reason?: string | null }[]; usage?: Kullanim };
    if (j.usage) usage = j.usage;
    const c = j.choices?.[0];
    if (c?.finish_reason) bitis = c.finish_reason;
    const d = c?.delta ?? {};
    if (typeof d.content === 'string') icerik += d.content;
    if (typeof d.reasoning_content === 'string') dusunce += d.reasoning_content;
    for (const t of (d.tool_calls ?? []) as { index: number; id?: string; function?: { name?: string; arguments?: string } }[]) {
      const a = (araclar[t.index] ??= { id: '', ad: '', arg: '' });
      if (t.id) a.id = t.id;
      if (t.function?.name) a.ad += t.function.name;
      if (t.function?.arguments) a.arg += t.function.arguments;
    }
  }
  return { durum: r.status, json: null, icerik, dusunce, araclar, usage, bitis };
}

describe('kayıt vekili — OpenAI uyumlu geçiş', () => {
  const kapat: (() => Promise<void>)[] = [];
  after(async () => {
    for (const k of kapat) await k();
  });

  it('akışı geçirir, modeli yeniden yazar, usage kaydeder', async () => {
    const model = await sahteModelBaslat({ senaryo: [{ icerik: 'merhaba dünya', istem: 120, uretim: 7 }] });
    kapat.push(model.kapat);
    const dosya = path.join(mkdtempSync(path.join(os.tmpdir(), 'olcum-vekil-')), 'vekil.jsonl');
    const v = new KayitVekili({ hedef: hedefCoz(`openai:${model.url}/v1#gercek-model`), baglam: 16384, efor: 'hizli', kayitDosyasi: dosya });
    const url = await v.baslat();
    kapat.push(() => v.durdur());

    const saglik = (await (await fetch(`${url}/api/health`)).json()) as { ok: boolean };
    assert.equal(saglik.ok, true);
    const modeller = (await (await fetch(`${url}/v1/models`)).json()) as { data: { id: string; context_length: number }[] };
    assert.ok(modeller.data.every((m) => m.context_length === 16384));
    assert.ok(modeller.data.some((m) => m.id === 'gercek-model'));
    const rag = (await (await fetch(`${url}/api/rag/search`, { method: 'POST', body: '{"q":"x"}' })).json()) as { hits: unknown[] };
    assert.deepEqual(rag.hits, []);

    const r = await sohbet(url, { model: 'ajan', messages: [{ role: 'user', content: 'selam' }], stream: true });
    assert.equal(r.icerik, 'merhaba dünya');
    assert.deepEqual(r.usage && [r.usage.prompt_tokens, r.usage.completion_tokens], [120, 7]);
    // Sahte modele giden istek: model yeniden yazıldı, usage istendi.
    const giden = model.istekler[0]!;
    assert.equal(giden.model, 'gercek-model');
    assert.deepEqual(giden.stream_options, { include_usage: true });

    const oz = v.ozet();
    assert.equal(oz.cagri, 1);
    assert.equal(oz.istem, 120);
    assert.equal(oz.uretim, 7);
    assert.equal(oz.tahmini, false);
    assert.equal(oz.maliyetUsd, null);
    assert.equal(v.kayitlar[0]!.istenen, 'ajan');
    assert.equal(v.kayitlar[0]!.bitis, 'stop');
    assert.ok(v.kayitlar[0]!.ilkTokenMs !== null);
    const satirlar = readFileSync(dosya, 'utf8').trim().split('\n');
    assert.equal(satirlar.length, 1);
    assert.equal((JSON.parse(satirlar[0]!) as { uretim: number }).uretim, 7);
  });

  it('usage yoksa token sayısını tahmin eder ve işaretler; araç çağrılarını geçirir', async () => {
    const model = await sahteModelBaslat({ usageYok: true, senaryo: [{ araclar: [{ ad: 'write_file', argumanlar: { path: 'a.c', content: 'int x;' } }] }] });
    kapat.push(model.kapat);
    const v = new KayitVekili({ hedef: hedefCoz(`openai:${model.url}/v1#m`), baglam: 8192 });
    const url = await v.baslat();
    kapat.push(() => v.durdur());
    const r = await sohbet(url, { model: 'ajan', messages: [{ role: 'user', content: 'x'.repeat(400) }], stream: true });
    assert.equal(r.bitis, 'tool_calls');
    assert.equal(r.araclar[0]!.ad, 'write_file');
    assert.deepEqual(JSON.parse(r.araclar[0]!.arg), { path: 'a.c', content: 'int x;' });
    const oz = v.ozet();
    assert.equal(oz.tahmini, true);
    assert.ok(oz.istem > 50, `istem tahmini: ${oz.istem}`);
  });

  it('Ollama hedefinde options.num_ctx eklenir; hata yanıtı kaydedilir', async () => {
    const model = await sahteModelBaslat({ senaryo: [{ icerik: 'ok' }, { hata: { durum: 500, mesaj: 'patladı' } }] });
    kapat.push(model.kapat);
    const v = new KayitVekili({ hedef: hedefCoz('ollama:qwen3.5:9b', { ollamaUrl: `${model.url}/v1` }), baglam: 32768, ollamaNumCtx: 32768 });
    const url = await v.baslat();
    kapat.push(() => v.durdur());
    await sohbet(url, { model: 'ajan', messages: [{ role: 'user', content: 'a' }], stream: true });
    assert.equal(model.istekler[0]!.model, 'qwen3.5:9b');
    assert.deepEqual((model.istekler[0]!.options as { num_ctx: number }).num_ctx, 32768);
    const r2 = await sohbet(url, { model: 'ajan', messages: [{ role: 'user', content: 'b' }], stream: true });
    assert.equal(r2.durum, 500);
    assert.equal(v.ozet().hataliCagri, 1);
  });
});

// ---------------------------------------------------------------- sahte Anthropic

interface AnthropicIstegi {
  basliklar: IncomingHttpHeaders;
  govde: Record<string, unknown>;
}

async function sahteAnthropic(yanitlar: string[][]) {
  const istekler: AnthropicIstegi[] = [];
  const server = createServer((req, res) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (s += c));
    req.on('end', () => {
      if (req.url !== '/v1/messages') {
        res.writeHead(404).end();
        return;
      }
      istekler.push({ basliklar: req.headers, govde: JSON.parse(s) as Record<string, unknown> });
      const olaylar = yanitlar[Math.min(istekler.length - 1, yanitlar.length - 1)]!;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const o of olaylar) {
        const j = JSON.parse(o) as { type: string };
        res.write(`event: ${j.type}\ndata: ${o}\n\n`);
      }
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    istekler,
    kapat: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const ilkYanit = [
  { type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'dosyayı yazmalıyım' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'imza-1' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'write_file', input: {} } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"path":"a.c",' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"content":"int x;"}' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 50 } },
  { type: 'message_stop' },
].map((x) => JSON.stringify(x));

const ikinciYanit = [
  { type: 'message_start', message: { id: 'msg_2', usage: { input_tokens: 20, cache_read_input_tokens: 1300, cache_creation_input_tokens: 0, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Bitti.' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } },
  { type: 'message_stop' },
].map((x) => JSON.stringify(x));

describe('kayıt vekili — Claude çevirisi (sahte Anthropic sunucusu)', () => {
  it('başlıklar, düşünme bloğu geri gönderimi, temperature yok, maliyet', async () => {
    const api = await sahteAnthropic([ilkYanit, ikinciYanit]);
    const v = new KayitVekili({ hedef: hedefCoz('claude:claude-opus-5-5', { anthropicUrl: api.url }), baglam: 200000, efor: 'yuksek', claudeAnahtar: 'test-anahtari-sahte' });
    const url = await v.baslat();
    try {
      const mesajlar: Record<string, unknown>[] = [
        { role: 'system', content: 'Sen bir gömülü C ajanısın.' },
        { role: 'user', content: 'a.c yaz' },
      ];
      const araclar = [{ type: 'function', function: { name: 'write_file', description: 'dosya yaz', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } } } } }];
      const r1 = await sohbet(url, { model: 'ajan', messages: mesajlar, tools: araclar, stream: true, temperature: 0.2, max_tokens: 4096 });
      assert.equal(r1.durum, 200);
      assert.equal(r1.bitis, 'tool_calls');
      assert.equal(r1.dusunce, 'dosyayı yazmalıyım');
      assert.equal(r1.araclar[0]!.id, 'toolu_1');
      assert.deepEqual(JSON.parse(r1.araclar[0]!.arg), { path: 'a.c', content: 'int x;' });
      assert.deepEqual(r1.usage && [r1.usage.prompt_tokens, r1.usage.completion_tokens], [1300, 50]);

      const i1 = api.istekler[0]!;
      assert.equal(i1.basliklar['x-api-key'], 'test-anahtari-sahte');
      assert.equal(i1.basliklar['anthropic-version'], '2026-10-21');
      assert.match(String(i1.basliklar['anthropic-beta']), /thinking-binding-controls-2026-08-01/);
      assert.doesNotMatch(String(i1.basliklar['anthropic-beta']), /server-side-fallback/);
      assert.equal(i1.govde.model, 'claude-opus-5-5');
      assert.equal(i1.govde.temperature, undefined);
      assert.equal(i1.govde.stream, true);
      assert.equal(i1.govde.fallbacks, undefined);
      assert.deepEqual(i1.govde.thinking, { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
      assert.deepEqual(i1.govde.output_config, { effort: 'high' });
      assert.ok(Number(i1.govde.max_tokens) >= 16000);
      assert.match(JSON.stringify(i1.govde.system), /gömülü C ajanı/);
      assert.equal((i1.govde.tools as { name: string }[])[0]!.name, 'write_file');

      // İkinci tur: ajan OpenAI biçiminde geçmişi gönderir; vekil imzalı düşünme bloğunu geri koymalı.
      mesajlar.push({ role: 'assistant', content: '', tool_calls: [{ id: 'toolu_1', type: 'function', function: { name: 'write_file', arguments: r1.araclar[0]!.arg } }] });
      mesajlar.push({ role: 'tool', tool_call_id: 'toolu_1', content: 'yazıldı' });
      const r2 = await sohbet(url, { model: 'ajan', messages: mesajlar, tools: araclar, stream: true });
      assert.equal(r2.icerik, 'Bitti.');
      assert.equal(r2.bitis, 'stop');
      const gecmis = api.istekler[1]!.govde.messages as { role: string; content: Record<string, unknown>[] }[];
      const asistan = gecmis.find((m) => m.role === 'assistant')!;
      assert.deepEqual(asistan.content[0], { type: 'thinking', thinking: 'dosyayı yazmalıyım', signature: 'imza-1' });
      assert.equal(asistan.content[1]!.type, 'tool_use');
      assert.equal(asistan.content[1]!.id, 'toolu_1');
      const sonuc = gecmis[gecmis.length - 1]!;
      assert.equal(sonuc.role, 'user');
      assert.equal(sonuc.content[0]!.type, 'tool_result');
      assert.equal(sonuc.content[0]!.tool_use_id, 'toolu_1');

      const oz = v.ozet();
      assert.equal(oz.cagri, 2);
      assert.equal(oz.onbellekOkuma, 2300);
      assert.equal(oz.onbellekYazma, 200);
      // opus-5-5: girdi 4, okuma 0.2, yazma 5, çıktı 20 $/M
      const beklenen = (120 * 4 + 2300 * 0.2 + 200 * 5 + 54 * 20) / 1e6;
      assert.ok(Math.abs(oz.maliyetUsd! - beklenen) < 1e-12, `${oz.maliyetUsd} ≠ ${beklenen}`);
    } finally {
      await v.durdur();
      await api.kapat();
    }
  });

  it('anahtar yoksa 401 döner, API çağrılmaz; --claude-yedek betayı ekler', async () => {
    const api = await sahteAnthropic([ikinciYanit]);
    const anahtarsiz = new KayitVekili({ hedef: hedefCoz('claude:claude-sonnet-5-5', { anthropicUrl: api.url }), baglam: 200000 });
    const u1 = await anahtarsiz.baslat();
    const yedekli = new KayitVekili({ hedef: hedefCoz('claude:claude-sonnet-5-5', { anthropicUrl: api.url }), baglam: 200000, claudeAnahtar: 'x', claudeYedek: true });
    const u2 = await yedekli.baslat();
    try {
      const r = await sohbet(u1, { model: 'ajan', messages: [{ role: 'user', content: 'a' }], stream: true });
      assert.equal(r.durum, 401);
      assert.equal(api.istekler.length, 0);
      const r2 = await sohbet(u2, { model: 'ajan', messages: [{ role: 'user', content: 'a' }], stream: false });
      assert.equal(r2.durum, 200);
      assert.equal(((r2.json!.choices as { message: { content: string } }[])[0]!).message.content, 'Bitti.');
      assert.match(String(api.istekler[0]!.basliklar['anthropic-beta']), /server-side-fallback-2026-07-01/);
      assert.equal(api.istekler[0]!.govde.fallbacks, 'default');
    } finally {
      await anahtarsiz.durdur();
      await yedekli.durdur();
      await api.kapat();
    }
  });
});

describe('yonga --json çıktısı', () => {
  it('olaylar, araç hataları, izin retleri ve özet satırı', () => {
    const metin = [
      '{"t":"session","id":"s1"}',
      '{"t":"delta","text":"x"}',
      'json olmayan satır',
      '{"t":"tool_result","id":"1","name":"write_file","ok":true,"denied":false,"output":""}',
      '{"t":"tool_result","id":"2","name":"run","ok":false,"denied":false,"output":"çıkış 1"}',
      '{"t":"tool_result","id":"3","name":"run","ok":false,"denied":true,"output":""}',
      '{"t":"error","message":"model zaman aşımı"}',
      '{"tur":"ozet","basari":true,"adim":4,"token":{"istem":1200,"uretim":300},"sureMs":5000,"degisenDosyalar":["src/a.c"],"oturum":"s1"}',
    ].join('\r\n');
    const a = ajanCiktisiniAyristir(metin);
    assert.equal(a.olay, 7);
    assert.equal(a.jsonOlmayan, 1);
    assert.equal(a.aracCagrisi, 3);
    assert.equal(a.aracHatasi, 1);
    assert.equal(a.izinReddi, 1);
    assert.deepEqual(a.hatalar, ['model zaman aşımı']);
    assert.deepEqual(a.ozet, { basari: true, adim: 4, token: { istem: 1200, uretim: 300 }, sureMs: 5000, degisenDosyalar: ['src/a.c'], oturum: 's1' });
  });
  it('özet yoksa null; hata alanı korunur', () => {
    assert.equal(ajanCiktisiniAyristir('{"t":"session"}').ozet, null);
    assert.equal(ajanCiktisiniAyristir('{"tur":"ozet","basari":false,"hata":"adım sınırı"}').ozet!.hata, 'adım sınırı');
  });
});
