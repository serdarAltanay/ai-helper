// Bağımlılık denetimi ve çevrimdışı kurulum: VC++ çalışma zamanı (sistem / motor klasöründe yerel kopya),
// NVIDIA sürücüsü, motor, araçlar; imzalı bağımlılık paketinden sessiz kurulum (sahte kurulum programıyla),
// kurcalanmış paket, yönetici olmadan atlama, başarısız çıkış kodu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  aracBul,
  buildDepsPackage,
  cikisKodu,
  denetle,
  durumSatirlari,
  eksikleriKur,
  eksikZorunlular,
  roldekiler,
  type Ortam,
} from '../src/bagimlilik.ts';
import type { Donanim } from '../src/donanim.ts';
import { generateKeys } from '../src/manifest.ts';
import { Install } from '../src/layout.ts';
import { buildEnginePackage, findPackages, installEngine, type FoundPackage } from '../src/paketler.ts';
import { peSurumu, surumEnAz, VC_DLL, vcSurumu } from '../src/vc.ts';

const WIN = process.platform === 'win32';
const tmp = () => mkdtempSync(path.join(tmpdir(), 'yonga-bagimlilik-'));
const quiet = () => {};
const write = (f: string, data: string | Buffer) => {
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, data);
};

/** VS_FIXEDFILEINFO taşıyan sahte DLL (peSurumu'nun okuduğu yapı). */
function fakeDll(file: string, ver = '14.50.35719.0'): void {
  const [a, b, c, d] = ver.split('.').map(Number) as [number, number, number, number];
  const buf = Buffer.alloc(96);
  buf.write('MZ sahte dll');
  const off = 40;
  buf.writeUInt32LE(0xfeef04bd, off);
  buf.writeUInt32LE(0x00010000, off + 4);
  buf.writeUInt32LE(((a << 16) | b) >>> 0, off + 8);
  buf.writeUInt32LE(((c << 16) | d) >>> 0, off + 12);
  write(file, buf);
}
const fakeVc = (dir: string, ver?: string) => VC_DLL.forEach((f) => fakeDll(path.join(dir, f), ver));

function setup(base: string) {
  const keys = generateKeys();
  const keyFile = path.join(base, 'imza-ozel.pem');
  writeFileSync(keyFile, keys.privatePem);
  return { keys, keyFile };
}
function emptyInstall(root: string, publicPem: string, rol: 'tek' | 'sunucu' | 'istemci' = 'tek'): Install {
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, 'guvenilir-anahtar.pem'), publicPem);
  const inst = new Install(root);
  inst.saveInfo({ bicim: 1, rol, kurulma: '', gecmis: [] });
  return inst;
}
const hw = (gpu: boolean, cuda = '13.3'): Donanim => ({
  gpular: gpu ? [{ sira: 0, ad: 'NVIDIA RTX 4000 Ada Generation', vramMiB: 20475, kullanilanMiB: 0, surucu: '581.57', sicaklikC: null, kullanimYuzde: null, gucW: null }] : [],
  cuda: gpu ? cuda : null,
  ramMiB: 65536,
  ramBosMiB: 32768,
  cpu: { ad: 'cpu', mantiksal: 16 },
  disk: null,
});
const motorPaketi = (cuda = '12.4'): FoundPackage => ({ dir: 'D:\\yonga-motor', urun: 'yonga-motor', surum: '13007.124', platform: `${process.platform}-${process.arch}`, motor: { llamaCpp: 'b13007', arka: 'cuda', cuda }, boyut: 1 });

test('sürüm yardımcıları: PE sürüm bilgisi, en düşük DLL sürümü, karşılaştırma, çıkış kodları, roller', () => {
  const base = tmp();
  fakeDll(path.join(base, 'a.dll'), '14.44.35112.1');
  assert.equal(peSurumu(path.join(base, 'a.dll')), '14.44.35112.1');
  write(path.join(base, 'b.dll'), 'sürüm bilgisi yok');
  assert.equal(peSurumu(path.join(base, 'b.dll')), null);
  assert.equal(peSurumu(path.join(base, 'yok.dll')), null);

  fakeVc(path.join(base, 'vc'));
  fakeDll(path.join(base, 'vc', 'vcruntime140_1.dll'), '14.42.0.0');
  assert.equal(vcSurumu(path.join(base, 'vc')), '14.42.0.0', 'en düşük sürüm');
  rmSync(path.join(base, 'vc', 'msvcp140.dll'));
  assert.equal(vcSurumu(path.join(base, 'vc')), null, 'biri eksikse null');

  assert.ok(surumEnAz('14.50.35719.0', '14.40'));
  assert.ok(surumEnAz('14.40', '14.40'));
  assert.ok(!surumEnAz('14.29.30139.0', '14.40'));
  assert.ok(!surumEnAz(null, '14.40'));

  assert.equal(cikisKodu(3221225781), '0xC0000135 (DLL bulunamadı)');
  assert.equal(cikisKodu(3010), '3010');
  assert.match(cikisKodu(null), /zaman aşımı/);

  assert.deepEqual(roldekiler('istemci'), ['windows', 'uygulama', 'vc-calisma-zamani', 'araclar']);
  assert.deepEqual(roldekiler('sunucu'), ['windows', 'uygulama', 'vc-calisma-zamani', 'nvidia-surucu', 'motor', 'modeller']);
  assert.equal(roldekiler('tek').length, 7);
});

test('Windows denetimi: sunucu rolü sistem araçlarını ister, istemci yalnızca PowerShell', { skip: !WIN }, async () => {
  const base = tmp();
  const sys = path.join(base, 'System32');
  write(path.join(sys, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), 'x');
  const o = (rol: 'sunucu' | 'istemci'): Ortam => ({ rol, inst: null, paketler: [], donanim: hw(false), yonetici: true, sistemKlasoru: sys });
  assert.equal((await denetle(o('istemci'), ['windows']))[0]!.durum, 'tamam');
  const s = (await denetle(o('sunucu'), ['windows']))[0]!;
  assert.equal(s.durum, 'eksik');
  assert.match(s.ayrinti, /schtasks\.exe, icacls\.exe, netsh\.exe, powercfg\.exe, taskkill\.exe/);
  for (const f of ['schtasks.exe', 'icacls.exe', 'netsh.exe', 'powercfg.exe', 'taskkill.exe']) write(path.join(sys, f), 'x');
  assert.equal((await denetle(o('sunucu'), ['windows']))[0]!.durum, 'tamam');
});

test('NVIDIA sürücüsü: motorun CUDA sürümüne göre tamam / eski; GPU varken sürücü yoksa zorunlu eksik', async () => {
  const o = (donanim: Donanim, aygit = false): Ortam => ({ rol: 'tek', inst: null, paketler: [motorPaketi('12.4')], donanim, yonetici: true, nvidiaAygiti: () => aygit });
  const [tamam] = await denetle(o(hw(true, '13.3')), ['nvidia-surucu']);
  assert.deepEqual([tamam!.durum, tamam!.surum, tamam!.zorunlu], ['tamam', '581.57', true]);
  assert.match(tamam!.ayrinti, /CUDA 13\.3 · NVIDIA RTX 4000 Ada/);
  const [eski] = await denetle(o(hw(true, '12.2')), ['nvidia-surucu']);
  assert.equal(eski!.durum, 'eski');
  assert.match(eski!.ayrinti, /en az 12\.4/);
  const [suruculsuz] = await denetle(o(hw(false), true), ['nvidia-surucu']);
  assert.deepEqual([suruculsuz!.durum, suruculsuz!.zorunlu], ['eksik', true]);
  const [gpusuz] = await denetle(o(hw(false), false), ['nvidia-surucu']);
  assert.deepEqual([gpusuz!.durum, gpusuz!.zorunlu, gpusuz!.kaynak], ['eksik', false, null]);
  assert.match(gpusuz!.ayrinti, /işlemcide/);
  // Zorunlu olmayan eksik kurulumu durdurmaz
  assert.deepEqual(eksikZorunlular([gpusuz!]), []);
});

test('VC++ ve motor: sistemde yoksa motor klasöründeki yerel kopya yeter; ikisi de yoksa motor DLL eksikliğini söyler', { skip: !WIN }, async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const sys = path.join(base, 'System32');
  mkdirSync(sys, { recursive: true });
  const src = path.join(base, 'llama');
  write(path.join(src, 'llama-server.exe'), 'sahte sunucu');
  write(path.join(src, 'ggml-cuda.dll'), 'sahte cuda');
  const crt = path.join(base, 'Microsoft.VC145.CRT');
  fakeVc(crt);

  // Motor paketi VC++ DLL'lerini yerel kopya olarak taşır (--crt); null verilirse taşımaz
  const yerel = await buildEnginePackage({ source: src, llamaCpp: 'b13007', cuda: '12.4', crt, outDir: path.join(base, 'p1'), keyFile, overwrite: false, log: quiet });
  for (const f of VC_DLL) assert.ok(yerel.manifest.dosyalar[`motor/${f}`], f);
  const yalin = await buildEnginePackage({ source: src, llamaCpp: 'b13007', cuda: '12.4', crt: null, outDir: path.join(base, 'p2'), keyFile, overwrite: false, log: quiet });
  assert.equal(yalin.manifest.dosyalar['motor/msvcp140.dll'], undefined);

  const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem, 'sunucu');
  const o: Ortam = { rol: 'sunucu', inst, paketler: findPackages(path.join(base, 'p2')), donanim: hw(false), yonetici: true, sistemKlasoru: sys, nvidiaAygiti: () => false };
  const [m0] = await denetle(o, ['motor']);
  assert.deepEqual([m0!.durum, m0!.kaynak], ['eksik', yalin.dir]);

  // Yerel kopyasız motor + sistemde VC yok → VC eksik, motor nedenini söyler
  await installEngine({ inst, packageDir: yalin.dir, cuda: null, log: quiet });
  let [vc, motor] = await denetle(o, ['vc-calisma-zamani', 'motor']);
  assert.deepEqual([vc!.durum, vc!.zorunlu], ['eksik', true]);
  assert.equal(motor!.durum, 'bozuk');
  assert.match(motor!.ayrinti, /VC\+\+ çalışma zamanı yok.*msvcp140\.dll/);

  // Yerel kopyalı motor → VC tamam (yerel kopya); sahte llama-server açılmaz → motor bozuk, neden yazılı
  await installEngine({ inst, packageDir: yerel.dir, cuda: null, log: quiet });
  [vc, motor] = await denetle(o, ['vc-calisma-zamani', 'motor']);
  assert.equal(vc!.durum, 'tamam');
  assert.match(vc!.ayrinti, /yerel kopya/);
  assert.equal(motor!.durum, 'bozuk');
  assert.match(motor!.ayrinti, /llama-server açılmadı/);

  // Sistemdeki eski sürüm yerel kopyayla örtülür; yerel kopya da yoksa "eski"
  rmSync(path.join(inst.engineDir()!, 'msvcp140.dll'));
  fakeVc(sys, '14.29.30139.0');
  [vc] = await denetle(o, ['vc-calisma-zamani']);
  assert.deepEqual([vc!.durum, vc!.surum], ['eski', '14.29.30139.0']);
});

test('araçlar: araç paketi düzeninde (kök, *\\bin, *) ve PATH\'te arama; Store saplaması sayılmaz; yeni paket varsa eski', async () => {
  const base = tmp();
  const inst = emptyInstall(path.join(base, 'kok'), generateKeys().publicPem, 'istemci');
  const exe = (n: string) => (WIN ? `${n}.exe` : n);
  write(path.join(inst.toolsDir, 'llvm', 'bin', exe('clang')), 'x');
  write(path.join(inst.toolsDir, 'cmake', 'bin', exe('cmake')), 'x');
  write(path.join(inst.toolsDir, exe('ninja')), 'x');
  write(path.join(inst.toolsDir, 'cppcheck', exe('cppcheck')), 'x');
  write(path.join(inst.toolsDir, '.yonga-araclar.json'), JSON.stringify({ surum: '2026.12.1' }));
  const store = path.join(base, 'WindowsApps');
  write(path.join(store, exe('python')), 'saplama');
  const gitDir = path.join(base, 'git', 'cmd');
  write(path.join(gitDir, exe('git')), 'x');
  let std: boolean | null = null;
  const o = (paketler: FoundPackage[] = []): Ortam => ({ rol: 'istemci', inst, paketler, donanim: hw(false), yonetici: false, pathDegeri: [store, gitDir].join(path.delimiter), bilinenKlasorler: [], hostStdDene: () => std });

  assert.equal(aracBul(['python3', 'python'], inst.toolsDir, store), null, 'WindowsApps saplaması');
  assert.equal(aracBul(['git'], inst.toolsDir, gitDir), path.join(gitDir, exe('git')));
  let [a] = await denetle(o(), ['araclar']);
  assert.deepEqual([a!.durum, a!.surum, a!.zorunlu], ['tamam', '2026.12.1', false]);
  assert.match(a!.ayrinti, /isteğe bağlı eksik: python, qemu-system-arm/);
  assert.doesNotMatch(a!.ayrinti, /Build Tools/);
  if (WIN) {
    // MSVC/Windows SDK'sız bilgisayar: araçlar tamam, ama Windows programı derlenemeyeceği söylenir.
    std = false;
    [a] = await denetle(o(), ['araclar']);
    assert.equal(a!.durum, 'tamam');
    assert.match(a!.ayrinti, /Windows programı derleyemez.*Visual Studio Build Tools.*gömülü \(ARM\) derleme çalışır/);
    std = null;
  }

  rmSync(path.join(inst.toolsDir, 'cppcheck'), { recursive: true });
  [a] = await denetle(o(), ['araclar']);
  assert.equal(a!.durum, 'eksik');
  assert.match(a!.ayrinti, /bulunamayan: cppcheck/);

  const yeni: FoundPackage = { dir: path.join(base, 'yonga-araclar-2026.12.10'), urun: 'yonga-araclar', surum: '2026.12.10', platform: `${process.platform}-${process.arch}`, boyut: 1 };
  [a] = await denetle(o([yeni]), ['araclar']);
  assert.deepEqual([a!.durum, a!.kaynak], ['eski', yeni.dir]);
  assert.match(a!.ayrinti, /daha yeni araç paketi: 2026\.12\.10/);
});

test('bağımlılık paketi: imzalı tanım, yönetici olmadan atlanır, sessiz kurulum + yeniden başlatma, kurcalanmış dosya çalıştırılmaz', { skip: !WIN }, async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const sys = path.join(base, 'System32');
  mkdirSync(sys, { recursive: true });
  const kaynakDll = path.join(base, 'dll');
  fakeVc(kaynakDll);
  // Sahte vc_redist: DLL'leri "sisteme" kopyalar, 3010 (yeniden başlatma gerekir) ile çıkar
  const kurucu = path.join(base, 'hazirlik', 'vc_redist.x64.cmd');
  write(kurucu, '@echo off\r\ncopy /y "%YONGA_TEST_KAYNAK%\\*.dll" "%YONGA_TEST_HEDEF%\\" >nul\r\nexit /b 3010\r\n');
  process.env.YONGA_TEST_KAYNAK = kaynakDll;
  process.env.YONGA_TEST_HEDEF = sys;

  const out = path.join(base, 'teslim');
  const { dir, manifest } = await buildDepsPackage({ surum: '2026.12.10', vcRedist: kurucu, nvidia: null, outDir: out, keyFile, overwrite: false, log: quiet });
  assert.equal(path.basename(dir), `yonga-bagimliliklar-2026.12.10-${process.platform}-${process.arch}`);
  assert.deepEqual(manifest.bagimliliklar?.map((b) => [b.ad, b.dosya, b.argumanlar.join(' ')]), [['vc-calisma-zamani', 'dosyalar/vc_redist.x64.cmd', '/install /quiet /norestart']]);
  await assert.rejects(buildDepsPackage({ surum: '2026.12.10', vcRedist: null, nvidia: null, outDir: path.join(base, 'bos'), keyFile, overwrite: false, log: quiet }), /bileşen yok/);
  const found = findPackages(out);
  assert.deepEqual(found.map((p) => [p.urun, p.bagimliliklar]), [['yonga-bagimliliklar', ['vc-calisma-zamani']]]);

  const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem, 'sunucu');
  const o: Ortam = { rol: 'sunucu', inst, paketler: found, donanim: hw(false), yonetici: false, sistemKlasoru: sys, nvidiaAygiti: () => false };
  const [once] = await denetle(o, ['vc-calisma-zamani']);
  assert.deepEqual([once!.durum, once!.kaynak], ['eksik', dir]);
  assert.match(durumSatirlari([once!]).join('\n'), /\[EKSİK\] VC\+\+ çalışma zamanı[\s\S]*kaynak: yonga-bagimliliklar-2026\.12\.10/);

  // Yönetici değil → çalıştırılmaz
  let r = await eksikleriKur(o, quiet, { sadece: ['vc-calisma-zamani'] });
  assert.deepEqual(r.kurulan, []);
  assert.match(r.atlanan[0]!.neden, /yönetici/);
  assert.equal(existsSync(path.join(sys, 'msvcp140.dll')), false);

  // Yönetici → kurulur, sonraki denetim tamam, geçmişe yazılır
  o.yonetici = true;
  r = await eksikleriKur(o, quiet, { sadece: ['vc-calisma-zamani'] });
  assert.deepEqual([r.kurulan, r.hatalar, r.yenidenBaslatma], [['vc-calisma-zamani'], [], true]);
  assert.deepEqual([r.durumlar[0]!.durum, r.durumlar[0]!.surum, r.durumlar[0]!.ayrinti], ['tamam', '14.50.35719.0', 'sistemde']);
  assert.deepEqual(inst.info().gecmis.map((g) => [g.islem, g.ad, g.surum]), [['bagimlilik', 'vc-calisma-zamani', '2026.12.10']]);
  // Tamam olan yeniden kurulmaz
  r = await eksikleriKur(o, quiet, { sadece: ['vc-calisma-zamani'] });
  assert.deepEqual(r.kurulan, []);

  // Paketteki kurulum programı kurcalanırsa çalıştırılmaz
  for (const f of VC_DLL) rmSync(path.join(sys, f));
  appendFileSync(path.join(dir, 'dosyalar', 'vc_redist.x64.cmd'), 'echo kurcalandi\r\n');
  r = await eksikleriKur(o, quiet, { sadece: ['vc-calisma-zamani'] });
  assert.deepEqual(r.kurulan, []);
  assert.match(r.hatalar[0]!.hata, /doğrulanamadı|özet/i);
  assert.equal(existsSync(path.join(sys, 'msvcp140.dll')), false);
});

test('bağımlılık paketi: NVIDIA sürücüsü kurulumu başarısız çıkış koduyla hata verir, diğerlerini durdurmaz', { skip: !WIN }, async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const kurucu = path.join(base, 'hazirlik', 'surucu.cmd');
  write(kurucu, '@echo off\r\necho kurulum hatasi\r\nexit /b 5\r\n');
  const out = path.join(base, 'teslim');
  const { manifest } = await buildDepsPackage({ surum: '2026.12.10', vcRedist: null, nvidia: kurucu, nvidiaArgs: ['-s'], outDir: out, keyFile, overwrite: false, log: quiet });
  assert.deepEqual(manifest.bagimliliklar?.map((b) => [b.ad, b.yenidenBaslatma, b.argumanlar]), [['nvidia-surucu', true, ['-s']]]);
  const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem, 'sunucu');
  let yenilendi = 0;
  const o: Ortam = {
    rol: 'sunucu',
    inst,
    paketler: findPackages(out),
    donanim: hw(false),
    yonetici: true,
    nvidiaAygiti: () => true,
    donanimYenile: () => (yenilendi++, hw(true)),
  };
  const r = await eksikleriKur(o, quiet, { sadece: ['nvidia-surucu', 'motor'] });
  assert.deepEqual(r.kurulan, []);
  assert.equal(r.hatalar[0]!.ad, 'nvidia-surucu');
  assert.match(r.hatalar[0]!.hata, /çıkış 5 — kurulum hatasi/);
  assert.equal(yenilendi, 0);
  // Motor da denetlendi: kaynak yok → atlandı (hata zincirlenmedi)
  assert.deepEqual(r.atlanan.map((x) => x.ad), ['motor']);
});
