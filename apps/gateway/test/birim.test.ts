// Gateway birim testleri: profil ayarları, kuyruk, düşünme bekçisi, nvidia-smi ayrıştırma.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAyarlar, BOS_AYARLAR, mergeDefaults, overlay, prepareRequest } from '../src/profil.ts';
import { Kuyruk } from '../src/kuyruk.ts';
import { DusunmeBekcisi } from '../src/akis.ts';
import { parseNvidiaSmi } from '../src/sunucu.ts';
import { rootOf } from '../src/baglam.ts';

test('varsayılanlar derin birleşir, istemcinin alanı kazanır', () => {
  const body = { temperature: 0.9, chat_template_kwargs: { a: 1 }, messages: [] };
  const out = mergeDefaults(body, { temperature: 0.2, top_k: 20, chat_template_kwargs: { a: 2, b: 3 } });
  assert.deepEqual(out, { temperature: 0.9, top_k: 20, chat_template_kwargs: { a: 1, b: 3 }, messages: [] });
  assert.deepEqual(overlay({ x: { a: 1, b: 2 }, y: 1 }, { x: { b: 9 }, z: 3 }), { x: { a: 1, b: 9 }, y: 1, z: 3 });
});

test('düşünme bütçesi: 0 kapatır, >0 akışta reasoning_control, akışsızda bütçe yok', () => {
  const base = { varsayilanBaslikSn: 300, varsayilanDurmaSn: 300, chat: true };
  const kapali = prepareRequest({ ...BOS_AYARLAR, dusunmeButcesi: 0 }, { stream: true }, { ...base, yuksek: false });
  assert.deepEqual(kapali.body.chat_template_kwargs, { enable_thinking: false });
  assert.equal(kapali.butce, null);

  const sinirli = prepareRequest({ ...BOS_AYARLAR, dusunmeButcesi: 100, yuksekDusunmeButcesi: -1 }, { stream: true }, { ...base, yuksek: false });
  assert.equal(sinirli.body.reasoning_control, true);
  assert.equal(sinirli.butce, 100);

  const yuksek = prepareRequest({ ...BOS_AYARLAR, dusunmeButcesi: 100, yuksekDusunmeButcesi: -1 }, { stream: true }, { ...base, yuksek: true });
  assert.equal(yuksek.body.reasoning_control, undefined);
  assert.equal(yuksek.butce, null);

  const akissiz = prepareRequest({ ...BOS_AYARLAR, dusunmeButcesi: 100 }, { stream: false }, { ...base, yuksek: false });
  assert.equal(akissiz.butce, null);
  assert.equal(akissiz.body.reasoning_control, undefined);

  // İstemci düşünmeyi kendisi açtıysa (enable_thinking: true) bütçe 0 bile olsa dokunulmaz.
  const istemci = prepareRequest({ ...BOS_AYARLAR, dusunmeButcesi: 0 }, { chat_template_kwargs: { enable_thinking: true } }, { ...base, yuksek: false });
  assert.deepEqual(istemci.body.chat_template_kwargs, { enable_thinking: true });

  // Zaman aşımları: profilde yoksa genel değerler.
  assert.equal(kapali.baslikMs, 300_000);
  const zaman = prepareRequest({ ...BOS_AYARLAR, baslikZamanAsimiSn: 3600, durmaZamanAsimiSn: 0 }, {}, { ...base, yuksek: false });
  assert.equal(zaman.baslikMs, 3_600_000);
  assert.equal(zaman.durmaMs, 0);
});

test('ayar doğrulama: eksik alan değişmez, null temizler, hatalı değer reddedilir', () => {
  const cur = { ...BOS_AYARLAR, dusunmeButcesi: 4096, varsayilan: { temperature: 0.6 } };
  const next = applyAyarlar(cur, { yuksekDusunmeButcesi: 16384, varsayilan: null });
  assert.ok(typeof next !== 'string');
  assert.equal(next.dusunmeButcesi, 4096);
  assert.equal(next.yuksekDusunmeButcesi, 16384);
  assert.deepEqual(next.varsayilan, {});
  assert.match(applyAyarlar(cur, { dusunmeButcesi: -5 }) as string, /0 = düşünme kapalı/);
  assert.match(applyAyarlar(cur, { varsayilan: [1] }) as string, /JSON nesnesi/);
  assert.match(applyAyarlar(cur, { varsayilan: { model: 'x' } }) as string, /"model"/);
  assert.match(applyAyarlar(cur, { baslikZamanAsimiSn: 1.5 }) as string, /tam sayı/);
});

const hic = new AbortController().signal;
const talep = (hat: string, sunucu: number, model: string, limit: number, oncelik: 'etkilesimli' | 'arka-plan' = 'etkilesimli', signal = hic, bekliyor?: (s: string) => void) => ({
  hat,
  sunucu,
  model,
  limit,
  oncelik,
  signal,
  bekliyor,
});
const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('kuyruk: sınır, öncelik ve iptal', async () => {
  const k = new Kuyruk();
  const r1 = await k.acquire(talep('h', 1, 'm', 1));
  const order: string[] = [];
  const bg = k.acquire(talep('h', 1, 'm', 1, 'arka-plan')).then((r) => (order.push('arka-plan'), r));
  const ac = new AbortController();
  const dropped = k.acquire(talep('h', 1, 'm', 1, 'etkilesimli', ac.signal)).then(
    () => order.push('iptal-edilen'),
    () => 'reddedildi',
  );
  const notlar: string[] = [];
  const fg = k.acquire(talep('h', 1, 'm', 1, 'etkilesimli', hic, (s) => notlar.push(s))).then((r) => (order.push('etkilesimli'), r));
  const d = k.durum(1);
  assert.deepEqual([d.aktif, d.bekleyen, d.bekleyenArkaPlan], [1, 3, 1]);
  assert.match(d.not ?? '', /dolu \(1\/1/);
  assert.equal(notlar.length, 1);
  ac.abort(new Error('istemci ayrıldı'));
  assert.equal(await dropped, 'reddedildi');
  assert.equal(k.durum(1).bekleyen, 2);
  r1();
  r1(); // ikinci çağrı zararsız
  const r2 = await fg;
  assert.deepEqual(order, ['etkilesimli']);
  r2();
  const r3 = await bg;
  assert.deepEqual(order, ['etkilesimli', 'arka-plan']);
  r3();
  assert.deepEqual(k.durum(1), { aktif: 0, bekleyen: 0, bekleyenArkaPlan: 0, not: null });
  // 0 = sınırsız; sınır yönetimden değişince bekleyen geçer.
  const a = await k.acquire(talep('h2', 2, 'm', 0));
  const b = await k.acquire(talep('h2', 2, 'm', 0));
  assert.equal(k.durum(2).aktif, 2);
  let gecti = false;
  const c = k.acquire(talep('h3', 3, 'm', 1));
  const r4 = await c;
  const e = k.acquire(talep('h3', 3, 'm', 1)).then((r) => ((gecti = true), r));
  await bekle(5);
  assert.equal(gecti, false);
  k.setLimit(3, 2);
  (await e)();
  r4();
  a();
  b();
});

test('kuyruk: aynı router hattında model değişimi çalışanlar bitene dek bekler', async () => {
  let yuklu = new Set(['ana']);
  let sorgu = 0;
  const k = new Kuyruk(async () => (sorgu++, yuklu));
  const sira: string[] = [];
  // Derin iş (arka plan) çalışıyor; router'da yalnızca derin yüklü.
  yuklu = new Set(['derin']);
  const derin = await k.acquire(talep('router', 2, 'derin', 1, 'arka-plan'));
  const notlar: string[] = [];
  const ana1 = k.acquire(talep('router', 1, 'ana', 2, 'etkilesimli', hic, (s) => notlar.push(s))).then((r) => (sira.push('ana1'), r));
  const ana2 = k.acquire(talep('router', 1, 'ana', 2)).then((r) => (sira.push('ana2'), r));
  const derin2 = k.acquire(talep('router', 2, 'derin', 1, 'arka-plan')).then((r) => (sira.push('derin2'), r));
  await bekle(20);
  assert.deepEqual(sira, [], 'derin çalışırken ana yüklenmez');
  assert.ok(sorgu >= 1, 'router a soruldu');
  assert.match(notlar.at(-1) ?? '', /"derin" \(1 istek\) çalışıyor; bitince "ana" yüklenecek/);
  assert.deepEqual(k.hatDurumu('router'), { calisan: { derin: 1 }, bekleyen: 3 });
  assert.match(k.durum(1).not ?? '', /bitince "ana"/);
  // Derin bitti: ana istekleri (etkileşimli, önde) birlikte geçer; derin2 ana bitene dek bekler.
  derin();
  const [a1, a2] = await Promise.all([ana1, ana2]);
  await bekle(20);
  assert.deepEqual(sira, ['ana1', 'ana2']);
  a1();
  a2();
  (await derin2)();
  assert.deepEqual(sira, ['ana1', 'ana2', 'derin2']);
  assert.deepEqual(k.hatDurumu('router'), { calisan: {}, bekleyen: 0 });
});

test('kuyruk: istenen model router\'da zaten yüklüyse (models-max 2) beklemez; router değilse kısıt yok', async () => {
  const k = new Kuyruk(async (hat) => (hat === 'router' ? new Set(['ana', 'derin']) : null), { gecisMs: 0 });
  const derin = await k.acquire(talep('router', 2, 'derin', 1, 'arka-plan'));
  const ana = await k.acquire(talep('router', 1, 'ana', 1));
  assert.deepEqual(k.hatDurumu('router').calisan, { derin: 1, ana: 1 });
  derin();
  ana();
  const x = await k.acquire(talep('vllm', 3, 'a', 0));
  const y = await k.acquire(talep('vllm', 4, 'b', 0));
  x();
  y();
  // Sağlayıcı yoksa (eski davranış) farklı modeller birbirini beklemez.
  const k2 = new Kuyruk();
  const p = await k2.acquire(talep('router', 1, 'ana', 1));
  const q = await k2.acquire(talep('router', 2, 'derin', 1));
  p();
  q();
});

test('düşünme bekçisi: parça ve karakter sayar, bir kez keser, yanıt başlayınca durur', () => {
  const enc = new TextEncoder();
  const sse = (o: unknown) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);
  const kesilen: string[] = [];
  const b = new DusunmeBekcisi(10, (id) => kesilen.push(id));
  b.feed(sse({ id: 'c1', choices: [{ delta: { role: 'assistant' } }] }));
  // 8 karakter = 2 token tahmini; parça sayısı 1
  b.feed(sse({ id: 'c1', choices: [{ delta: { reasoning_content: 'abcdefgh' } }] }));
  assert.equal(b.tahmin, 2);
  // Uzun parça: 40 karakter → toplam 48/4 = 12 ≥ 10
  const half = `data: ${JSON.stringify({ id: 'c1', choices: [{ delta: { reasoning: 'x'.repeat(40) } }] })}\n\n`;
  b.feed(enc.encode(half.slice(0, 20)));
  assert.equal(kesilen.length, 0);
  b.feed(enc.encode(half.slice(20)));
  assert.deepEqual(kesilen, ['c1']);
  b.feed(sse({ id: 'c1', choices: [{ delta: { reasoning_content: 'yyyy' } }] }));
  assert.deepEqual(kesilen, ['c1']);

  const c = new DusunmeBekcisi(3, (id) => kesilen.push(id));
  c.feed(sse({ id: 'c2', choices: [{ delta: { content: 'yanıt' } }] }));
  for (let i = 0; i < 10; i++) c.feed(sse({ id: 'c2', choices: [{ delta: { reasoning_content: 'z' } }] }));
  assert.deepEqual(kesilen, ['c1']);
});

test('nvidia-smi çıktısı ve llama-server kökü', () => {
  const g = parseNvidiaSmi('NVIDIA GeForce RTX 4070 Laptop GPU, 6123, 8188, 61, 97\r\nNVIDIA RTX 6000, [N/A], 98304, 40, 0\n');
  assert.equal(g.length, 2);
  assert.deepEqual(g[0], { ad: 'NVIDIA GeForce RTX 4070 Laptop GPU', bellekKullanilanMiB: 6123, bellekToplamMiB: 8188, sicaklikC: 61, kullanimYuzde: 97 });
  assert.equal(g[1]!.bellekKullanilanMiB, null);
  assert.equal(rootOf('http://127.0.0.1:8800/v1/'), 'http://127.0.0.1:8800');
  assert.equal(rootOf('http://10.0.0.5:8000'), 'http://10.0.0.5:8000');
});
