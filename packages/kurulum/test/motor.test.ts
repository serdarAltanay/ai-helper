// Motor yöneticisi ve çoklu süreçli denetleyici: llama-server yerine sahte HTTP süreçleriyle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkHealth, cleanupOrphans, expandVars, Motor, Motorlar, parseMotorDosyasi, type MotorSecenekleri, type MotorTanimi } from '../src/motor.ts';
import { Install } from '../src/layout.ts';
import { readState, sendCommand, stamp, waitState } from '../src/sunucu.ts';
import { pidAlive } from '../src/win.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, 'yardimci', 'sahte-motor.mjs');
const tmp = () => mkdtempSync(path.join(tmpdir(), 'yonga-motor-'));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

async function waitFor(pred: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return;
    await sleep(50);
  }
  assert.fail(`zaman aşımı: ${what}`);
}

async function waitDead(pid: number, ms = 5000): Promise<void> {
  await waitFor(() => !pidAlive(pid), ms, `pid ${pid} kapanmadı`);
}

function fakeDef(ad: string, port: number, extra: string[] = [], over: Partial<MotorTanimi> = {}): MotorTanimi {
  return {
    ad,
    exe: process.execPath,
    args: [FAKE, '--port', String(port), ...extra],
    port,
    router: false,
    saglik: '/health',
    etkin: true,
    baslatmaSuresiSn: 30,
    ...over,
  };
}

function opts(notes: string[], over: Partial<MotorSecenekleri> = {}): MotorSecenekleri {
  return {
    log: () => {},
    note: (m) => notes.push(m),
    saglikAraligiMs: 100,
    baslatmaAraligiMs: 100,
    saglikZamanAsimiMs: 300,
    takilmaSayisi: 3,
    gecikmelerSn: [0.1],
    ...over,
  };
}

test('motor.json doğrulama, varsayılanlar ve yer tutucular', () => {
  const [a, b] = parseMotorDosyasi(
    '\uFEFF' +
      JSON.stringify({
        bicim: 1,
        motorlar: [
          { ad: 'router', exe: '{motor}\\llama-server.exe', args: ['--port', '8800'], port: 8800, router: true },
          { ad: 'eski', exe: 'x.exe', args: [], port: 8800, etkin: false, baslatmaSuresiSn: 60, ortam: { CUDA_VISIBLE_DEVICES: '0' } },
        ],
      }),
  );
  assert.deepEqual(a, {
    ad: 'router',
    exe: '{motor}\\llama-server.exe',
    args: ['--port', '8800'],
    port: 8800,
    router: true,
    saglik: '/health',
    etkin: true,
    baslatmaSuresiSn: 900,
  });
  // Devre dışı motor aynı portu kullanabilir.
  assert.equal(b!.etkin, false);
  assert.deepEqual(b!.ortam, { CUDA_VISIBLE_DEVICES: '0' });

  const bad = (motorlar: unknown[], re: RegExp) =>
    assert.throws(() => parseMotorDosyasi(JSON.stringify({ bicim: 1, motorlar })), re);
  bad([{ ad: 'Büyük', exe: 'x', args: [], port: 1 }], /"ad"/);
  bad([{ ad: 'a', exe: 'x', args: [], port: 1 }, { ad: 'a', exe: 'y', args: [], port: 2 }], /iki kez/);
  bad([{ ad: 'a', exe: 'x', args: [], port: 1 }, { ad: 'b', exe: 'y', args: [], port: 1 }], /çakışıyor/);
  bad([{ ad: 'a', exe: 'x', args: [1], port: 1 }], /"args"/);
  bad([{ ad: 'a', exe: 'x', args: [], port: 70000 }], /"port"/);
  bad([{ ad: 'a', exe: 'x', args: [], port: 1, saglik: 'health' }], /"saglik"/);
  bad([{ ad: 'a', exe: 'x', args: [], port: 1, ortam: { A: 1 } }], /"ortam"/);
  assert.throws(() => parseMotorDosyasi('{"bicim":2,"motorlar":[]}'), /bicim/);
  assert.throws(() => parseMotorDosyasi('{bozuk'), /okunamadı/);

  assert.equal(expandVars('{motor}\\llama-server.exe', { motor: 'C:\\Yonga\\motor\\b13007' }), 'C:\\Yonga\\motor\\b13007\\llama-server.exe');
  // Bilinmeyen yer tutucu ve JSON argümanı bozulmaz.
  assert.equal(expandVars('{"enable_thinking":false} {yok}', { motor: 'm' }), '{"enable_thinking":false} {yok}');
});

test('motor: yükleniyor → hazır → durdur; sağlık 503 iken takılma sayılmaz', async () => {
  const port = await freePort();
  const notes: string[] = [];
  const m = new Motor(fakeDef('a', port, ['--gecikme', '600']), opts(notes));
  m.basla();
  assert.equal(m.durum.durum, 'baslatiliyor');
  const pid = m.durum.pid!;
  assert.ok(pid > 0);
  await sleep(300);
  assert.equal(m.durum.durum, 'baslatiliyor', '503 dönerken hazır sayılmamalı');
  await waitFor(() => m.durum.durum === 'calisiyor', 5000, 'hazır');
  assert.equal(await checkHealth(port, '/health', 1000), 'hazir');
  await m.durdur();
  assert.equal(m.durum.durum, 'durdu');
  assert.equal(m.durum.pid, null);
  await waitDead(pid);
  assert.equal(m.durum.yenidenBaslatma, 0);
  assert.ok(notes.some((n) => n.includes('hazır')));
});

test('motor: çökünce yeniden başlar, takılınca sonlandırılıp yeniden başlar', async () => {
  const dir = tmp();
  const notes: string[] = [];

  const p1 = await freePort();
  const crash = new Motor(fakeDef('cok', p1, ['--coksun', '400', '--bir-kez', path.join(dir, 'cok')]), opts(notes));
  crash.basla();
  const pid1 = crash.durum.pid!;
  await waitDead(pid1);
  await waitFor(() => crash.durum.durum === 'calisiyor' && crash.durum.pid !== pid1, 5000, 'çökme sonrası hazır');
  assert.equal(crash.durum.yenidenBaslatma, 1);
  assert.ok(notes.some((n) => n.includes('beklenmedik şekilde kapandı (kod 3)')));

  const p2 = await freePort();
  const hang = new Motor(fakeDef('don', p2, ['--donsun', '500', '--bir-kez', path.join(dir, 'don')]), opts(notes));
  hang.basla();
  const pid2 = hang.durum.pid!;
  await waitFor(() => hang.durum.durum === 'calisiyor', 5000, 'ilk hazır');
  await waitFor(() => hang.durum.yenidenBaslatma === 1, 8000, 'takılma algılandı');
  await waitDead(pid2);
  await waitFor(() => hang.durum.durum === 'calisiyor' && hang.durum.pid !== pid2, 5000, 'takılma sonrası hazır');
  assert.ok(notes.some((n) => n.includes('takıldı')));

  await Promise.all([crash.durdur(), hang.durdur()]);
});

test('motor: başlatma süresi aşılırsa yeniden başlatılır; dosya yoksa "hata" durumunda bekler', async () => {
  const notes: string[] = [];
  const port = await freePort();
  const slow = new Motor(fakeDef('yavas', port, ['--gecikme', '100000'], { baslatmaSuresiSn: 0.4 }), opts(notes));
  slow.basla();
  const pid = slow.durum.pid!;
  await waitFor(() => slow.durum.yenidenBaslatma >= 1, 5000, 'başlatma zaman aşımı');
  await waitDead(pid);
  assert.match(slow.durum.sonHata ?? '', /hazır olmadı/);
  await slow.durdur();

  const missing = new Motor(fakeDef('yok', await freePort(), [], { exe: path.join(tmp(), 'yok.exe') }), opts(notes, { gecikmelerSn: [60] }));
  missing.basla();
  assert.equal(missing.durum.durum, 'hata');
  assert.match(missing.durum.sonHata ?? '', /bulunamadı/);
  await missing.durdur();
  assert.equal(missing.durum.durum, 'durdu');
});

test('motor: router gibi alt süreç açan motor durdurulunca alt süreç de kapanır', async () => {
  const port = await freePort();
  const childPort = await freePort();
  const m = new Motor(fakeDef('router', port, ['--cocuk', String(childPort)], { router: true }), opts([]));
  m.basla();
  await waitFor(() => m.durum.durum === 'calisiyor', 5000, 'hazır');
  const deadline = Date.now() + 5000;
  while ((await checkHealth(childPort, '/health', 300)) !== 'hazir') {
    assert.ok(Date.now() < deadline, 'alt süreç başlamadı');
    await sleep(100);
  }
  await m.durdur();
  const end = Date.now() + 5000;
  while ((await checkHealth(childPort, '/health', 300)) !== 'yok') {
    assert.ok(Date.now() < end, 'alt süreç kapanmadı');
    await sleep(100);
  }
});

test('motorlar: motor.json yeniden yüklenince yalnızca değişenler yeniden başlar', async () => {
  const dir = tmp();
  const file = path.join(dir, 'motor.json');
  const [pa, pb, pc] = [await freePort(), await freePort(), await freePort()];
  const write = (motorlar: MotorTanimi[]) => writeFileSync(file, JSON.stringify({ bicim: 1, motorlar }));
  const notes: string[] = [];
  const all = new Motorlar(file, opts(notes));

  write([fakeDef('a', pa), fakeDef('b', pb), fakeDef('kapali', pc, [], { etkin: false })]);
  assert.deepEqual(await all.yukle(), { eklenen: ['a', 'b', 'kapali'], cikarilan: [], degisen: [] });
  await waitFor(() => all.durumlar().filter((d) => d.durum === 'calisiyor').length === 2, 5000, 'a ve b hazır');
  assert.equal(all.get('kapali')!.durum.durum, 'durdu');
  const pidA = all.get('a')!.durum.pid!;
  const pidB = all.get('b')!.durum.pid!;

  // Değişmeyen dosya → hiçbir şey olmaz.
  assert.deepEqual(await all.yukle(), { eklenen: [], cikarilan: [], degisen: [] });
  assert.equal(all.get('a')!.durum.pid, pidA);

  write([fakeDef('a', pa, ['--gecikme', '200']), fakeDef('c', pc)]);
  assert.deepEqual(await all.yukle(), { eklenen: ['c'], cikarilan: ['b', 'kapali'], degisen: ['a'] });
  await waitDead(pidA);
  await waitDead(pidB);
  await waitFor(() => all.durumlar().every((d) => d.durum === 'calisiyor'), 5000, 'a ve c hazır');
  assert.deepEqual(all.adlar().sort(), ['a', 'c']);

  // Hatalı dosya → çalışanlara dokunulmaz.
  writeFileSync(file, '{bozuk');
  await assert.rejects(all.yukle(), /okunamadı/);
  assert.equal(all.durumlar().length, 2);

  await assert.rejects(async () => all.durdur('olmayan'), /adlı motor yok/);
  await all.durdur();
  assert.ok(all.durumlar().every((d) => d.durum === 'durdu' && d.pid === null));
});

test('artakalan motor süreci yalnızca aynı programsa sonlandırılır', async () => {
  const port = await freePort();
  const c = spawn(process.execPath, [FAKE, '--port', String(port)], { stdio: 'ignore', windowsHide: true });
  await waitFor(() => !!c.pid, 2000, 'süreç');
  const pid = c.pid!;
  const base = { ad: 'x', durum: 'calisiyor' as const, port, router: false, yenidenBaslatma: 0, sonHata: null, baslama: null };
  // PID başka bir programa verilmiş gibi: dokunulmaz.
  assert.deepEqual(cleanupOrphans([{ ...base, pid, exe: 'llama-server.exe' }], () => {}), []);
  assert.ok(pidAlive(pid));
  assert.deepEqual(cleanupOrphans([{ ...base, pid, exe: path.basename(process.execPath) }], () => {}), [pid]);
  await waitDead(pid);
});

// ------------------------------------------------------------------ denetleyici (ayrı süreç)

/** Sahte kurulum: surumler\1.0.0\{node\node.exe, app\baslat.mjs (sahte Gateway)}, sunucu\motor\motor.json */
function fakeInstall(motorlar: MotorTanimi[]): Install {
  const root = tmp();
  const vd = path.join(root, 'surumler', '1.0.0');
  mkdirSync(path.join(vd, 'node'), { recursive: true });
  mkdirSync(path.join(vd, 'app'), { recursive: true });
  const nodeCopy = path.join(vd, 'node', path.basename(process.execPath));
  try {
    linkSync(process.execPath, nodeCopy);
  } catch {
    copyFileSync(process.execPath, nodeCopy);
  }
  copyFileSync(path.join(HERE, 'yardimci', 'sahte-gateway.mjs'), path.join(vd, 'app', 'baslat.mjs'));
  writeFileSync(path.join(root, 'aktif'), '1.0.0');
  const inst = new Install(root);
  mkdirSync(path.join(inst.serverDir, 'motor'), { recursive: true });
  writeFileSync(path.join(inst.serverDir, 'motor', 'motor.json'), JSON.stringify({ bicim: 1, motorlar }));
  return inst;
}

function startSupervisor(inst: Install): ChildProcess {
  return spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(HERE, 'yardimci', 'denetleyici.mjs'), inst.root], {
    stdio: 'ignore',
    windowsHide: true,
  });
}

test('denetleyici: motor + Gateway, motor komutları, bekle motorlara dokunmaz, çöküşten kalan motor temizlenir', { timeout: 120_000 }, async () => {
  const port = await freePort();
  const inst = fakeInstall([fakeDef('ana', port)]);
  const ready = (s: { hazir: boolean; motorlar: { durum: string }[] }) => s.hazir && s.motorlar[0]?.durum === 'calisiyor';

  const sup = startSupervisor(inst);
  try {
    const s1 = await waitState(inst, ready, 30_000);
    assert.ok(s1, 'Gateway ve motor hazır olmadı');
    const enginePid = s1.motorlar[0]!.pid!;
    assert.equal(s1.motorlar[0]!.router, false);
    assert.equal(s1.motorlar[0]!.port, port);

    sendCommand(inst, 'motor-yeniden-baslat ana');
    const s2 = await waitState(inst, (s) => s.motorlar[0]?.durum === 'calisiyor' && s.motorlar[0].pid !== enginePid, 30_000);
    assert.ok(s2, 'motor yeniden başlamadı');
    await waitDead(enginePid);
    const pid2 = s2.motorlar[0]!.pid!;

    sendCommand(inst, 'bekle');
    const s3 = await waitState(inst, (s) => s.durum === 'beklemede', 15_000);
    assert.ok(s3);
    assert.equal(s3.motorlar[0]!.pid, pid2, 'bekle motoru durdurmamalı');
    assert.ok(pidAlive(pid2));
    sendCommand(inst, 'basla');
    assert.ok(await waitState(inst, (s) => s.durum === 'calisiyor' && s.hazir, 15_000));

    sendCommand(inst, 'motor-durdur');
    assert.ok(await waitState(inst, (s) => s.motorlar[0]?.durum === 'durdu', 15_000));
    await waitDead(pid2);
    sendCommand(inst, 'motor-basla ana');
    const s4 = await waitState(inst, (s) => s.motorlar[0]?.durum === 'calisiyor', 30_000);
    assert.ok(s4);
    const orphan = s4.motorlar[0]!.pid!;

    // Denetleyici zorla sonlandırılır (TerminateProcess). Windows'ta libuv alt süreçleri "kapanınca sonlandır"
    // iş nesnesine koyduğu için motor da kapanır; POSIX'te artakalır ve yeni denetleyici temizler. İkisinde de
    // sonuç aynı olmalı: eski motor yok, yeni denetleyicinin motoru portu alabiliyor.
    sup.kill('SIGKILL');
    await waitDead(sup.pid!);
    assert.ok(orphan > 0);
  } finally {
    if (sup.exitCode === null) sup.kill('SIGKILL');
  }

  const before = readState(inst)!;
  const orphanPid = before.motorlar[0]!.pid!;
  const sup2 = startSupervisor(inst);
  try {
    const s5 = await waitState(inst, (s) => s.pid === sup2.pid && ready(s), 30_000);
    assert.ok(s5, 'ikinci denetleyici hazır olmadı');
    assert.ok(!pidAlive(orphanPid), 'artakalan motor sonlandırılmadı');
    assert.notEqual(s5.motorlar[0]!.pid, orphanPid);
    const logs = readFileSync(path.join(inst.serverDir, 'gunluk', `gateway-${stamp().slice(0, 8)}.log`), 'utf8');
    assert.match(logs, /motor ana başlatılıyor[\s\S]*denetleyici başladı[\s\S]*motor ana hazır/);

    const last = s5.motorlar[0]!.pid!;
    sendCommand(inst, 'kapat');
    await waitDead(sup2.pid!, 30_000);
    await waitDead(last);
    assert.ok(!existsSync(path.join(inst.serverDir, 'denetleyici.json')));
  } finally {
    if (sup2.exitCode === null) sup2.kill('SIGKILL');
  }
});
