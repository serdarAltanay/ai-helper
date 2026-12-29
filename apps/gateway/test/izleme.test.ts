// Canlı ölçüm ayrıştırma, isteğe bağlı güç sınırı (sahte powercfg / nvidia-smi) ve kuyruk kayıtları.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { GpuOlcumu, KuyrukSirasi } from '@yonga/protocol';
import { openDb } from '../src/db.ts';
import { GucYonetimi, powercfgDegerleri, type Calistir } from '../src/guc.ts';
import { cpuKullanimi, gpuOlcumleri, SicaklikSecici } from '../src/izleme.ts';
import { Kuyruk } from '../src/kuyruk.ts';

const UUID = 'GPU-83257288-95bb-d2b1-88c3-d1b387549e44';
const PLAN = '381b4222-f694-41f0-9685-ff5bb260df2e';

test('nvidia-smi: bütün alanlar, desteklenmeyenler null', () => {
  const [a, b] = gpuOlcumleri(
    `NVIDIA GeForce RTX 4060 Laptop GPU, 1224, 8188, 40, 0, ${UUID}, 1.64, [N/A], 120.00, 5.00, 120.00, 80.00, [N/A], 210, 3105\r\n` +
      'NVIDIA RTX 4000 Ada, 100, 20475, 55, 97, GPU-x, 101.5, 130.00, 130.00, 70.00, 130.00, 130.00, 41, 1500, 2175\n',
  );
  assert.deepEqual([a!.gucW, a!.gucSiniriW, a!.gucUygulananW, a!.fanYuzde, a!.saatMHz], [1.64, null, 120, null, 210]);
  assert.deepEqual([b!.kullanimYuzde, b!.gucSiniriW, b!.gucEnAzW, b!.fanYuzde], [97, 130, 70, 41]);
});

test('sıcaklık: değişmeyen bölge gösterilmez, değişen gösterilir', () => {
  const s = new SicaklikSecici();
  assert.deepEqual(s.ekle([{ ad: 'a', c: 27.9 }], 0), { c: null, not: 'ölçülüyor' });
  assert.match(s.ekle([{ ad: 'a', c: 27.9 }], 61_000).not!, /bildirmiyor/);
  assert.equal(s.ekle([{ ad: 'a', c: 27.9 }, { ad: 'b', c: 50 }], 62_000).c, null);
  assert.equal(s.ekle([{ ad: 'a', c: 27.9 }, { ad: 'b', c: 58.24 }], 63_000).c, 58.2);
});

test('CPU kullanımı iki örnek arasındaki farktır', () => {
  const cpu = (idle: number, user: number) => ({ model: '', speed: 0, times: { idle, user, nice: 0, sys: 0, irq: 0 } }) as os.CpuInfo;
  assert.equal(cpuKullanimi([cpu(100, 100)], [cpu(175, 125)]), 25);
  assert.equal(cpuKullanimi([cpu(1, 1)], [cpu(1, 1)]), null);
});

/** Güç planını ve kartı bellekte tutan sahte Windows. */
function sahte(o: { yetkisiz?: boolean; gorev?: boolean; dizin?: string } = {}) {
  const w = { ac: 100, dc: 90, ac1: 100, dc1: 90, gpu: 130, cagri: [] as string[] };
  const calistir: Calistir = async (dosya, args) => {
    const ad = path.win32.basename(dosya).toLowerCase();
    const satir = `${ad} ${args.join(' ')}`;
    if (!/getactivescheme|\/qh|\/query/.test(satir)) w.cagri.push(satir);
    if (ad === 'powercfg.exe') {
      if (args[0] === '/getactivescheme') return { ok: true, cikti: `Güç Düzeni GUID'si: ${PLAN}  (Dengeli)` };
      if (args[0] === '/qh') {
        const bir = args[3]!.endsWith('1');
        const onalti = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;
        return { ok: true, cikti: ['0x00000000', '0x00000064', '0x00000001', onalti(bir ? w.ac1 : w.ac), onalti(bir ? w.dc1 : w.dc)].join('\n') };
      }
      if (o.yetkisiz) return { ok: false, cikti: 'Erişim engellendi.' };
      const m = /^\/set(ac|dc)valueindex$/.exec(args[0]!);
      if (m) {
        assert.equal(args[1], PLAN);
        w[`${m[1] as 'ac' | 'dc'}${args[3]!.endsWith('1') ? '1' : ''}` as 'ac' | 'dc' | 'ac1' | 'dc1'] = Number(args[4]);
      }
      return { ok: true, cikti: '' };
    }
    if (ad === 'schtasks.exe') {
      if (args[0] === '/query') return { ok: o.gorev === true, cikti: '' };
      const i = JSON.parse(readFileSync(path.join(o.dizin!, 'guc-istek.json'), 'utf8')) as { cpu?: { ac: number; dc: number }; gpu?: { watt: number } };
      if (i.cpu) Object.assign(w, { ac: i.cpu.ac, dc: i.cpu.dc });
      if (i.gpu) w.gpu = i.gpu.watt;
      return { ok: true, cikti: '' };
    }
    if (o.yetkisiz) return { ok: false, cikti: 'Insufficient Permissions' };
    w.gpu = Number(args[3]);
    return { ok: true, cikti: '' };
  };
  const gpu = (): GpuOlcumu[] =>
    gpuOlcumleri(`NVIDIA RTX 4000 Ada, 100, 20475, 55, 97, ${UUID}, 101.5, ${w.gpu}.00, ${w.gpu}.00, 70.00, 130.00, 130.00, 41, 1500, 2175`);
  return { w, calistir, gpular: async () => ({ gpular: gpu() }) };
}

test('güç sınırı: kapalıyken hiçbir şey yazılmaz; etkinleşir, açılışta yeniden uygulanır, kaldırılınca eski değer döner', async () => {
  assert.deepEqual(powercfgDegerleri('0x0 0x00000000 0x00000064 0x00000001 0x0000003c 0x00000050'), { ac: 60, dc: 80 });
  const dir = mkdtempSync(path.join(os.tmpdir(), 'yonga-guc-'));
  const db = openDb(path.join(dir, 'x.db'));
  try {
    const s = sahte();
    const yeni = () => new GucYonetimi(db, { nvidiaSmi: 'nvidia-smi', supervisorDir: dir, gpular: s.gpular, calistir: s.calistir });
    const g = yeni();
    let d = await g.durum((await s.gpular()).gpular);
    assert.deepEqual([d.cpu.destek, d.cpu.aktif, d.cpu.simdiki, d.gpu[UUID]!.destek, d.gpu[UUID]!.aktif], [true, false, 100, true, false]);
    await g.acilista(() => {});
    assert.deepEqual(s.w.cagri, []);

    await g.cpuAyarla(60);
    await g.cpuAyarla(70);
    await g.gpuAyarla(UUID, 90);
    assert.deepEqual([s.w.ac, s.w.dc, s.w.ac1, s.w.dc1, s.w.gpu], [70, 70, 70, 70, 90]);
    d = await g.durum((await s.gpular()).gpular);
    assert.deepEqual([d.cpu.aktif, d.cpu.deger, d.cpu.varsayilan, d.gpu[UUID]!.deger, d.gpu[UUID]!.varsayilan], [true, 70, 100, 90, 130]);
    await assert.rejects(g.cpuAyarla(10), /30–100/);
    await assert.rejects(g.gpuAyarla(UUID, 500), /70–130/);
    await assert.rejects(g.gpuAyarla('GPU-yok', 90), /bulunamadı/);

    // Bilgisayar yeniden başladı: kart varsayılana döndü; Gateway açılışında yeniden uygulanır.
    s.w.gpu = 130;
    await yeni().acilista(() => {});
    assert.equal(s.w.gpu, 90);

    await g.cpuAyarla(null);
    await g.gpuAyarla(UUID, null);
    assert.deepEqual([s.w.ac, s.w.dc, s.w.ac1, s.w.dc1, s.w.gpu], [100, 90, 100, 90, 130]);
    d = await g.durum((await s.gpular()).gpular);
    assert.deepEqual([d.cpu.aktif, d.gpu[UUID]!.aktif], [false, false]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('güç sınırı: yetki yoksa yardımcı görev; o da yoksa açıklayıcı hata ve etkin sayılmaz', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'yonga-guc-'));
  const db = openDb(path.join(dir, 'x.db'));
  try {
    const yetkisiz = sahte({ yetkisiz: true });
    const g = new GucYonetimi(db, { nvidiaSmi: 'nvidia-smi', supervisorDir: dir, gpular: yetkisiz.gpular, calistir: yetkisiz.calistir });
    await assert.rejects(g.cpuAyarla(60), /guc-yetkisi/);
    await assert.rejects(g.gpuAyarla(UUID, 90), /Insufficient Permissions.*guc-yetkisi/);
    const d = await g.durum((await yetkisiz.gpular()).gpular);
    assert.deepEqual([d.cpu.aktif, d.gpu[UUID]!.aktif, yetkisiz.w.ac, yetkisiz.w.gpu], [false, false, 100, 130]);

    const gorevli = sahte({ yetkisiz: true, gorev: true, dizin: dir });
    const y = new GucYonetimi(db, { nvidiaSmi: 'nvidia-smi', supervisorDir: dir, gpular: gorevli.gpular, calistir: gorevli.calistir });
    await y.cpuAyarla(60);
    await y.gpuAyarla(UUID, 90);
    assert.deepEqual([gorevli.w.ac, gorevli.w.dc, gorevli.w.gpu], [60, 60, 90]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('kuyruk: sıra değiştikçe bildirilir; kim, bekleme ve sonuç kaydedilir', async () => {
  const k = new Kuyruk();
  const siralar: KuyrukSirasi[] = [];
  const ac = new AbortController();
  const vazgecen = new AbortController();
  const talep = (id: number, o: { signal?: AbortSignal; bekliyor?: (s: string, x: KuyrukSirasi) => void } = {}) =>
    k.acquire({ hat: 'http://m', sunucu: 1, model: 'm', limit: 1, oncelik: 'etkilesimli', signal: o.signal ?? ac.signal, bekliyor: o.bekliyor, kim: { tur: 'sohbet', istemciId: id, ip: '10.0.0.1', ad: `PC${id}` }, profil: 'sohbet' });
  const birak1 = await talep(1);
  const iki = talep(2, { signal: vazgecen.signal });
  const uc = talep(3, { bekliyor: (_s, x) => siralar.push(x) });
  assert.deepEqual(k.isler().map((i) => [i.kim!.ad, i.sira]), [['PC1', null], ['PC2', 1], ['PC3', 2]]);
  assert.match(k.isler()[2]!.sebep!, /dolu \(1\/1/);
  vazgecen.abort(new Error('ayrıldı'));
  await assert.rejects(iki);
  assert.deepEqual(siralar, [{ sira: 2, toplam: 2, calisan: 1 }, { sira: 1, toplam: 1, calisan: 1 }]);
  birak1();
  (await uc)();
  assert.deepEqual(k.isler(), []);
  assert.deepEqual(k.gecmis().map((g) => [g.kim!.ad, g.sonuc, g.basla !== null]), [['PC3', 'bitti', true], ['PC1', 'bitti', true], ['PC2', 'vazgecildi', false]]);
});
