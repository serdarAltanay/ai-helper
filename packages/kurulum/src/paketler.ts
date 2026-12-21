// Motor (llama.cpp) ve model paketleri: geliştirme bilgisayarında üretim, sunucuda kurulum.
//
// Teslim diski:
//   KUR.cmd
//   yonga-<sürüm>-win32-x64\                      uygulama paketi (kur.cmd, node, app)
//   yonga-motor-b13007-cuda12.4-win32-x64\       motor\llama-server.exe + DLL'ler
//   yonga-modeller-K2-2026.12.1\                 katalog.json + modeller\<model kimliği>\<dosya>.gguf
// Hepsi aynı anahtarla imzalı (MANIFEST.json + MANIFEST.sig, dosya başına SHA-256).
//
// Kurulumda:
//   <kök>\motor\<sürüm>\llama-server.exe, <kök>\motor\aktif           (eski motor sürümleri geri dönüş için kalır)
//   <model klasörü>\<model kimliği>\<dosya>                             (varsayılan <kök>\modeller)
//   <kök>\modeller\katalog.json, <kök>\modeller\kurulu.json
//   <kök>\sunucu\motor\modeller.ini, motor.json, plan.json              (motor planı; denetleyici okur)
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cudaAtLeast } from './donanim.ts';
import { bundledKatalog, motorPlani, parseKatalog, profileChains, readKatalog, type Katalog, type MotorPlani, type RolAdi } from './katalog.ts';
import { copyVerified, type Install } from './layout.ts';
import {
  ANY_PLATFORM,
  buildManifest,
  checkManifest,
  fingerprint,
  isValidVersion,
  manifestBytes,
  MANIFEST,
  PACKAGE_KEY,
  PackageError,
  PLATFORM,
  readSignedManifest,
  sha256File,
  signBytes,
  SIGNATURE,
  totalSize,
  verifyFiles,
  type EngineMeta,
  type Manifest,
  type ManifestFile,
  type Product,
} from './manifest.ts';
import { loadKey } from './paket.ts';
import { serverPaths } from './sunucu.ts';
import { VC_DLL, vcSurumu, vsCrtKlasoru } from './vc.ts';

type Log = (s: string) => void;

const gb = (n: number) => `${(n / 1e9).toFixed(n < 10e9 ? 2 : 1)} GB`;

function writeAtomic(file: string, data: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export async function signPackage(
  dir: string,
  keyFile: string,
  meta: { urun: Product; surum: string; platform?: string; motor?: EngineMeta; modeller?: Manifest['modeller']; bagimliliklar?: Manifest['bagimliliklar'] },
  log: Log,
): Promise<Manifest> {
  const key = loadKey(keyFile);
  writeFileSync(path.join(dir, PACKAGE_KEY), key.publicPem);
  log('Özetler hesaplanıyor…');
  let last = 0;
  const manifest = await buildManifest(dir, { ...meta, anahtar: fingerprint(key.publicPem) }, (done, total) => {
    if (Date.now() - last > 5000) {
      last = Date.now();
      log(`  ${done} / ${total} dosya`);
    }
  });
  const bytes = manifestBytes(manifest);
  writeFileSync(path.join(dir, MANIFEST), bytes);
  writeFileSync(path.join(dir, SIGNATURE), signBytes(bytes, key.privatePem) + '\n');
  return manifest;
}

function freshDir(dir: string, overwrite: boolean): void {
  if (existsSync(dir)) {
    if (!overwrite) throw new PackageError(`${dir} zaten var. Silin ya da --uzerine-yaz kullanın.`);
    rmSync(dir, { recursive: true, force: true });
  }
  mkdirSync(dir, { recursive: true });
}

// ------------------------------------------------------------------ motor paketi

/**
 * b13007 + cuda 12.4 → "13007.124"; cpu → "13007.0"; vulkan → "13007.1" (sürüm karşılaştırması için sayısal).
 * Görsel üretimi (sd.cpp master-1278-…) da varsa üçüncü parça: "13007.124.1278".
 */
export function engineVersion(m: EngineMeta): string {
  const n = /^b?(\d+)$/.exec(m.llamaCpp)?.[1];
  if (!n) throw new PackageError(`llama.cpp sürüm etiketi tanınmadı: ${m.llamaCpp} (ör. b13007)`);
  const sd = m.sd ? `.${sdDerlemeNo(m.sd)}` : '';
  if (m.arka === 'cuda') {
    const c = /^(\d+)\.(\d)$/.exec(m.cuda ?? '');
    if (!c) throw new PackageError(`CUDA derlemesi için --cuda <sürüm> verin (ör. 12.4).`);
    return `${n}.${c[1]}${c[2]}${sd}`;
  }
  return `${n}.${m.arka === 'cpu' ? 0 : 1}${sd}`;
}

/** stable-diffusion.cpp sürüm etiketi (master-1278-f5917dd) → derleme numarası (1278). */
export function sdDerlemeNo(etiket: string): number {
  const n = /^(?:master-)?(\d+)-[0-9a-f]{7,40}$/i.exec(etiket)?.[1];
  if (!n) throw new PackageError(`stable-diffusion.cpp sürüm etiketi tanınmadı: ${etiket} (ör. master-1278-f5917dd; yayın sayfasındaki ad)`);
  return Number(n);
}

/** sd.cpp yayınında motor paketine girmeyenler: HTTP sunucusu ve onun başlatma betikleri (Gateway sd-cli kullanır). */
const SD_GEREKSIZ = /^(sd-server(\.exe)?|start-server\.(bat|sh))$/i;

/**
 * llama-server --version çıktısından derleme numarası. Yeni biçim "version: 1.1.1-dev (build 13007, commit …)"
 * (b13007'de görüldü; baştaki sayı derleme değil), eski biçim "version: 4567 (abc123)".
 */
export function parseLlamaBuild(text: string): string | null {
  const m = /\(build\s+(\d+)/.exec(text) ?? /version:\s*(\d+)\s*\(/.exec(text);
  return m ? `b${m[1]}` : null;
}

export function detectLlamaBuild(exe: string): string | null {
  const r = spawnSync(exe, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  return parseLlamaBuild(`${r.stdout ?? ''}${r.stderr ?? ''}`);
}

export async function buildEnginePackage(o: {
  source: string;
  llamaCpp?: string;
  arka?: EngineMeta['arka'];
  cuda?: string;
  /** VC++ çalışma zamanı DLL'lerinin alınacağı klasör (Microsoft.VC14x.CRT); verilmezse Visual Studio'da aranır, null: eklenmez */
  crt?: string | null;
  /** Görsel üretimi: stable-diffusion.cpp yayın klasörü (sd-cli.exe ve DLL'leri) → motor\gorsel\ */
  sd?: string | null;
  /** sd.cpp sürüm etiketi (ör. master-1278-f5917dd); sd verilince gerekli */
  sdSurum?: string;
  outDir: string;
  keyFile: string;
  overwrite: boolean;
  log: Log;
}): Promise<{ dir: string; manifest: Manifest }> {
  const exeName = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const exe = path.join(o.source, exeName);
  if (!existsSync(exe)) throw new PackageError(`${o.source} içinde ${exeName} yok (llama.cpp derleme klasörünü verin).`);
  const files = readdirSync(o.source);
  const arka = o.arka ?? (files.some((f) => /^ggml-cuda\.(dll|so)$/i.test(f)) ? 'cuda' : files.some((f) => /^ggml-vulkan/i.test(f)) ? 'vulkan' : 'cpu');
  const llamaCpp = o.llamaCpp ?? detectLlamaBuild(exe);
  if (!llamaCpp) throw new PackageError('llama.cpp sürümü okunamadı; --llama b13007 biçiminde verin.');
  let sdSurum: string | undefined;
  if (o.sd) {
    const sdExe = path.join(o.sd, process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli');
    if (!existsSync(sdExe)) throw new PackageError(`${o.sd} içinde sd-cli yok (stable-diffusion.cpp yayın klasörünü verin).`);
    if (!o.sdSurum) throw new PackageError('Görsel üretimi için --sd-surum <etiket> verin (ör. master-1278-f5917dd).');
    sdDerlemeNo(o.sdSurum);
    sdSurum = o.sdSurum;
  }
  const meta: EngineMeta = { llamaCpp, arka, ...(arka === 'cuda' ? { cuda: o.cuda } : {}), ...(sdSurum ? { sd: sdSurum } : {}) };
  const surum = engineVersion(meta);
  const dir = path.join(o.outDir, `yonga-motor-${llamaCpp}-${arka}${meta.cuda ?? ''}-${PLATFORM}`);
  freshDir(dir, o.overwrite);
  o.log(`Kopyalanıyor: ${o.source}`);
  copyTree(o.source, path.join(dir, 'motor'));
  if (o.sd) {
    o.log(`Görsel üretimi (stable-diffusion.cpp ${sdSurum}): ${o.sd}`);
    copyTree(o.sd, path.join(dir, 'motor', 'gorsel'), (ad) => !SD_GEREKSIZ.test(ad));
  }
  // llama.cpp VC++ çalışma zamanını ister ama taşımaz: yerel kopya, hedefte sistem kurulumu olmasa da motoru açar.
  const motorDir = path.join(dir, 'motor');
  if (process.platform === 'win32' && o.crt !== null && !VC_DLL.every((f) => existsSync(path.join(motorDir, f)))) {
    const crt = o.crt ?? vsCrtKlasoru();
    if (!crt) {
      o.log('UYARI: Visual Studio CRT klasörü bulunamadı; VC++ çalışma zamanı motor paketine eklenmedi (hedefte yonga-bagimliliklar paketi gerekir). --crt <klasör> ile verin.');
    } else {
      for (const f of VC_DLL) {
        if (!existsSync(path.join(crt, f))) throw new PackageError(`${crt} içinde ${f} yok.`);
        copyFileSync(path.join(crt, f), path.join(motorDir, f));
      }
      o.log(`VC++ çalışma zamanı eklendi (yerel kopya, ${vcSurumu(motorDir) ?? 'sürüm okunamadı'}): ${crt}`);
    }
  }
  writeFileSync(
    path.join(dir, 'BENIOKU.txt'),
    `Yonga motor paketi: llama.cpp ${llamaCpp} (${arka}${meta.cuda ? ` ${meta.cuda}` : ''}, ${PLATFORM})` +
      (sdSurum ? ` + görsel üretimi stable-diffusion.cpp ${sdSurum} (Vulkan)` : '') +
      `\r\n\r\n` +
      `İlk kurulumda KUR.cmd bu paketi kendisi bulur. Sonradan motor güncellemek için (yönetici olarak):\r\n` +
      `  yonga-kurulum motor-kur "<bu klasör>"\r\n` +
      (arka === 'cuda' ? `\r\nNVIDIA sürücüsü en az CUDA ${meta.cuda} desteklemeli (nvidia-smi başlığında görünür).\r\n` : ''),
  );
  const manifest = await signPackage(dir, o.keyFile, { urun: 'yonga-motor', surum, motor: meta }, o.log);
  o.log(`Tamam: motor ${surum}, ${Object.keys(manifest.dosyalar).length} dosya, ${gb(totalSize(manifest))}`);
  return { dir, manifest };
}

function copyTree(src: string, dest: string, al: (ad: string) => boolean = () => true): void {
  mkdirSync(dest, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    if (!al(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyTree(s, d, al);
    else if (e.isFile()) copyFileSync(s, d);
  }
}

/** Paket klasöründeki dosyaları alt klasörle süzerek kurulum hedefine doğrulayarak kopyalar. */
async function copyFromPackage(
  pkgDir: string,
  m: Manifest,
  prefix: string,
  destDir: string,
  log: Log,
  o: { skipSame?: boolean; progressBytes?: number } = {},
): Promise<{ kopyalanan: number; atlanan: number; bayt: number }> {
  const entries = Object.entries(m.dosyalar).filter(([rel]) => rel.startsWith(prefix));
  let kopyalanan = 0;
  let atlanan = 0;
  let bayt = 0;
  for (const [rel, f] of entries) {
    const dest = path.join(destDir, ...rel.slice(prefix.length).split('/'));
    if (o.skipSame && existsSync(dest) && statSync(dest).size === f.boyut) {
      if ((await sha256File(dest)) === f.sha256) {
        atlanan++;
        continue;
      }
    }
    const big = f.boyut >= (o.progressBytes ?? 200e6);
    const t0 = Date.now();
    if (big) log(`  ${rel.slice(prefix.length)} (${gb(f.boyut)}) kopyalanıyor…`);
    const tmp = `${dest}.yaziliyor`;
    await copyVerified(path.join(pkgDir, ...rel.split('/')), tmp, f, rel);
    rmSync(dest, { force: true });
    renameSync(tmp, dest);
    if (big) log(`    tamam, ${((f.boyut / 1e6) / Math.max(0.001, (Date.now() - t0) / 1000)).toFixed(0)} MB/sn (özet doğrulandı)`);
    kopyalanan++;
    bayt += f.boyut;
  }
  return { kopyalanan, atlanan, bayt };
}

export interface EngineInstallResult {
  surum: string;
  dir: string;
  onceki: string | null;
  meta: EngineMeta | undefined;
  degisti: boolean;
}

/**
 * Motor paketini <kök>\motor\<sürüm>\ altına kurar ve etkin yapar. Aynı sürüm zaten sağlamsa kopyalanmaz.
 * cuda: bu bilgisayarın sürücüsünün desteklediği CUDA sürümü (null: denetlenmez).
 */
export async function installEngine(o: { inst: Install; packageDir: string; cuda?: string | null; log: Log }): Promise<EngineInstallResult> {
  const { inst, log } = o;
  const dir = path.resolve(o.packageDir);
  const { manifest: m } = readSignedManifest(dir, inst.trustedKey());
  checkManifest(m, 'yonga-motor');
  const meta = m.motor;
  log(`Motor paketi: llama.cpp ${meta?.llamaCpp ?? '?'} (${meta?.arka ?? '?'}${meta?.cuda ? ` ${meta.cuda}` : ''})${meta?.sd ? ` + görsel üretimi (sd.cpp ${meta.sd})` : ''}, ${gb(totalSize(m))}`);
  if (meta?.arka === 'cuda' && meta.cuda && o.cuda !== undefined) {
    // Sürücü yoksa llama.cpp CUDA arka ucunu yükleyemez ve işlemcide çalışır (çok yavaş ama çalışır).
    if (!o.cuda) log('UYARI: NVIDIA sürücüsü bulunamadı; motor işlemcide çalışacak (çok yavaş).');
    else if (!cudaAtLeast(o.cuda, meta.cuda)) {
      throw new PackageError(`NVIDIA sürücüsü CUDA ${o.cuda} destekliyor; bu motor en az ${meta.cuda} ister. Sürücüyü güncelleyin.`);
    }
  }
  const onceki = inst.engineDir() ? path.basename(inst.engineDir()!) : null;
  const target = path.join(inst.engineRoot, m.surum);
  const stripped: Manifest = { ...m, dosyalar: Object.fromEntries(Object.entries(m.dosyalar).filter(([r]) => r.startsWith('motor/')).map(([r, f]) => [r.slice(6), f])) };
  let degisti = true;
  if (existsSync(target) && (await verifyFiles(target, stripped)).ok) {
    log(`Motor ${m.surum} zaten kurulu ve sağlam; kopyalanmadı.`);
    degisti = onceki !== m.surum;
  } else {
    const tmp = `${target}.yeni-${process.pid}`;
    rmSync(tmp, { recursive: true, force: true });
    try {
      await copyFromPackage(dir, m, 'motor/', tmp, log);
    } catch (err) {
      rmSync(tmp, { recursive: true, force: true });
      throw err;
    }
    rmSync(target, { recursive: true, force: true });
    renameSync(tmp, target);
    log(`Motor kuruldu: ${target}`);
  }
  writeAtomic(path.join(target, '.yonga-motor.json'), JSON.stringify({ surum: m.surum, ...meta, olusturma: m.olusturma, anahtar: m.anahtar }, null, 1));
  writeAtomic(path.join(inst.engineRoot, 'aktif'), m.surum);
  return { surum: m.surum, dir: target, onceki, meta, degisti };
}

// ------------------------------------------------------------------ model paketi

export interface ModelPackResult {
  dir: string;
  manifest: Manifest;
  bagli: number;
  kopyalanan: number;
}

/**
 * Model paketi üretir: katalogdaki katmanın dosyalarını kaynak klasör(ler)de arar (<kaynak>\<dosya> ya da
 * <kaynak>\<model kimliği>\<dosya>), paket klasörüne aynı diskteyse sabit bağlantıyla (yer kaplamaz), değilse
 * kopyalayarak koyar, özetleri hesaplar ve katalogda özeti bilinen dosyaları doğrular. Kaynakta bulunmayan modeller
 * pakete girmez (uyarı verilir); sistem eldeki modellerle çalışır. Hiç model bulunmazsa hata.
 */
export async function buildModelPackage(o: {
  sources: string[];
  katman: string;
  katalogFile?: string;
  outDir: string;
  keyFile: string;
  overwrite: boolean;
  log: Log;
}): Promise<ModelPackResult> {
  const k = o.katalogFile ? readKatalog(o.katalogFile) : bundledKatalog();
  if (!isValidVersion(k.surum)) throw new PackageError(`Katalog sürümü geçersiz: ${k.surum}`);
  const kaynakta = (d: { modelId: string; ad: string }) => o.sources.flatMap((s) => [path.join(s, d.modelId, d.ad), path.join(s, d.ad)]).find((p) => existsSync(p));
  const plan = motorPlani(k, o.katman, {
    modelDir: '',
    dosyaVar: (d, m) => {
      const src = kaynakta(d);
      if (src && !m.boyutYaklasik && statSync(src).size !== d.boyut) {
        throw new PackageError(`${src}: boyut ${statSync(src).size}, katalogda ${d.boyut}. Yanlış ya da yarım inmiş dosya.`);
      }
      return !!src;
    },
  });
  const katman = plan.katman.ad;
  const found: { rel: string; src: string; want: (typeof plan.dosyalar)[number] }[] = [];
  for (const d of plan.dosyalar) {
    const src = kaynakta(d);
    // görsel girdi kapalıysa mmproj plana girmez; açıksa dosyası vardır (dosyaVar denetledi)
    if (src) found.push({ rel: `modeller/${d.modelId}/${d.ad}`, src, want: d });
  }
  if (!found.length) {
    const liste = plan.eksik.flatMap((e) => e.dosyalar.map((f) => `  ${f}  (${e.kaynak})`));
    throw new PackageError(`${katman} katmanı için hiç model dosyası bulunamadı:\n${liste.join('\n')}\nKaynak klasörler: ${o.sources.join(', ')}`);
  }
  for (const e of plan.eksik) {
    o.log(`UYARI: ${e.rol} modeli kaynakta yok, pakete girmeyecek: ${e.modelAdi} (${e.dosyalar.join(', ')})`);
  }
  for (const n of plan.notlar) o.log(`  not: ${n}`);

  const dir = path.join(o.outDir, `yonga-modeller-${katman}-${k.surum}`);
  freshDir(dir, o.overwrite);
  let bagli = 0;
  let kopyalanan = 0;
  for (const f of found) {
    const dest = path.join(dir, ...f.rel.split('/'));
    mkdirSync(path.dirname(dest), { recursive: true });
    try {
      linkSync(f.src, dest);
      bagli++;
    } catch {
      o.log(`  kopyalanıyor (farklı disk): ${f.want.ad} (${gb(f.want.boyut)})`);
      copyFileSync(f.src, dest);
      kopyalanan++;
    }
  }
  writeFileSync(path.join(dir, 'katalog.json'), JSON.stringify(k, null, 2) + '\n');
  writeFileSync(
    path.join(dir, 'BENIOKU.txt'),
    `Yonga model paketi: ${katman} — ${plan.katman.baslik} (katalog ${k.surum})\r\n\r\n` +
      found.map((f) => `  ${f.want.modelId}\\${f.want.ad}  ${gb(f.want.boyut)}`).join('\r\n') +
      (plan.eksik.length ? `\r\n\r\nBu pakette olmayan modeller (sistem onlarsız çalışır):\r\n${plan.eksik.map((e) => `  ${e.rol}: ${e.modelAdi}`).join('\r\n')}` : '') +
      `\r\n\r\nİlk kurulumda KUR.cmd bu paketi kendisi bulur. Sonradan model seti değiştirmek için (yönetici olarak):\r\n` +
      `  yonga-kurulum modeller-kur "<bu klasör>"\r\n`,
  );
  const ids = [...new Set(found.map((f) => f.want.modelId))];
  const manifest = await signPackage(dir, o.keyFile, { urun: 'yonga-modeller', surum: k.surum, platform: ANY_PLATFORM, modeller: { katman, katalog: k.surum, modeller: ids } }, o.log);
  const bad = found.filter((f) => f.want.sha256 && manifest.dosyalar[f.rel]?.sha256 !== f.want.sha256);
  if (bad.length) {
    rmSync(dir, { recursive: true, force: true });
    throw new PackageError(`Katalogdaki özetle tutmayan dosyalar (yanlış sürüm ya da bozuk indirme):\n${bad.map((f) => `  ${f.src}`).join('\n')}`);
  }
  o.log(`Tamam: ${dir}\n  ${found.length} dosya, ${gb(totalSize(manifest))} (${bagli} sabit bağlantı, ${kopyalanan} kopya)`);
  return { dir, manifest, bagli, kopyalanan };
}

/** <kök>\\modeller\\kurulu.json: hangi katman, hangi katalog, model dosyalarının klasörü. */
export interface InstalledModels {
  katman: string;
  katalog: string;
  modelDir: string;
  /** Bu klasöre kurulan modeller (bilgi için; plan dosyaların varlığına bakar) */
  modeller?: string[];
  tarih?: string;
}

export function readInstalledModels(inst: Install): InstalledModels | null {
  try {
    return JSON.parse(readFileSync(path.join(inst.modelsDir, 'kurulu.json'), 'utf8')) as InstalledModels;
  } catch {
    return null;
  }
}

export interface ModelsInstallResult {
  katalog: Katalog;
  katman: string;
  modelDir: string;
  kopyalanan: number;
  atlanan: number;
}

/**
 * Model paketinden model klasörüne kopyalanacak bayt. Klasörde aynı boyutta duran dosyalar sayılmaz: kurulum onları
 * özetiyle denetler ve kopyalamaz (modeller klasörde dururken yeniden kurulum, ikinci kurulum ya da ikinci paket
 * gereksiz yere "disk yetmiyor" demesin). Manifest okunamazsa null (kurulum zaten imza denetiminde durur).
 */
export function kopyalanacakModelBoyutu(packageDir: string, modelDir: string): number | null {
  let m: Manifest;
  try {
    m = JSON.parse(readFileSync(path.join(packageDir, MANIFEST), 'utf8')) as Manifest;
  } catch {
    return null;
  }
  let n = 0;
  for (const [rel, f] of Object.entries(m.dosyalar as Record<string, ManifestFile>)) {
    if (!rel.startsWith('modeller/')) continue;
    try {
      if (statSync(path.join(modelDir, ...rel.slice('modeller/'.length).split('/'))).size === f.boyut) continue;
    } catch {
      /* dosya yok: kopyalanacak */
    }
    n += f.boyut;
  }
  return n;
}

/** Model paketini model klasörüne kurar. Aynı dosya zaten sağlamsa (boyut + özet) yeniden kopyalanmaz. */
export async function installModels(o: { inst: Install; packageDir: string; modelDir?: string; log: Log }): Promise<ModelsInstallResult> {
  const { inst, log } = o;
  const dir = path.resolve(o.packageDir);
  const { manifest: m } = readSignedManifest(dir, inst.trustedKey());
  checkManifest(m, 'yonga-modeller');
  const katFile = m.dosyalar['katalog.json'];
  if (!katFile || !m.modeller) throw new PackageError('Model paketinde katalog.json ya da paket bilgisi yok.');
  const katPath = path.join(dir, 'katalog.json');
  if ((await sha256File(katPath)) !== katFile.sha256) throw new PackageError('Model paketindeki katalog.json değiştirilmiş (özet tutmuyor).');
  const katalog = parseKatalog(readFileSync(katPath, 'utf8'), katPath);
  // Klasör verilmezse önceki kurulumun klasörü (ikinci paket ilkinin yanına kurulur, oradaki modeller kaybolmaz)
  const onceki = readInstalledModels(inst);
  const modelDir = path.resolve(o.modelDir ?? onceki?.modelDir ?? inst.modelsDir);
  log(`Model paketi: ${m.modeller.katman} (katalog ${m.surum}), ${m.modeller.modeller.join(', ')} — ${gb(totalSize(m) - katFile.boyut)}`);
  log(`Model klasörü: ${modelDir}`);
  mkdirSync(modelDir, { recursive: true });
  const r = await copyFromPackage(dir, m, 'modeller/', modelDir, log, { skipSame: true });
  if (r.atlanan) log(`  ${r.atlanan} dosya zaten vardı ve sağlamdı; kopyalanmadı.`);
  writeAtomic(path.join(inst.modelsDir, 'katalog.json'), JSON.stringify(katalog, null, 2) + '\n');
  writeAtomic(
    path.join(inst.modelsDir, 'kurulu.json'),
    JSON.stringify(
      {
        katman: m.modeller.katman,
        katalog: m.surum,
        modelDir,
        modeller: [...new Set([...(onceki && path.resolve(onceki.modelDir) === modelDir ? (onceki.modeller ?? []) : []), ...m.modeller.modeller])],
        tarih: new Date().toISOString(),
      } satisfies InstalledModels,
      null,
      1,
    ),
  );
  return { katalog, katman: m.modeller.katman, modelDir, kopyalanan: r.kopyalanan, atlanan: r.atlanan };
}

// ------------------------------------------------------------------ motor planı dosyaları

export interface SavedPlan {
  bicim: 1;
  katman: string;
  katalog: string;
  modelDir: string;
  roller: MotorPlani['roller'];
  zincirler: Record<string, RolAdi[]>;
  /** Dosyası bulunmadığı için plana girmeyen roller (eski planlarda yok). */
  eksik?: MotorPlani['eksik'];
  notlar?: string[];
  /** Görsel üretimi (Gateway okur; eski planlarda yok): katmanda yoksa ya da dosyaları eksikse null */
  gorsel?: MotorPlani['gorsel'];
  gorselEksik?: string[];
  olusturma: string;
}

/** modeller.ini + motor.json + plan.json (Gateway tanımları için) yazar. Değişiklik olup olmadığını döner. */
export function writeEnginePlan(inst: Install, katalog: Katalog, plan: MotorPlani, modelDir: string): { degisti: boolean } {
  const dir = serverPaths(inst).engines;
  mkdirSync(dir, { recursive: true });
  const ini = path.join(dir, 'modeller.ini');
  const mj = path.join(dir, 'motor.json');
  const motorJson = JSON.stringify(plan.motorDosyasi, null, 2) + '\n';
  const old = existsSync(ini) && existsSync(mj) ? readFileSync(ini, 'utf8') + readFileSync(mj, 'utf8') : null;
  writeAtomic(ini, plan.ini);
  writeAtomic(mj, motorJson);
  const saved: SavedPlan = {
    bicim: 1,
    katman: plan.katman.ad,
    katalog: katalog.surum,
    modelDir,
    roller: plan.roller,
    zincirler: profileChains(plan),
    eksik: plan.eksik,
    notlar: plan.notlar,
    gorsel: plan.gorsel,
    gorselEksik: plan.gorselEksik,
    olusturma: new Date().toISOString(),
  };
  writeAtomic(path.join(dir, 'plan.json'), JSON.stringify(saved, null, 2) + '\n');
  return { degisti: old !== plan.ini + motorJson };
}

export function readSavedPlan(inst: Install): SavedPlan | null {
  try {
    return JSON.parse(readFileSync(path.join(serverPaths(inst).engines, 'plan.json'), 'utf8')) as SavedPlan;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ teslim diskinde paket bulma

export interface FoundPackage {
  dir: string;
  urun: Product;
  surum: string;
  platform: string;
  motor?: EngineMeta;
  katman?: string;
  /** yonga-bagimliliklar paketindeki kurulumların adları */
  bagimliliklar?: string[];
  boyut: number;
}

/** Klasörde (birkaç alt klasör derinliğine kadar) hazır model dosyası (.gguf, .safetensors) var mı? */
export function hazirModelDosyasiVar(dir: string, derinlik = 3): boolean {
  let girdiler;
  try {
    girdiler = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const g of girdiler) {
    if (g.isFile() && /\.(gguf|safetensors)$/i.test(g.name)) return true;
    if (g.isDirectory() && derinlik > 0 && hazirModelDosyasiVar(path.join(dir, g.name), derinlik - 1)) return true;
  }
  return false;
}

/** Paket bekleyen bir komuta hazır model dosyalarının klasörü verildiğinde söylenecek doğru yol (bu dal: model paketi). */
export function hazirModelIpucu(dir: string): string {
  return (
    `Hazır model dosyalarından model paketi depoda üretilir: kur.bat --model-yolu "${dir}" ` +
    `(kurulu sistem için: kur.bat --yalniz-paket --model-yolu "${dir}", sonra yonga-kurulum modeller-kur <dist\\teslim\\yonga-modeller-…>).`
  );
}

/**
 * Paket bekleyen seçeneğe (--motor, --modeller, motor-kur, modeller-kur) verilen klasörü kurulumdan önce denetler:
 * imzalı paket değilse (MANIFEST.json yok) yarım kurulum bırakmadan açıklayıcı hatayla durur. Klasörde hazır model
 * dosyaları varsa onların nasıl kurulacağını söyler. İmza, kurulumda paket okunurken ayrıca doğrulanır.
 */
export function paketKlasoruDenetle(dir: string, tur: 'motor' | 'model'): void {
  if (!existsSync(dir)) throw new PackageError(`${tur === 'model' ? 'Model' : 'Motor'} paketi klasörü yok: ${dir}`);
  if (existsSync(path.join(dir, MANIFEST))) return;
  const ek = hazirModelDosyasiVar(dir) ? ` İçinde hazır model dosyaları var. ${hazirModelIpucu(dir)}` : '';
  throw new PackageError(`${dir} bir ${tur} paketi değil (MANIFEST.json yok).${ek}`);
}

/**
 * Klasördeki (teslim diskinin kökü) paketleri listeler. İmza burada denetlenmez (yalnızca listeleme);
 * kurulum her paketi kurmadan önce imzasıyla doğrular.
 */
export function findPackages(root: string): FoundPackage[] {
  const out: FoundPackage[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    return out;
  }
  for (const n of names) {
    const mf = path.join(root, n, MANIFEST);
    if (!existsSync(mf)) continue;
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8')) as Manifest;
      out.push({
        dir: path.join(root, n),
        urun: m.urun,
        surum: m.surum,
        platform: m.platform,
        ...(m.motor ? { motor: m.motor } : {}),
        ...(m.modeller ? { katman: m.modeller.katman } : {}),
        ...(Array.isArray(m.bagimliliklar) ? { bagimliliklar: m.bagimliliklar.map((b) => b.ad) } : {}),
        boyut: Object.values(m.dosyalar as Record<string, ManifestFile>).reduce((s, f) => s + f.boyut, 0),
      });
    } catch {
      /* bozuk manifest: listelenmez */
    }
  }
  return out;
}
