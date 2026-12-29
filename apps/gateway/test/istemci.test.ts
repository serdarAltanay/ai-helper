// İstemci anahtarı: geçmiş IP'ye değil istemciye bağlıdır (istemci.ts) ve HTTP uçları.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ConversationSummary, IstemciBilgisi, Me } from '@yonga/protocol';
import { openDb, type Db } from '../src/db.ts';
import { IstemciDeposu, type Sahip } from '../src/istemci.ts';
import { startGateway, type TestGateway } from './yardimci.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

function depo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'yonga-ist-'));
  const db = openDb(dir);
  const saat = { t: 1_800_000_000_000 };
  const d = new IstemciDeposu(db, () => saat.t);
  let n = 0;
  const sohbet = (ip: string, s: Sahip | null) => {
    const id = `s${++n}`;
    db.prepare('INSERT INTO conversations (id, title, profile_id, owner_ip, istemci_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, id, 'sohbet', ip, s?.istemciId ?? null, 'x', 'x');
    return id;
  };
  const liste = (s: Sahip) => {
    const k = d.kosul(s);
    return (db.prepare(`SELECT id FROM conversations WHERE ${k.sql} ORDER BY id`).all(...k.args) as { id: string }[]).map((r) => r.id);
  };
  return { db, d, saat, sohbet, liste, kapat: () => (db.close(), rmSync(dir, { recursive: true, force: true })) };
}
const say = (db: Db, t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;

test('adres değişse de aynı anahtar aynı geçmişi görür; başka anahtar görmez', () => {
  const x = depo();
  try {
    const s1 = x.d.tani('10.0.0.5', { baslik: A, ad: 'PC-A' });
    const id = x.sohbet('10.0.0.5', s1);
    const s2 = x.d.tani('10.0.0.77', { baslik: A, ad: 'PC-A' });
    assert.equal(s2.istemciId, s1.istemciId);
    assert.deepEqual(x.liste(s2), [id]);
    // Aynı adrese sonradan gelen başka bilgisayar (kendi ajan anahtarıyla)
    const b = x.d.tani('10.0.0.5', { baslik: B, ad: 'PC-B' });
    assert.notEqual(b.istemciId, s1.istemciId);
    assert.deepEqual(x.liste(b), []);
    assert.equal(b.ad, 'PC-B');
  } finally {
    x.kapat();
  }
});

test('eski IP kayıtlarını o adreste ilk tanınan istemci üstlenir; localhost ve kendi adresleri tek bilgisayardır', () => {
  const x = depo();
  try {
    const eski = x.sohbet('10.0.0.9', null);
    const yerel = x.sohbet('127.0.0.1', null);
    const s = x.d.tani('10.0.0.9', { baslik: A });
    assert.deepEqual(x.liste(s), [eski]);
    x.saat.t += 120_000;
    assert.deepEqual(x.liste(x.d.tani('10.0.0.44', { baslik: A })), [eski], 'adres değişince de kalır');
    const y = x.d.tani('::1', { baslik: B });
    assert.deepEqual(x.liste(y), [yerel], '::1 ile 127.0.0.1 aynı bilgisayar');
  } finally {
    x.kapat();
  }
});

test('tarayıcı ve yerel ajan aynı bilgisayardaysa tek istemci olur (hangi sırayla gelirse gelsin)', () => {
  const x = depo();
  try {
    // 1) Önce tarayıcı, sonra ajan: ajan anahtarı tarayıcının istemcisine bağlanır
    const t = x.d.tarayiciyaVer('10.0.0.5');
    const id = x.sohbet('10.0.0.5', t.sahip);
    const a = x.d.tani('10.0.0.5', { baslik: A, ad: 'PC-A' });
    assert.equal(a.istemciId, t.sahip.istemciId);
    assert.deepEqual(x.liste(a), [id]);
    // 2) Tarayıcının kendi istemcisi vardı, ajan başka adreste kaydolmuştu; aynı adreste buluşunca birleşirler
    const t2 = x.d.tarayiciyaVer('10.0.0.20');
    const id2 = x.sohbet('10.0.0.20', t2.sahip);
    const b = x.d.tani('10.0.0.30', { baslik: B, ad: 'PC-B' });
    assert.notEqual(b.istemciId, t2.sahip.istemciId);
    x.d.tani('10.0.0.20', { baslik: B, ad: 'PC-B' });
    x.d.ajanBildir(b.istemciId!, 8781, '0.7.0');
    const birlesik = x.d.tani('10.0.0.20', { cerez: t2.anahtar });
    assert.equal(birlesik.istemciId, b.istemciId);
    assert.deepEqual(x.liste(x.d.tani('10.0.0.20', { baslik: B })), [id2]);
    assert.equal(say(x.db, 'istemciler'), 2);
  } finally {
    x.kapat();
  }
});

test('anahtarsız istek: aynı adreste yakında görülen istemci; adres eskidiyse ya da paylaşılıyorsa kimse', () => {
  const x = depo();
  try {
    const a = x.d.tani('10.0.0.5', { baslik: A });
    assert.equal(x.d.tani('10.0.0.5', {}).istemciId, a.istemciId);
    assert.equal(x.d.tani('10.0.0.6', {}).istemciId, null);
    x.saat.t += 8 * 86_400_000;
    assert.equal(x.d.tani('10.0.0.5', {}).istemciId, null, 'adres el değiştirmiş olabilir');
    // NAT: aynı adreste iki canlı ajan → anahtarsız istek kimseye bağlanmaz
    const a2 = x.d.tani('10.0.0.8', { baslik: A });
    const b = x.d.tani('10.0.0.8', { baslik: B });
    x.d.ajanBildir(a2.istemciId!, 8781, null);
    x.d.ajanBildir(b.istemciId!, 8781, null);
    assert.equal(x.d.tani('10.0.0.8', {}).istemciId, null);
    assert.equal(x.d.ajan(a2)?.port, 8781);
  } finally {
    x.kapat();
  }
});

test('yerel ajan canlılığı: süre dolunca ve kapanınca yok sayılır; bozuk anahtar yok sayılır', () => {
  const x = depo();
  try {
    const a = x.d.tani('10.0.0.5', { baslik: A });
    assert.equal(x.d.ajan(a), null);
    x.d.ajanBildir(a.istemciId!, 8781, '0.7.0', 3);
    assert.deepEqual(x.d.ajan(a), { port: 8781, surum: '0.7.0', sohbet: 3 });
    x.saat.t += 200_000;
    assert.equal(x.d.ajan(a), null);
    x.d.ajanBildir(a.istemciId!, 8781, '0.7.0');
    x.d.ajanBildir(a.istemciId!, null, null);
    assert.equal(x.d.ajan(a), null);
    assert.equal(x.d.tani('10.9.9.9', { baslik: 'kısa' }).istemciId, null);
    assert.equal(x.d.tani('10.9.9.9', { cerez: "x' OR 1=1 --".padEnd(40, 'z') }).istemciId, null);
    // Anahtarın kendisi değil özeti saklanır
    assert.equal(x.db.prepare('SELECT 1 FROM istemci_anahtarlari WHERE ozet = ?').get(A), undefined);
  } finally {
    x.kapat();
  }
});

// ------------------------------------------------------------ HTTP

let t: TestGateway;
before(async () => {
  t = await startGateway();
});
after(() => t.close());

const j = async <T>(p: string, headers: Record<string, string> = {}, body?: unknown, method = body ? 'POST' : 'GET') => {
  const r = await fetch(t.url + p, { method, headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, cerez: r.headers.get('set-cookie'), json: (await r.json()) as T };
};

test('HTTP: tarayıcıya çerez verilir, betiğe verilmez; sohbet anahtarla ve çerezle görünür', async () => {
  assert.equal((await j<Me>('/api/me')).cerez, null, 'tarayıcı olmayan istemciye çerez yok');
  const me = await j<Me>('/api/me', { 'user-agent': 'Mozilla/5.0' });
  assert.match(me.cerez ?? '', /^yonga_istemci=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=/);
  const cookie = me.cerez!.split(';')[0]!;
  const conv = await j<ConversationSummary>('/api/conversations', { cookie }, { profileId: 'sohbet' });
  assert.equal(conv.status, 201);

  // Yerel ajan aynı bilgisayardan başlıkla gelir: aynı geçmiş
  const h = { 'x-yonga-istemci': A, 'x-yonga-istemci-ad': encodeURIComponent('ÇALIŞMA-PC') };
  const liste = await j<ConversationSummary[]>('/api/conversations', h);
  assert.deepEqual(liste.json.map((c) => c.id), [conv.json.id]);
  assert.equal((await j<Me>('/api/me', { ...h, 'user-agent': 'Mozilla/5.0' })).cerez, null, 'başlık varken çerez verilmez');

  // Haber verme ve yönlendirme bilgisi
  assert.equal((await j('/api/istemci/ajan', { cookie }, { port: 8781 })).status, 400, 'çerez yerel ajan yerine geçmez');
  assert.equal((await j('/api/istemci/ajan', h, { port: 99999 })).status, 400);
  assert.equal((await j('/api/istemci/ajan', h, { port: 18781, surum: '0.7.0' })).status, 200);
  assert.deepEqual((await j<IstemciBilgisi>('/api/istemci', { cookie })).json, { ad: 'ÇALIŞMA-PC', ajan: { port: 18781, surum: '0.7.0', sohbet: 0 } });
  assert.deepEqual((await j<Me>('/api/me', { cookie })).json.istemci?.ajan, { port: 18781, surum: '0.7.0', sohbet: 0 });
  assert.equal((await j('/api/istemci/ajan', h, { port: 18781, surum: '0.7.0', sohbet: 2 })).status, 200);
  assert.equal((await j<Me>('/api/me', { cookie })).json.istemci?.ajan?.sohbet, 2, 'yerel sohbet sayısı Gateway sayfasında gösterilir');
});
