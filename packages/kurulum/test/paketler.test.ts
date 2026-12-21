// Motor ve model paketleri (üretim, imza, kurulum, kurcalama), motor planının yazılması, Gateway'in yönetim
// API'siyle ayarlanması (gerçek Gateway, geçici klasörde) ve "tek bilgisayar" kurulumunun baştan sona akışı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { tmpdir, type NetworkInterfaceInfo } from 'node:os';
import path from 'node:path';
import { buildManifest, compareVersions, fingerprint, generateKeys, manifestBytes, MANIFEST, PACKAGE_KEY, signBytes, SIGNATURE } from '../src/manifest.ts';
import { Install } from '../src/layout.ts';
import { bundledKatalog, motorPlani, type Katalog } from '../src/katalog.ts';
import { buildEnginePackage, buildModelPackage, engineVersion, findPackages, hazirModelDosyasiVar, kopyalanacakModelBoyutu, paketKlasoruDenetle, parseLlamaBuild, installEngine, installModels, readSavedPlan, writeEnginePlan, type FoundPackage } from '../src/paketler.ts';
import { localNetworks, networkAddress, PROFIL_AYARLARI, provisionGateway } from '../src/saglama.ts';
import { installWizard, parseNetworks, pickModelPack } from '../src/sihirbaz.ts';
import { planFarki, regeneratePlan } from '../src/sunucu-kur.ts';
import { bekleyenSaglamaYaz, otomatikSagla, parolaOzeti, parolaSifirla, planImzasi, saglananPlan } from '../src/yerel-saglama.ts';
import { denetle, eksikleriKur } from '../src/bagimlilik.ts';
import { rmSync } from 'node:fs';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'yonga-paket-'));
const quiet = () => {};
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const write = (f: string, data: string | Buffer) => {
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, data);
};

/** Anahtar dosyası + o anahtara güvenen boş kurulum (motor/model kurulumu için yeterli iskelet). */
function setup(base: string) {
  const keys = generateKeys();
  const keyFile = path.join(base, 'imza-ozel.pem');
  writeFileSync(keyFile, keys.privatePem);
  return { keys, keyFile };
}
function emptyInstall(root: string, publicPem: string, rol: 'tek' | 'sunucu' = 'tek'): Install {
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, 'guvenilir-anahtar.pem'), publicPem);
  const inst = new Install(root);
  inst.saveInfo({ bicim: 1, rol, kurulma: '', gecmis: [] });
  return inst;
}

/** Sahte llama.cpp derleme klasörü. */
function fakeLlama(dir: string, cuda: boolean): string {
  write(path.join(dir, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'), 'sahte sunucu');
  write(path.join(dir, 'llama.dll'), 'sahte kitaplık');
  write(path.join(dir, 'ggml-base.dll'), randomBytes(4096));
  if (cuda) write(path.join(dir, 'ggml-cuda.dll'), 'sahte cuda');
  return dir;
}

/**
 * K0 katmanının modellerini küçük sahte dosyalarla değiştirilmiş katalog. Dosyalar kaynak klasöre yazılır: biri
 * <kaynak>\<model kimliği>\<dosya>, diğerleri doğrudan <kaynak>\<dosya> (iki arama biçimi de sınanır).
 */
function fakeK0(srcDir: string): { katalog: Katalog; files: Record<string, Buffer>; gorsel: Record<string, Buffer> } {
  const k = structuredClone(bundledKatalog());
  k.surum = '2026.12.9';
  const files: Record<string, Buffer> = {};
  const ids = ['qwen3.5-9b-q4km', 'qwen3-embedding-0.6b-q8', 'qwen3-reranker-0.6b-q8'];
  for (const id of ids) {
    const m = k.modeller.find((x) => x.id === id)!;
    for (const d of m.dosyalar) {
      const data = Buffer.concat([Buffer.from(`${id}/${d.ad}\n`), randomBytes(2048 + Math.floor(Math.random() * 1024))]);
      d.boyut = data.length;
      d.sha256 = sha(data);
      files[`${id}/${d.ad}`] = data;
      write(id === 'qwen3-embedding-0.6b-q8' ? path.join(srcDir, id, d.ad) : path.join(srcDir, d.ad), data);
    }
  }
  // Görsel üretim modeli: katalogda var, kaynakta yok (sonradan model klasörüne eklenir)
  const gorsel: Record<string, Buffer> = {};
  for (const d of k.modeller.find((x) => x.id === 'z-image-turbo-q4k')!.dosyalar) {
    const data = Buffer.concat([Buffer.from(`z-image-turbo-q4k/${d.ad}\n`), randomBytes(1024)]);
    d.boyut = data.length;
    d.sha256 = sha(data);
    gorsel[d.ad] = data;
  }
  return { katalog: k, files, gorsel };
}

test('engineVersion: llama.cpp derlemesi + arka uç → karşılaştırılabilir sürüm', () => {
  assert.equal(engineVersion({ llamaCpp: 'b13007', arka: 'cuda', cuda: '12.4' }), '13007.124');
  assert.equal(engineVersion({ llamaCpp: '13007', arka: 'cuda', cuda: '13.0' }), '13007.130');
  assert.equal(engineVersion({ llamaCpp: 'b13007', arka: 'cpu' }), '13007.0');
  assert.equal(engineVersion({ llamaCpp: 'b13007', arka: 'vulkan' }), '13007.1');
  assert.throws(() => engineVersion({ llamaCpp: 'son', arka: 'cpu' }), /tanınmadı/);
  assert.throws(() => engineVersion({ llamaCpp: 'b13007', arka: 'cuda' }), /--cuda/);
  // Görsel üretimi (stable-diffusion.cpp) de pakette: derleme numarası üçüncü parça, görselsiz sürümden yeni sayılır
  assert.equal(engineVersion({ llamaCpp: 'b13007', arka: 'cuda', cuda: '12.4', sd: 'master-1278-f5917dd' }), '13007.124.1278');
  assert.equal(engineVersion({ llamaCpp: 'b13007', arka: 'vulkan', sd: '1300-abcdef0' }), '13007.1.1300');
  assert.equal(compareVersions('13007.124.1278', '13007.124'), 1);
  assert.throws(() => engineVersion({ llamaCpp: 'b13007', arka: 'cpu', sd: 'f5917dd' }), /stable-diffusion\.cpp sürüm etiketi tanınmadı/);
  // llama-server --version: b13007'nin gerçek çıktısı ve eski biçim
  assert.equal(parseLlamaBuild('ggml_cuda_init: found 1 CUDA devices\nversion: 1.1.1-dev (build 13007, commit 8f50b1db9)\nbuilt with Clang'), 'b13007');
  assert.equal(parseLlamaBuild('version: 4567 (abc1234)\nbuilt with MSVC 19.4'), 'b4567');
  assert.equal(parseLlamaBuild('error: bilinmeyen'), null);
});

test('ağ yardımcıları: ağ adresi, yerel ağlar (sanal bağdaştırıcılar hariç), --ag doğrulaması', () => {
  assert.equal(networkAddress('192.168.1.37', 24), '192.168.1.0/24');
  assert.equal(networkAddress('10.1.2.3', 8), '10.0.0.0/8');
  assert.equal(networkAddress('172.16.5.4', 20), '172.16.0.0/20');
  assert.equal(networkAddress('1.2.3.4', 32), '1.2.3.4/32');
  assert.equal(networkAddress('1.2.3.4', 0), '0.0.0.0/0');

  const v4 = (address: string, cidr: string, internal = false) => ({ family: 'IPv4', address, cidr, internal, netmask: '', mac: '' }) as NetworkInterfaceInfo;
  const nets = localNetworks({
    Ethernet: [v4('192.168.1.37', '192.168.1.37/24'), { ...v4('fe80::1', 'fe80::1/64'), family: 'IPv6' } as NetworkInterfaceInfo],
    'Wi-Fi': [v4('192.168.1.80', '192.168.1.80/24'), v4('169.254.10.2', '169.254.10.2/16')],
    'vEthernet (WSL)': [v4('172.20.0.1', '172.20.0.1/20')],
    'Loopback Pseudo-Interface 1': [v4('127.0.0.1', '127.0.0.1/8', true)],
    'Ethernet 2': [v4('10.20.30.40', '10.20.30.40/16')],
  });
  assert.deepEqual(nets, [
    { cidr: '192.168.1.0/24', ad: 'Ethernet', adres: '192.168.1.37' },
    { cidr: '10.20.0.0/16', ad: 'Ethernet 2', adres: '10.20.30.40' },
  ]);

  assert.deepEqual(parseNetworks('192.168.1.0/24, 10.0.0.0/8 172.16.0.5'), ['192.168.1.0/24', '10.0.0.0/8', '172.16.0.5']);
  for (const bad of ['192.168.1.300/24', '10.0.0.0/33', 'sunucu', '10.0.0/8']) assert.throws(() => parseNetworks(bad), /Geçersiz ağ/, bad);
});

test('pickModelPack: önerilen katman, yoksa altındaki en büyük, o da yoksa en küçük', () => {
  const p = (katman: string): FoundPackage => ({ dir: `D:\\yonga-modeller-${katman}`, urun: 'yonga-modeller', surum: '2026.12.1', platform: 'hepsi', katman, boyut: 1 });
  const packs = [p('K0'), p('K2'), p('K4')];
  assert.equal(pickModelPack(packs, 'K2')?.katman, 'K2');
  assert.equal(pickModelPack(packs, 'K1')?.katman, 'K0');
  assert.equal(pickModelPack(packs, 'K3')?.katman, 'K2');
  assert.equal(pickModelPack([p('K3'), p('K2')], 'K1')?.katman, 'K2');
  assert.equal(pickModelPack([], 'K2'), null);
  // Ara katman K1.5 (20 GB): "15" değil 1,5 sayılır
  assert.equal(pickModelPack([p('K0'), p('K1.5'), p('K4')], 'K2')?.katman, 'K1.5');
  assert.equal(pickModelPack([p('K0'), p('K1.5'), p('K4')], 'K1.5')?.katman, 'K1.5');
  assert.equal(pickModelPack([p('K0'), p('K2')], 'K1.5')?.katman, 'K0');
  assert.equal(pickModelPack([p('K1.5'), p('K4')], 'K1')?.katman, 'K1.5');
});

test('motor paketi: üretim, CUDA sürücü denetimi, kurulum, aynı sürümde kopyalamama, onarım, kurcalanmış paket', async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const out = path.join(base, 'cikti');
  const src = fakeLlama(path.join(base, 'llama'), true);
  const { dir, manifest } = await buildEnginePackage({ source: src, llamaCpp: 'b13007', cuda: '12.4', outDir: out, keyFile, overwrite: false, log: quiet });
  assert.equal(path.basename(dir), `yonga-motor-b13007-cuda12.4-${process.platform}-${process.arch}`);
  assert.equal(manifest.urun, 'yonga-motor');
  assert.equal(manifest.surum, '13007.124');
  assert.deepEqual(manifest.motor, { llamaCpp: 'b13007', arka: 'cuda', cuda: '12.4' });
  assert.ok(manifest.dosyalar['motor/ggml-cuda.dll']);
  await assert.rejects(buildEnginePackage({ source: src, llamaCpp: 'b13007', cuda: '12.4', outDir: out, keyFile, overwrite: false, log: quiet }), /zaten var/);

  const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem);
  // Sürücü bu motorun CUDA sürümünden eski → kurulmaz
  await assert.rejects(installEngine({ inst, packageDir: dir, cuda: '12.2', log: quiet }), /en az 12\.4/);
  assert.equal(inst.engineDir(), null);
  // Sürücü yok → uyarıyla kurulur (işlemcide çalışır)
  const logs: string[] = [];
  const r1 = await installEngine({ inst, packageDir: dir, cuda: null, log: (s) => logs.push(s) });
  assert.ok(logs.some((l) => /NVIDIA sürücüsü bulunamadı/.test(l)));
  assert.deepEqual([r1.surum, r1.onceki, r1.degisti], ['13007.124', null, true]);
  assert.equal(inst.engineDir(), path.join(inst.engineRoot, '13007.124'));
  const exe = path.join(inst.engineDir()!, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server');
  assert.equal(readFileSync(exe, 'utf8'), 'sahte sunucu');
  assert.equal(JSON.parse(readFileSync(path.join(inst.engineDir()!, '.yonga-motor.json'), 'utf8')).llamaCpp, 'b13007');

  // Aynı sürüm, sağlam → kopyalanmaz, değişmedi
  const r2 = await installEngine({ inst, packageDir: dir, cuda: '13.0', log: quiet });
  assert.deepEqual([r2.onceki, r2.degisti], ['13007.124', false]);
  // Kurulu dosya bozulursa yeniden yazılır
  appendFileSync(exe, 'bozuk');
  await installEngine({ inst, packageDir: dir, cuda: '13.0', log: quiet });
  assert.equal(readFileSync(exe, 'utf8'), 'sahte sunucu');

  // Paketteki dosya kurcalanırsa yeni kurulum reddedilir, yarım klasör kalmaz
  const inst2 = emptyInstall(path.join(base, 'kok2'), keys.publicPem);
  appendFileSync(path.join(dir, 'motor', 'llama.dll'), 'x');
  await assert.rejects(installEngine({ inst: inst2, packageDir: dir, log: quiet }), /doğrulanamadı/);
  assert.equal(inst2.engineDir(), null);
  assert.deepEqual(existsSync(inst2.engineRoot) ? readdirSync(inst2.engineRoot) : [], []);

  // Başka anahtarla imzalı paket ya da yanlış ürün reddedilir
  const other = emptyInstall(path.join(base, 'kok3'), generateKeys().publicPem);
  await assert.rejects(installEngine({ inst: other, packageDir: dir, log: quiet }), /imza/);
  await assert.rejects(installModels({ inst, packageDir: dir, log: quiet }), /yonga-modeller paketi değil/);
});

test('motor paketi + görsel üretimi: sd.cpp motor\\gorsel\\ altına girer (sunucusu girmez), sürüm üç parçalı', async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const src = fakeLlama(path.join(base, 'llama'), true);
  const sd = path.join(base, 'sd');
  for (const f of ['sd-cli.exe', 'stable-diffusion.dll', 'ggml-vulkan.dll', 'sd-server.exe', 'start-server.bat', 'stable-diffusion.cpp.txt']) write(path.join(sd, f), `sahte ${f}`);
  const ortak = { source: src, llamaCpp: 'b13007', cuda: '12.4', crt: null, keyFile, overwrite: false, log: quiet };
  await assert.rejects(buildEnginePackage({ ...ortak, sd, outDir: path.join(base, 'c0') }), /--sd-surum/);
  await assert.rejects(buildEnginePackage({ ...ortak, sd: path.join(base, 'yok'), sdSurum: 'master-1278-f5917dd', outDir: path.join(base, 'c0') }), /sd-cli yok/);
  const { dir, manifest } = await buildEnginePackage({ ...ortak, sd, sdSurum: 'master-1278-f5917dd', outDir: path.join(base, 'cikti') });
  assert.equal(manifest.surum, '13007.124.1278');
  assert.deepEqual(manifest.motor, { llamaCpp: 'b13007', arka: 'cuda', cuda: '12.4', sd: 'master-1278-f5917dd' });
  assert.deepEqual(Object.keys(manifest.dosyalar).filter((r) => r.startsWith('motor/gorsel/')).sort(), [
    'motor/gorsel/ggml-vulkan.dll',
    'motor/gorsel/sd-cli.exe',
    'motor/gorsel/stable-diffusion.cpp.txt',
    'motor/gorsel/stable-diffusion.dll',
  ]);
  assert.match(readFileSync(path.join(dir, 'BENIOKU.txt'), 'utf8'), /görsel üretimi stable-diffusion\.cpp master-1278-f5917dd/);
  // Kurulum: yeni sürüm klasörü (çalışan eski motorun dosyalarının üstüne yazılmaz)
  const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem);
  const r = await installEngine({ inst, packageDir: dir, cuda: '12.4', log: quiet });
  assert.equal(r.surum, '13007.124.1278');
  assert.equal(readFileSync(path.join(inst.engineDir()!, 'gorsel', 'sd-cli.exe'), 'utf8'), 'sahte sd-cli.exe');
  assert.equal(existsSync(path.join(inst.engineDir()!, 'gorsel', 'sd-server.exe')), false);
  assert.equal(JSON.parse(readFileSync(path.join(inst.engineDir()!, '.yonga-motor.json'), 'utf8')).sd, 'master-1278-f5917dd');

  // Komut satırından (kur.bat bu yolu kullanır): --sd ve --sd-surum değer alır; fazladan argüman yutulmaz
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const cliOrtak = [cli, 'motor-paketi', src, '--llama', 'b13007', '--cuda', '12.4', '--crt', 'yok', '--anahtar', keyFile];
  const k = spawnSync(process.execPath, [...cliOrtak, '--sd', sd, '--sd-surum', 'master-1278-f5917dd', '--cikti', path.join(base, 'cli')], { encoding: 'utf8' });
  assert.equal(k.status, 0, k.stdout + k.stderr);
  const cliManifest = JSON.parse(readFileSync(path.join(base, 'cli', path.basename(dir), MANIFEST), 'utf8'));
  assert.deepEqual([cliManifest.surum, cliManifest.motor.sd], ['13007.124.1278', 'master-1278-f5917dd']);
  assert.ok(Object.keys(cliManifest.dosyalar).includes('motor/gorsel/sd-cli.exe'));
  const fazla = spawnSync(process.execPath, [...cliOrtak, 'fazla', '--cikti', path.join(base, 'cli2')], { encoding: 'utf8' });
  assert.equal(fazla.status, 1);
  assert.match(fazla.stdout + fazla.stderr, /beklenmeyen argüman: fazla/);
});

test('model paketi: üretim (sabit bağlantı), katalog özeti denetimi, kurulum, aynı dosyayı atlama, motor planı', async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const out = path.join(base, 'cikti');
  const src = path.join(base, 'kaynak');
  const { katalog, files, gorsel } = fakeK0(src);
  const katFile = path.join(base, 'katalog.json');
  writeFileSync(katFile, JSON.stringify(katalog));

  // Eksik dosya: hangi dosyanın nereden alınacağı listelenir
  await assert.rejects(buildModelPackage({ sources: [path.join(base, 'bos')], katman: 'K0', katalogFile: katFile, outDir: out, keyFile, overwrite: false, log: quiet }), /hiç model dosyası bulunamadı[\s\S]*Qwen3\.5-9B-Q4_K_M\.gguf/);
  // Bir model eksik (rerank): paket eldekilerle üretilir, eksik uyarılır ve BENIOKU'ya yazılır
  const kismiSrc = path.join(base, 'kaynak-kismi');
  for (const [rel, data] of Object.entries(files)) if (!rel.startsWith('qwen3-reranker')) write(path.join(kismiSrc, ...rel.split('/')), data);
  const kismiLog: string[] = [];
  const kismi = await buildModelPackage({ sources: [kismiSrc], katman: 'K0', katalogFile: katFile, outDir: path.join(base, 'cikti-kismi'), keyFile, overwrite: false, log: (l) => kismiLog.push(l) });
  assert.deepEqual(kismi.manifest.modeller!.modeller, ['qwen3.5-9b-q4km', 'qwen3-embedding-0.6b-q8']);
  assert.ok(kismiLog.some((l) => l.startsWith('UYARI: rerank modeli kaynakta yok')), kismiLog.join('\n'));
  assert.match(readFileSync(path.join(kismi.dir, 'BENIOKU.txt'), 'utf8'), /olmayan modeller[\s\S]*rerank: Qwen3-Reranker/);
  // Boyutu tutan ama içeriği farklı dosya: paket silinir
  const badSrc = path.join(base, 'kaynak-bozuk');
  for (const [rel, data] of Object.entries(files)) write(path.join(badSrc, ...rel.split('/')), rel.endsWith('mmproj-F16.gguf') ? Buffer.alloc(data.length, 7) : data);
  await assert.rejects(buildModelPackage({ sources: [badSrc], katman: 'K0', katalogFile: katFile, outDir: out, keyFile, overwrite: false, log: quiet }), /özetle tutmayan[\s\S]*mmproj-F16/);
  assert.equal(existsSync(path.join(out, 'yonga-modeller-K0-2026.12.9')), false);

  const r = await buildModelPackage({ sources: [src], katman: 'k0', katalogFile: katFile, outDir: out, keyFile, overwrite: false, log: quiet });
  assert.equal(path.basename(r.dir), 'yonga-modeller-K0-2026.12.9');
  assert.equal(r.bagli + r.kopyalanan, 4);
  assert.equal(r.manifest.platform, 'hepsi');
  assert.deepEqual(r.manifest.modeller, { katman: 'K0', katalog: '2026.12.9', modeller: ['qwen3.5-9b-q4km', 'qwen3-embedding-0.6b-q8', 'qwen3-reranker-0.6b-q8'] });
  for (const rel of Object.keys(files)) assert.equal(r.manifest.dosyalar[`modeller/${rel}`]?.sha256, sha(files[rel]!), rel);

  // Kurulum: model klasörü kökten ayrı olabilir
  const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem);
  const modelDir = path.join(base, 'D-modeller');
  // Disk yeri denetimi yalnızca kopyalanacak dosyaları sayar (boş klasör: hepsi; okunamayan paket: null)
  const toplam = Object.values(files).reduce((s, d) => s + d.length, 0);
  assert.equal(kopyalanacakModelBoyutu(r.dir, modelDir), toplam);
  assert.equal(kopyalanacakModelBoyutu(path.join(base, 'yok'), modelDir), null);
  const i1 = await installModels({ inst, packageDir: r.dir, modelDir, log: quiet });
  assert.deepEqual([i1.katman, i1.kopyalanan, i1.atlanan], ['K0', 4, 0]);
  for (const [rel, data] of Object.entries(files)) assert.ok(readFileSync(path.join(modelDir, ...rel.split('/'))).equals(data), rel);
  // Modeller klasörde: yeniden kurulum yer istemez; boyutu tutmayan dosya yeniden sayılır
  assert.equal(kopyalanacakModelBoyutu(r.dir, modelDir), 0);
  const [ilkRel, ilkVeri] = Object.entries(files)[0]!;
  const ilkYol = path.join(modelDir, ...ilkRel.split('/'));
  writeFileSync(ilkYol, Buffer.concat([ilkVeri, Buffer.from('x')]));
  assert.equal(kopyalanacakModelBoyutu(r.dir, modelDir), ilkVeri.length);
  writeFileSync(ilkYol, ilkVeri);
  const kurulu = JSON.parse(readFileSync(path.join(inst.modelsDir, 'kurulu.json'), 'utf8'));
  assert.deepEqual([kurulu.katman, kurulu.katalog, kurulu.modelDir], ['K0', '2026.12.9', modelDir]);
  assert.equal(JSON.parse(readFileSync(path.join(inst.modelsDir, 'katalog.json'), 'utf8')).surum, '2026.12.9');
  // İkinci kez, klasör verilmeden: önceki kurulumun klasörüne bakılır, hepsi zaten sağlam
  const i2 = await installModels({ inst, packageDir: r.dir, log: quiet });
  assert.deepEqual([i2.modelDir, i2.kopyalanan, i2.atlanan], [modelDir, 0, 4]);

  // Motor planı kurulu katalogdan üretilir
  const plan = regeneratePlan(inst, null, quiet)!;
  assert.equal(plan.katman, 'K0');
  assert.equal(plan.modelDir, modelDir);
  assert.equal(plan.roller.ana!.baseUrl, 'http://127.0.0.1:8800/v1');
  assert.equal(plan.roller.derin!.sunucuAdi, 'yerel-ana');
  assert.deepEqual(plan.zincirler.embedding, ['embedding']);
  const engines = path.join(inst.serverDir, 'motor');
  assert.match(readFileSync(path.join(engines, 'modeller.ini'), 'utf8'), new RegExp(`model = ${modelDir.replace(/\\/g, '/').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/qwen3\\.5-9b-q4km/`));
  assert.deepEqual(JSON.parse(readFileSync(path.join(engines, 'motor.json'), 'utf8')).motorlar.map((m: { ad: string }) => m.ad), ['router', 'embedding', 'rerank']);
  assert.deepEqual(readSavedPlan(inst)?.katman, 'K0');

  // Bağımlılık denetimi: modeller tamam; dosya silinirse eksik, teslim diskindeki paketten geri kurulur
  const ortam = { rol: 'tek' as const, inst, paketler: findPackages(out), donanim: { gpular: [], cuda: null, ramMiB: 16000, ramBosMiB: 8000, cpu: { ad: 'cpu', mantiksal: 8 }, disk: null }, yonetici: true };
  let [md] = await denetle(ortam, ['modeller']);
  assert.deepEqual([md!.durum, md!.surum], ['tamam', 'K0 (katalog 2026.12.9)']);
  const silinen = path.join(modelDir, 'qwen3-reranker-0.6b-q8', 'qwen3-reranker-0.6b-q8_0.gguf');
  assert.deepEqual(planFarki(inst), [], 'plan diskle tutarlı');
  // Eski sürümün ürettiği (cache-ram'siz) ya da elle düzenlenmiş ayar: denetleyici planı bu sürümün ürettiğine çevirir
  const iniYolu = path.join(engines, 'modeller.ini');
  const iniAsil = readFileSync(iniYolu, 'utf8');
  assert.match(iniAsil, /^cache-ram = \d+$/m);
  write(iniYolu, iniAsil.replace(/^cache-ram = .*\n/m, ''));
  assert.deepEqual(planFarki(inst), ['motor ayarları değişti']);
  regeneratePlan(inst, 'K0', quiet);
  assert.equal(readFileSync(iniYolu, 'utf8'), iniAsil);
  assert.deepEqual(planFarki(inst), []);
  const silinenVeri = readFileSync(silinen);
  rmSync(silinen);
  // Denetleyici farkı görür; plan yenilenince rerank plandan çıkar, sistem eldekilerle sürer
  assert.deepEqual(planFarki(inst), ['rerank: Qwen3-Reranker-0.6B Q8_0 dosyası yok']);
  const eksikPlan = regeneratePlan(inst, readSavedPlan(inst)!.katman, quiet)!;
  assert.equal(eksikPlan.roller.rerank, undefined);
  assert.deepEqual(eksikPlan.zincirler.rerank, []);
  assert.ok(eksikPlan.roller.ana && eksikPlan.roller.embedding);
  assert.deepEqual(JSON.parse(readFileSync(path.join(inst.serverDir, 'motor', 'motor.json'), 'utf8')).motorlar.map((m: { ad: string }) => m.ad), ['router', 'embedding']);
  assert.deepEqual(planFarki(inst), []);
  // mmproj silinirse görsel girdi kapanır, model metinle çalışmaya devam eder
  const mmproj = path.join(modelDir, 'qwen3.5-9b-q4km', 'mmproj-F16.gguf');
  const mmprojVeri = readFileSync(mmproj);
  rmSync(mmproj);
  assert.deepEqual(planFarki(inst), ['görsel girdi dosyası (mmproj) yok']);
  regeneratePlan(inst, 'K0', quiet);
  assert.doesNotMatch(readFileSync(path.join(inst.serverDir, 'motor', 'modeller.ini'), 'utf8'), /mmproj/);
  write(mmproj, mmprojVeri);
  assert.deepEqual(planFarki(inst), ['görsel girdi dosyası (mmproj) kullanılabilir']);
  regeneratePlan(inst, 'K0', quiet);
  // Geri gelen dosya: rerank yeniden kullanılabilir
  write(silinen, silinenVeri);
  assert.deepEqual(planFarki(inst), ['rerank: Qwen3-Reranker-0.6B Q8_0 kullanılabilir']);
  regeneratePlan(inst, 'K0', quiet);
  assert.deepEqual(planFarki(inst), []);
  // Görsel üretimi: model paketinde yoktu (kapalı); dosyaları model klasörüne sonradan konunca açılır
  assert.equal(readSavedPlan(inst)!.gorsel, null);
  assert.deepEqual(readSavedPlan(inst)!.gorselEksik?.length, 3);
  const iniOnce = readFileSync(path.join(engines, 'modeller.ini'), 'utf8') + readFileSync(path.join(engines, 'motor.json'), 'utf8');
  for (const [ad, veri] of Object.entries(gorsel)) write(path.join(modelDir, 'z-image-turbo-q4k', ad), veri);
  assert.deepEqual(planFarki(inst), ['görsel üretimi: Z-Image Turbo (Q4_K) kullanılabilir']);
  regeneratePlan(inst, 'K0', quiet);
  const gp = readSavedPlan(inst)!.gorsel!;
  assert.equal(gp.program, '${motor}\\gorsel\\sd-cli.exe');
  assert.deepEqual(gp.dosyalar, {
    model: path.join(modelDir, 'z-image-turbo-q4k', 'z_image_turbo-Q4_K.gguf'),
    metinKodlayici: path.join(modelDir, 'z-image-turbo-q4k', 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf'),
    vae: path.join(modelDir, 'z-image-turbo-q4k', 'ae.safetensors'),
  });
  assert.equal(readFileSync(path.join(engines, 'modeller.ini'), 'utf8') + readFileSync(path.join(engines, 'motor.json'), 'utf8'), iniOnce, 'sohbet motorları etkilenmez');
  assert.deepEqual(planFarki(inst), []);
  // VAE silinirse görsel üretimi kapanır
  rmSync(path.join(modelDir, 'z-image-turbo-q4k', 'ae.safetensors'));
  assert.deepEqual(planFarki(inst), ['görsel üretimi: Z-Image Turbo (Q4_K) dosyası yok']);
  regeneratePlan(inst, 'K0', quiet);
  assert.equal(readSavedPlan(inst)!.gorsel, null);
  assert.deepEqual(readSavedPlan(inst)!.gorselEksik, ['z-image-turbo-q4k\\ae.safetensors']);
  assert.deepEqual(planFarki(inst), []);
  rmSync(silinen);
  [md] = await denetle(ortam, ['modeller']);
  assert.deepEqual([md!.durum, md!.kaynak], ['eksik', r.dir]);
  assert.ok(md!.ayrinti.includes('yok: rerank (') && md!.ayrinti.includes('sistem eldekilerle çalışır'), md!.ayrinti);
  assert.equal(md!.zorunlu, false, 'sohbet modeli varken eksik model kurulumu durdurmaz');
  const kr = await eksikleriKur(ortam, quiet, { sadece: ['modeller'] });
  assert.deepEqual([kr.kurulan, kr.modellerDegisti, kr.durumlar[0]!.durum], [['modeller'], true, 'tamam']);
  assert.ok(existsSync(silinen));

  // Yerel motor ayarı plan yeniden üretilirken uygulanır; bozuksa plan yazılmaz (yanlış ayarla motor başlamaz)
  const yerelDosya = path.join(engines, 'yerel-ayar.json');
  writeFileSync(yerelDosya, JSON.stringify({ bicim: 1, fitPayiMiB: 128, roller: { ana: { baglam: 16384, ek: { 'n-cpu-moe': 4 } } } }));
  const planLog: string[] = [];
  assert.equal(regeneratePlan(inst, null, (s) => planLog.push(s))!.roller.ana!.baglam, 16384);
  assert.ok(planLog.some((l) => l.includes('Yerel motor ayarı uygulandı')));
  const ini = readFileSync(path.join(engines, 'modeller.ini'), 'utf8');
  assert.match(ini, /\nfit-target = 128\n/);
  assert.match(ini, /\nctx-size = 16384\n/);
  assert.match(ini, /\nn-cpu-moe = 4\n/);
  writeFileSync(yerelDosya, '{"bicim":1,"roller":{"ana":{"ek":{"port":1}}}}');
  assert.throws(() => regeneratePlan(inst, null, quiet), /yerel-ayar\.json: roller\.ana\.ek: "port" kurulumun yönettiği/);
  assert.match(readFileSync(path.join(engines, 'modeller.ini'), 'utf8'), /\nn-cpu-moe = 4\n/, 'önceki plan yerinde kalır');
  rmSync(yerelDosya);
  regeneratePlan(inst, null, quiet);

  // Kurulu olmayan katman (dosyaları yok) seçilemez
  assert.throws(() => regeneratePlan(inst, 'K2', quiet), /K2 katmanının hiçbir sohbet modeli bu bilgisayarda yok/);
  assert.equal(readSavedPlan(inst)?.katman, 'K0');

  // Paketteki katalog.json değiştirilirse kurulum reddedilir
  appendFileSync(path.join(r.dir, 'katalog.json'), ' ');
  await assert.rejects(installModels({ inst, packageDir: r.dir, log: quiet }), /katalog\.json değiştirilmiş/);

  // Teslim diskinde paket bulma
  const found = findPackages(out);
  assert.deepEqual(found.map((f) => [f.urun, f.katman]), [['yonga-modeller', 'K0']]);
});

// ------------------------------------------------------------------ gerçek Gateway

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
}

async function startGateway(base: string, dataDir = path.join(base, 'veri')): Promise<{ url: string; child: ChildProcess; output: () => string }> {
  const port = await freePort();
  const cfg = path.join(base, 'gateway.config.json');
  writeFileSync(cfg, JSON.stringify({ healthIntervalSec: 3600, backupKeepDays: 0, auditRetentionDays: 1 }));
  const env: NodeJS.ProcessEnv = { ...process.env, YONGA_CONFIG: cfg, YONGA_HOST: '127.0.0.1', YONGA_PORT: String(port), YONGA_DATA_DIR: dataDir, YONGA_WEB_DIST: path.join(base, 'web-yok') };
  delete env.YONGA_DEV_SEED;
  const main = path.resolve(import.meta.dirname, '..', '..', '..', 'apps', 'gateway', 'src', 'main.ts');
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', main], { cwd: base, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  child.stdout!.on('data', (d) => (out += d));
  child.stderr!.on('data', (d) => (out += d));
  const url = `http://127.0.0.1:${port}`;
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error(`Gateway çıktı (${child.exitCode}):\n${out}`);
    try {
      if ((await fetch(`${url}/api/me`)).ok) return { url, child, output: () => out };
    } catch {
      /* henüz açılmadı */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error(`Gateway 30 sn içinde açılmadı:\n${out}`);
}

/** Yönetici oturumuyla Gateway'i okur (sağlamanın sonucunu bağımsız denetlemek için). */
async function adminGet(url: string, password: string, paths: string[]): Promise<unknown[]> {
  const login = await fetch(`${url}/api/admin/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const res = [];
  for (const p of paths) res.push(await (await fetch(url + p, { headers: { cookie } })).json());
  return res;
}

test('Gateway sağlama: parola, izinli ağ, model sunucuları, zincirler; tekrar çalıştırılabilir', { timeout: 120_000 }, async () => {
  const base = tmp();
  const { keys } = setup(base);
  const gw = await startGateway(base);
  try {
    // Plan: kapalı portlar (sağlık denetimi hemen "ulaşılamıyor" döner; kullanıcının çalışan motorlarına dokunulmaz)
    const [p1, p2, p3] = [await freePort(), await freePort(), await freePort()];
    const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem);
    const k = bundledKatalog();
    const mp = motorPlani(k, 'K1', { modelDir: path.join(base, 'm'), portlar: { router: p1, embedding: p2, rerank: p3 } });
    writeEnginePlan(inst, k, mp, path.join(base, 'm'));
    const plan = readSavedPlan(inst)!;
    const password = `t-${randomBytes(9).toString('hex')}`;
    const logs: string[] = [];

    const r1 = await provisionGateway({ url: gw.url, password, plan, networks: ['192.168.77.0/24'], log: (s) => logs.push(s) });
    assert.equal(r1.parolaBelirlendi, true);
    assert.deepEqual(Object.keys(r1.sunucular).sort(), ['yerel-ana', 'yerel-derin', 'yerel-embedding', 'yerel-rerank', 'yerel-yedek']);
    // Bu Gateway sürümü "derin" profilini ve profil ayarlarını henüz bilmiyorsa uyarı verilir, kurulum sürer
    for (const u of r1.uyarilar) assert.match(u, /derin|yuksek|profil ayarlarını/, u);

    const [backends, profiles, ips] = (await adminGet(gw.url, password, ['/api/admin/backends', '/api/admin/profiles', '/api/admin/ips'])) as [
      { id: number; name: string; baseUrl: string; model: string; enabled: boolean; etiket?: string }[],
      { id: string; chain: number[] }[],
      { address: string; role: string }[],
    ];
    const byName = Object.fromEntries(backends.map((b) => [b.name, b]));
    assert.equal(byName['yerel-ana']!.baseUrl, `http://127.0.0.1:${p1}/v1`);
    assert.equal(byName['yerel-ana']!.model, 'ana');
    assert.equal(byName['yerel-derin']!.model, 'derin');
    // Model seçicide görünen ad: katalogdaki model adı
    assert.equal(byName['yerel-ana']!.etiket, mp.roller.ana!.modelAdi);
    assert.equal(byName['yerel-embedding']!.baseUrl, `http://127.0.0.1:${p2}/v1`);
    const chain = (id: string) => profiles.find((p) => p.id === id)?.chain.map((n) => backends.find((b) => b.id === n)!.name);
    assert.deepEqual(chain('sohbet'), ['yerel-ana', 'yerel-yedek']);
    assert.deepEqual(chain('ajan'), ['yerel-ana', 'yerel-yedek']);
    assert.deepEqual(chain('hizli'), ['yerel-ana']);
    assert.deepEqual(chain('embedding'), ['yerel-embedding']);
    assert.deepEqual(chain('rerank'), ['yerel-rerank']);
    if (profiles.some((p) => p.id === 'derin')) assert.deepEqual(chain('derin'), ['yerel-derin', 'yerel-ana']);
    if (profiles.some((p) => p.id === 'yuksek')) assert.deepEqual(chain('yuksek'), ['yerel-ana', 'yerel-yedek'], 'K1: yüksek eforun ayrı modeli yok');
    assert.ok(ips.some((i) => i.address === '192.168.77.0/24' && i.role === 'user'));

    // İkinci kez (ör. modelleri-tanimla): giriş yapılır, kopya kayıt açılmaz; değişen adres güncellenir
    const p4 = await freePort();
    const mp2 = motorPlani(k, 'K1', { modelDir: path.join(base, 'm'), portlar: { router: p1, embedding: p4, rerank: p3 } });
    writeEnginePlan(inst, k, mp2, path.join(base, 'm'));
    const r2 = await provisionGateway({ url: gw.url, password, plan: readSavedPlan(inst)!, networks: ['192.168.77.0/24'], log: quiet });
    assert.equal(r2.parolaBelirlendi, false);
    assert.deepEqual(r2.sunucular, r1.sunucular);
    const [backends2, ips2] = (await adminGet(gw.url, password, ['/api/admin/backends', '/api/admin/ips'])) as [{ name: string; baseUrl: string }[], { address: string }[]];
    assert.equal(backends2.length, 5);
    assert.equal(backends2.find((b) => b.name === 'yerel-embedding')!.baseUrl, `http://127.0.0.1:${p4}/v1`);
    assert.equal(ips2.filter((i) => i.address === '192.168.77.0/24').length, 1);

    // Üçüncü kez, yedek ve rerank modelinin dosyası yok: o sunucular kapatılır (silinmez), zincirlerden çıkar
    const mp3 = motorPlani(k, 'K1', {
      modelDir: path.join(base, 'm'),
      portlar: { router: p1, embedding: p4, rerank: p3 },
      dosyaVar: (d) => d.modelId !== 'gpt-oss-20b' && !d.modelId.startsWith('qwen3-reranker'),
    });
    writeEnginePlan(inst, k, mp3, path.join(base, 'm'));
    const logs3: string[] = [];
    await provisionGateway({ url: gw.url, password, plan: readSavedPlan(inst)!, networks: [], log: (s) => logs3.push(s) });
    const [backends3, profiles3] = (await adminGet(gw.url, password, ['/api/admin/backends', '/api/admin/profiles'])) as [
      { id: number; name: string; enabled: boolean }[],
      { id: string; chain: number[] }[],
    ];
    const kapali = backends3.filter((b) => !b.enabled).map((b) => b.name).sort();
    assert.deepEqual(kapali, ['yerel-rerank', 'yerel-yedek']);
    const chain3 = (id: string) => profiles3.find((p) => p.id === id)?.chain.map((n) => backends3.find((b) => b.id === n)!.name);
    assert.deepEqual(chain3('sohbet'), ['yerel-ana']);
    assert.deepEqual(chain3('rerank'), []);
    assert.ok(logs3.some((l) => l === 'Model sunucusu kapatıldı (modeli bu planda yok): yerel-yedek'), logs3.join('\n'));
    assert.ok(logs3.some((l) => l === 'Zincir: rerank → (boş: bu iş için model yok)'), logs3.join('\n'));
    assert.deepEqual(readSavedPlan(inst)!.eksik!.map((e) => e.rol).sort(), ['rerank', 'yedek']);

    // Yanlış parola
    await assert.rejects(provisionGateway({ url: gw.url, password: 'yanlis-parola-123', plan, networks: [], log: quiet }), /girişi başarısız/);
    // Efor ayarları sözleşmesi: dört profil, bütçe değerleri
    assert.deepEqual(Object.keys(PROFIL_AYARLARI), ['hizli', 'sohbet', 'ajan', 'yuksek', 'derin']);
    assert.equal(PROFIL_AYARLARI.yuksek!.dusunmeButcesi, 32768);
    assert.equal(PROFIL_AYARLARI.derin!.dusunmeButcesi, -1);
    assert.equal(PROFIL_AYARLARI.hizli!.dusunmeButcesi, 0);
  } finally {
    gw.child.kill();
  }
});

test('kendiliğinden tanımlama: bekleyen parola ve ağ, plan değişince yeniden, değişmezse dokunulmaz', { timeout: 120_000 }, async () => {
  const base = tmp();
  const { keys } = setup(base);
  const inst = emptyInstall(path.join(base, 'kok'), keys.publicPem);
  const gw = await startGateway(base, path.join(inst.serverDir, 'veri'));
  try {
    const port = Number(new URL(gw.url).port);
    const [p1, p2, p3] = [await freePort(), await freePort(), await freePort()];
    const k = bundledKatalog();
    writeEnginePlan(inst, k, motorPlani(k, 'K1', { modelDir: path.join(base, 'm'), portlar: { router: p1, embedding: p2, rerank: p3 } }), path.join(base, 'm'));
    const password = `t-${randomBytes(9).toString('hex')}`;
    assert.match(parolaOzeti(password), /^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    assert.ok(bekleyenSaglamaYaz(inst, { password, networks: ['10.9.0.0/16'] }));
    assert.equal(bekleyenSaglamaYaz(inst, {}), false);

    const logs: string[] = [];
    const r1 = await otomatikSagla(inst, { port, log: (l) => logs.push(l) });
    assert.equal(r1.tanimlandi, true);
    // Özet Gateway'in biçiminde: aşağıdaki adminGet bu parolayla giriş yapabiliyor
    assert.ok(logs.includes('Yönetici parolası belirlendi (kurulumda verilen).'), logs.join('\n'));
    assert.equal(existsSync(path.join(inst.serverDir, 'bekleyen-saglama.json')), false, 'bekleyen dosya silinir');
    const [backends, ips] = (await adminGet(gw.url, password, ['/api/admin/backends', '/api/admin/ips'])) as [{ name: string; baseUrl: string }[], { address: string }[]];
    assert.equal(backends.find((b) => b.name === 'yerel-ana')!.baseUrl, `http://127.0.0.1:${p1}/v1`);
    assert.ok(ips.some((i) => i.address === '10.9.0.0/16'));
    assert.equal(saglananPlan(inst), planImzasi(readSavedPlan(inst)));

    // Plan aynı: yöneticinin değişikliklerine dokunulmaz
    assert.equal((await otomatikSagla(inst, { port, log: quiet })).tanimlandi, false);
    // Plan değişti (motor portu): yeniden tanımlanır
    const p4 = await freePort();
    writeEnginePlan(inst, k, motorPlani(k, 'K1', { modelDir: path.join(base, 'm'), portlar: { router: p4, embedding: p2, rerank: p3 } }), path.join(base, 'm'));
    assert.equal((await otomatikSagla(inst, { port, log: quiet })).tanimlandi, true);
    const [b2] = (await adminGet(gw.url, password, ['/api/admin/backends'])) as [{ name: string; baseUrl: string }[]];
    assert.equal(b2.find((b) => b.name === 'yerel-ana')!.baseUrl, `http://127.0.0.1:${p4}/v1`);
    assert.equal(b2.length, backends.length, 'kopya kayıt yok');

    // Unutulan parola: sunucuda sıfırlanır; eski parola ve açık oturumlar geçersiz olur, denetim kaydına düşer
    const login = async (p: string) =>
      fetch(`${gw.url}/api/admin/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: p }) });
    const eskiOturum = (await login(password)).headers.get('set-cookie')!.split(';')[0]!;
    const yeni = `y-${randomBytes(9).toString('hex')}`;
    assert.equal(parolaSifirla(inst, yeni), true);
    assert.equal((await login(password)).status, 401);
    assert.equal((await fetch(`${gw.url}/api/admin/backends`, { headers: { cookie: eskiOturum } })).status, 401);
    const [denetim] = (await adminGet(gw.url, yeni, ['/api/admin/audit'])) as [{ action: string }[]];
    assert.ok(denetim.some((r) => r.action === 'yonetici.parola-sifirlandi'), JSON.stringify(denetim).slice(0, 300));
    assert.equal(parolaSifirla(emptyInstall(path.join(base, 'bos'), keys.publicPem), yeni), false, 'veritabanı yoksa false');
  } finally {
    gw.child.kill();
  }
});

// ------------------------------------------------------------------ tek bilgisayar: baştan sona

/** Sahte uygulama paketi (node\node.exe metin) — kurulum akışı için yeterli. */
async function appPackage(dir: string, keys: { publicPem: string; privatePem: string }): Promise<string> {
  for (const [rel, c] of Object.entries({ 'node/node.exe': 'sahte node', 'app/baslat.mjs': '// giriş', 'kur.cmd': '@echo off' })) write(path.join(dir, ...rel.split('/')), c);
  writeFileSync(path.join(dir, PACKAGE_KEY), keys.publicPem);
  const m = await buildManifest(dir, { urun: 'yonga', surum: '1.0.0', anahtar: fingerprint(keys.publicPem) });
  const bytes = manifestBytes(m);
  writeFileSync(path.join(dir, MANIFEST), bytes);
  writeFileSync(path.join(dir, SIGNATURE), signBytes(bytes, keys.privatePem));
  return dir;
}

test('sihirbaz, sessiz tek bilgisayar kurulumu (hizmetsiz): teslim diskindeki motor ve model paketini kendisi bulur', async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const disk = path.join(base, 'teslim');
  const app = await appPackage(path.join(disk, `yonga-1.0.0-${process.platform}-${process.arch}`), keys);
  const eng = await buildEnginePackage({ source: fakeLlama(path.join(base, 'llama'), false), llamaCpp: 'b13007', outDir: disk, keyFile, overwrite: false, log: quiet });
  const { katalog } = fakeK0(path.join(base, 'kaynak'));
  writeFileSync(path.join(base, 'katalog.json'), JSON.stringify(katalog));
  const mods = await buildModelPackage({ sources: [path.join(base, 'kaynak')], katman: 'K0', katalogFile: path.join(base, 'katalog.json'), outDir: disk, keyFile, overwrite: false, log: quiet });
  assert.deepEqual(findPackages(disk).map((p) => p.urun).sort(), ['yonga', 'yonga-modeller', 'yonga-motor']);

  const prevHome = process.env.YONGA_HOME;
  process.env.YONGA_HOME = path.join(base, 'home');
  try {
    const logs: string[] = [];
    const root = path.join(base, 'Yonga');
    const flags: Record<string, string | true> = { rol: 'tek', hedef: root, 'hizmet-yok': true, evet: true, 'path-yok': true, 'kisayol-yok': true };
    const args = { str: (k: string) => (typeof flags[k] === 'string' ? (flags[k] as string) : null), has: (k: string) => k in flags, all: (k: string) => (typeof flags[k] === 'string' ? [flags[k] as string] : []) };
    assert.equal(await installWizard(args, app, (s) => logs.push(s)), 0);
    const inst = new Install(root);
    assert.ok(logs.some((l) => l.includes(`Motor paketi: ${path.basename(eng.dir)}`)), logs.join('\n'));
    assert.ok(logs.some((l) => l.includes(`Model paketi: ${path.basename(mods.dir)}`)), logs.join('\n'));
    assert.equal(inst.info().rol, 'tek');
    assert.deepEqual(inst.info().gecmis.map((g) => g.islem), ['kur', 'motor', 'modeller']);
    // Sunucu ve istemci başlatıcıları birlikte
    for (const f of ['yonga.cmd', 'yonga-kurulum.cmd', 'yonga-sunucu.cmd', 'yonga-olcum.cmd']) assert.ok(existsSync(path.join(root, f)), f);
    // Gateway yalnızca bu bilgisayardan erişilir
    const gcfg = JSON.parse(readFileSync(path.join(root, 'sunucu', 'gateway.config.json'), 'utf8'));
    assert.equal(gcfg.host, '127.0.0.1');
    assert.equal(inst.engineDir(), path.join(root, 'motor', '13007.0'));
    assert.equal(readSavedPlan(inst)?.katman, 'K0');
    assert.ok(existsSync(path.join(root, 'modeller', 'qwen3.5-9b-q4km', 'Qwen3.5-9B-Q4_K_M.gguf')));
    // Ajan aynı bilgisayardaki Gateway'e bağlanır
    assert.equal(JSON.parse(readFileSync(path.join(base, 'home', 'config.json'), 'utf8')).sunucu, 'http://127.0.0.1:8780');
    assert.ok(logs.some((l) => /yonga-sunucu\.cmd/.test(l)), 'hizmetsiz kurulumda nasıl başlatılacağı yazılmalı');
  } finally {
    if (prevHome === undefined) delete process.env.YONGA_HOME;
    else process.env.YONGA_HOME = prevHome;
  }
});

test('sihirbaz, model paketi olmadan: hazır GGUF --model ile bir role verilir ve taşınır, plan onu kullanır', async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const disk = path.join(base, 'teslim');
  const app = await appPackage(path.join(disk, `yonga-1.0.0-${process.platform}-${process.arch}`), keys);
  await buildEnginePackage({ source: fakeLlama(path.join(base, 'llama'), false), llamaCpp: 'b13007', outDir: disk, keyFile, overwrite: false, log: quiet });
  // Katalogda olmayan küçük bir GGUF (başlık: llama, bağlam 8192)
  const kv = (k: string, t: number, v: Buffer) => {
    const kb = Buffer.from(k);
    const n = Buffer.alloc(8);
    n.writeBigUInt64LE(BigInt(kb.length));
    const tb = Buffer.alloc(4);
    tb.writeUInt32LE(t);
    return Buffer.concat([n, kb, tb, v]);
  };
  const str = (s: string) => {
    const b = Buffer.from(s);
    const n = Buffer.alloc(8);
    n.writeBigUInt64LE(BigInt(b.length));
    return Buffer.concat([n, b]);
  };
  const ctx = Buffer.alloc(4);
  ctx.writeUInt32LE(8192);
  const head = Buffer.alloc(24);
  head.write('GGUF', 0, 'latin1');
  head.writeUInt32LE(3, 4);
  head.writeBigUInt64LE(0n, 8);
  head.writeBigUInt64LE(2n, 16);
  const gguf = path.join(base, 'hazir', 'Kucuk-Model.gguf');
  write(gguf, Buffer.concat([head, kv('general.architecture', 8, str('llama')), kv('llama.context_length', 4, ctx), randomBytes(2048)]));

  const prevHome = process.env.YONGA_HOME;
  process.env.YONGA_HOME = path.join(base, 'home');
  try {
    const logs: string[] = [];
    const root = path.join(base, 'Yonga');
    const flags: Record<string, string | true> = { rol: 'tek', hedef: root, katman: 'K0', model: `ana=${gguf}`, tasi: true, 'hizmet-yok': true, evet: true, 'path-yok': true, 'kisayol-yok': true };
    const args = { str: (k: string) => (typeof flags[k] === 'string' ? (flags[k] as string) : null), has: (k: string) => k in flags, all: (k: string) => (typeof flags[k] === 'string' ? [flags[k] as string] : []) };
    assert.equal(await installWizard(args, app, (s) => logs.push(s)), 0);
    const inst = new Install(root);
    assert.ok(logs.some((l) => l.includes('Hazır modeller: Kucuk-Model taşınacak')), logs.join('\n'));
    assert.ok(logs.some((l) => l.includes('Modeli olmayan roller: embedding')), logs.join('\n'));
    assert.deepEqual(inst.info().gecmis.map((g) => g.islem), ['kur', 'motor', 'modeller']);
    assert.equal(existsSync(gguf), false, 'taşındı');
    assert.ok(existsSync(path.join(root, 'modeller', 'yerel-kucuk-model', 'Kucuk-Model.gguf')));
    const plan = readSavedPlan(inst)!;
    assert.deepEqual([plan.katman, plan.roller.ana!.modelId, plan.roller.ana!.baglam], ['K0', 'yerel-kucuk-model', 8192]);
    assert.deepEqual(plan.zincirler.embedding, []);
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'sunucu', 'motor', 'motor.json'), 'utf8')).motorlar.map((m: { ad: string }) => m.ad), ['router']);
  } finally {
    if (prevHome === undefined) delete process.env.YONGA_HOME;
    else process.env.YONGA_HOME = prevHome;
  }
});

test('paket bekleyen seçenek: hazır model klasörü kurulumdan önce açıklayıcı hatayla durur; sihirbazda --model-yolu sayılır', async () => {
  const base = tmp();
  const { keys, keyFile } = setup(base);
  const disk = path.join(base, 'teslim');
  const app = await appPackage(path.join(disk, `yonga-1.0.0-${process.platform}-${process.arch}`), keys);
  await buildEnginePackage({ source: fakeLlama(path.join(base, 'llama'), false), llamaCpp: 'b13007', outDir: disk, keyFile, overwrite: false, log: quiet });
  const gguf = path.join(base, 'D', 'qwen4');
  mkdirSync(path.join(gguf, 'alt'), { recursive: true });
  writeFileSync(path.join(gguf, 'alt', 'Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf'), 'x');
  const bos = path.join(base, 'bos');
  mkdirSync(bos);
  assert.equal(hazirModelDosyasiVar(gguf), true);
  assert.equal(hazirModelDosyasiVar(bos), false);
  assert.throws(
    () => paketKlasoruDenetle(gguf, 'model'),
    (e: Error) =>
      /bir model paketi değil \(MANIFEST\.json yok\)/.test(e.message) &&
      /hazır model dosyaları var/.test(e.message) &&
      e.message.includes(`--model-yolu "${gguf}"`) &&
      e.message.includes(`modeller-ekle "${gguf}"`),
  );
  assert.throws(() => paketKlasoruDenetle(bos, 'motor'), (e: Error) => /bir motor paketi değil/.test(e.message) && !/hazır model/.test(e.message));
  assert.throws(() => paketKlasoruDenetle(path.join(base, 'yok'), 'model'), /Model paketi klasörü yok/);
  paketKlasoruDenetle(app, 'model'); // MANIFEST.json olan klasör geçer; ürün ve imza kurulumda denetlenir

  const prevHome = process.env.YONGA_HOME;
  process.env.YONGA_HOME = path.join(base, 'home');
  try {
    const root = path.join(base, 'Yonga');
    const args = (ek: Record<string, string>) => {
      const flags: Record<string, string | true> = { rol: 'tek', hedef: root, katman: 'K0', 'hizmet-yok': true, evet: true, 'path-yok': true, 'kisayol-yok': true, ...ek };
      return {
        str: (k: string) => (typeof flags[k] === 'string' ? (flags[k] as string) : null),
        has: (k: string) => k in flags,
        all: (k: string) => (k !== 'modeller' && typeof flags[k] === 'string' ? [flags[k] as string] : []),
      };
    };
    // Ne paket ne hazır model klasörü: hiçbir şey kurulmadan durur
    await assert.rejects(installWizard(args({ modeller: bos }), app, () => {}), /bir model paketi değil/);
    assert.equal(existsSync(root), false, 'yarım kurulum kalmamalı');
    // Hazır model dosyalarının klasörü: --model-yolu sayılır (bu dal paketsiz yerleştirir), kurulum sürer
    const logs: string[] = [];
    assert.equal(await installWizard(args({ modeller: gguf }), app, (s) => logs.push(s)), 0);
    assert.ok(logs.some((l) => l.includes(`NOT: ${gguf} bir model paketi değil`)), logs.join('\n'));
    assert.ok(logs.some((l) => l.includes('Hazır model dosyaları:')), logs.join('\n'));
    assert.ok(logs.some((l) => l.includes('Kullanılabilecek model bulunamadı')), logs.join('\n'));
    assert.equal(new Install(root).info().rol, 'tek');
  } finally {
    if (prevHome === undefined) delete process.env.YONGA_HOME;
    else process.env.YONGA_HOME = prevHome;
  }
});
