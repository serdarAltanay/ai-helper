// Bağımlılık denetimi ve çevrimdışı kurulum.
//
// Hedef bilgisayar internete hiç çıkmaz: her bağımlılık teslim diskindeki imzalı paketlerle gelir. Kurulum (KUR.cmd)
// ve "yonga-kurulum bagimliliklar" her bağımlılığı denetler; eksik, eski ya da bozuk olanı teslim diskinden kurar.
//
//   bağımlılık          roller             teslim diskindeki kaynak
//   windows             hepsi              — (kurulamaz: Windows 10 1809 / Server 2019 ve üstü, x64, sistem araçları)
//   uygulama            hepsi              yonga-<sürüm>            Node.js, node_modules, web arayüzü (onarım)
//   vc-calisma-zamani   hepsi (sunucuda    yonga-bagimliliklar      vc_redist.x64.exe (yönetici). Motor paketi DLL'lerin
//                       zorunlu)                                   yerel kopyasını da taşır; o varsa motor yine açılır.
//   nvidia-surucu       tek, sunucu        yonga-bagimliliklar      isteğe bağlı sürücü kurulumu (yönetici)
//   motor               tek, sunucu        yonga-motor              llama.cpp + CUDA DLL'leri; --version ve --list-devices
//   modeller            tek, sunucu        yonga-modeller           katmanın GGUF dosyaları
//   araclar             tek, istemci       yonga-araclar            clang, cmake, ninja, cppcheck (+ python, git, qemu)
//
// Sistem bileşeni kurulumları (vc, nvidia) imzalı manifestte tanımlıdır; dosya önce özeti doğrulanarak geçici
// klasöre kopyalanır, sonra çalıştırılır.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cudaAtLeast, detectHardware, type Donanim } from './donanim.ts';
import { installTools, repair } from './install.ts';
import { bundledKatalog, dosyaDiskte, motorPlani, readYerelAyar } from './katalog.ts';
import { kuruluKatalog } from './model-yerlestir.ts';
import { copyVerified, hasClient, hasServer, type Install, type Role } from './layout.ts';
import { isValidVersion, PackageError, PLATFORM, readSignedManifest, totalSize, verifyFiles, type KurulumOgesi, type Manifest } from './manifest.ts';
import { installEngine, installModels, parseLlamaBuild, readSavedPlan, signPackage, type FoundPackage } from './paketler.ts';
import { peSurumu, surumEnAz, VC_DLL, VC_EN_AZ, vcSurumu, vsVcRedist } from './vc.ts';

type Log = (s: string) => void;

export type BagimlilikAdi = 'windows' | 'uygulama' | 'vc-calisma-zamani' | 'nvidia-surucu' | 'motor' | 'modeller' | 'araclar';
export type DurumTuru = 'tamam' | 'eksik' | 'eski' | 'bozuk';

export interface BagimlilikDurumu {
  ad: BagimlilikAdi;
  baslik: string;
  /** false: eksikliği uyarıdır, kurulum sürer */
  zorunlu: boolean;
  durum: DurumTuru;
  surum: string | null;
  /** Tek satırlık açıklama: neden eksik ya da nerede bulundu */
  ayrinti: string;
  /** Eksikse kurulabileceği teslim diski paketi; yoksa null */
  kaynak: string | null;
}

export interface Ortam {
  rol: Role;
  /** Kurulum (ilk kurulumda uygulama kopyalanmadan önce null) */
  inst: Install | null;
  /** Teslim diskindeki paketler (findPackages) */
  paketler: FoundPackage[];
  donanim: Donanim;
  yonetici: boolean;
  /** %SystemRoot%\System32 (testlerde sahte klasör) */
  sistemKlasoru?: string;
  /** Aranacak PATH (testlerde); verilmezse process.env.PATH */
  pathDegeri?: string;
  /** Araçların bilinen kurulum klasörleri (Visual Studio'nun LLVM'i…); verilmezse bilinenAracKlasorleri() */
  bilinenKlasorler?: string[];
  /** NVIDIA PCI aygıtı var mı (sürücü yokken nvidia-smi çalışmaz); verilmezse WMI'ye sorulur */
  nvidiaAygiti?: () => boolean;
  /** Sürücü kurulduktan sonra donanımı yeniden okur; verilmezse detectHardware */
  donanimYenile?: () => Donanim;
  /** clang Windows (host) C++ standart kütüphanesini bulabiliyor mu; verilmezse hostStdDene */
  hostStdDene?: (clang: string) => boolean | null;
}

/** Denetim ve kurulum sırası (her biri öncekilere dayanabilir: motor VC'ye, VC uygulamaya değil). */
export const SIRA: BagimlilikAdi[] = ['windows', 'uygulama', 'vc-calisma-zamani', 'nvidia-surucu', 'motor', 'modeller', 'araclar'];

const BASLIK: Record<BagimlilikAdi, string> = {
  windows: 'Windows',
  uygulama: 'Uygulama (Node.js, modüller, web)',
  'vc-calisma-zamani': 'VC++ çalışma zamanı',
  'nvidia-surucu': 'NVIDIA sürücüsü',
  motor: 'Model motoru (llama.cpp)',
  modeller: 'Modeller (GGUF)',
  araclar: 'Geliştirme araçları',
};

/** Yalnızca yönetici olarak kurulabilenler (sistem geneli bileşenler). */
const YONETICI: ReadonlySet<BagimlilikAdi> = new Set(['vc-calisma-zamani', 'nvidia-surucu']);

/** Rolün gerektirdiği bağımlılıklar. */
export function roldekiler(rol: Role): BagimlilikAdi[] {
  return SIRA.filter((ad) => {
    if (ad === 'nvidia-surucu' || ad === 'motor' || ad === 'modeller') return hasServer(rol);
    if (ad === 'araclar') return hasClient(rol);
    return true;
  });
}

const sistemKlasoru = (o: Ortam) => o.sistemKlasoru ?? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
const exe = (n: string) => (process.platform === 'win32' ? `${n}.exe` : n);

/** Paket sürümleri (2026.12.10, 13007.124): sayısal parça parça. */
function yeniMi(a: string, b: string): boolean {
  return a !== b && surumEnAz(a, b);
}

function enYeni(ps: FoundPackage[]): FoundPackage | null {
  return [...ps].sort((x, y) => (yeniMi(x.surum, y.surum) ? -1 : yeniMi(y.surum, x.surum) ? 1 : 0))[0] ?? null;
}

function ogePaketi(o: Ortam, ad: string): FoundPackage | null {
  return enYeni(o.paketler.filter((p) => p.urun === 'yonga-bagimliliklar' && p.platform === PLATFORM && p.bagimliliklar?.includes(ad)));
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Windows çıkış kodunu okunur yazar (0xC0000135: DLL bulunamadı …). */
export function cikisKodu(status: number | null): string {
  if (status === null) return 'zaman aşımı ya da sinyal';
  const u = status >>> 0;
  const hex = `0x${u.toString(16).toUpperCase().padStart(8, '0')}`;
  const bilinen: Record<number, string> = {
    0xc0000135: 'DLL bulunamadı',
    0xc000007b: 'yanlış mimari DLL (32/64 bit karışmış)',
    0xc000001d: 'işlemci bu komut kümesini desteklemiyor',
    0xc0000139: 'DLL\'de beklenen işlev yok (eski DLL)',
    0xc0000005: 'erişim ihlali',
  };
  return u > 0xffff ? `${hex}${bilinen[u] ? ` (${bilinen[u]})` : ''}` : String(status);
}

// ------------------------------------------------------------------ denetimler

function windowsDenetle(o: Ortam): BagimlilikDurumu {
  const base = { ad: 'windows' as const, baslik: BASLIK.windows, zorunlu: true, kaynak: null };
  if (process.platform !== 'win32') return { ...base, durum: 'tamam', surum: os.release(), ayrinti: 'Windows dışı (yalnızca geliştirme)' };
  const build = Number(os.release().split('.')[2] ?? 0);
  const sorunlar: string[] = [];
  if (process.arch !== 'x64') sorunlar.push(`işlemci mimarisi ${process.arch} (x64 gerekir)`);
  if (build < 17763) sorunlar.push(`Windows derlemesi ${build} (en az 17763: Windows 10 1809 / Server 2019)`);
  const gerekli = [
    'WindowsPowerShell\\v1.0\\powershell.exe',
    ...(hasServer(o.rol) ? ['schtasks.exe', 'icacls.exe', 'netsh.exe', 'powercfg.exe', 'taskkill.exe'] : []),
  ];
  const yok = gerekli.filter((f) => !existsSync(path.join(sistemKlasoru(o), f)));
  if (yok.length) sorunlar.push(`eksik sistem araçları: ${yok.map((f) => path.basename(f)).join(', ')}`);
  return { ...base, durum: sorunlar.length ? 'eksik' : 'tamam', surum: os.release(), ayrinti: sorunlar.join('; ') || `x64, derleme ${build}` };
}

async function uygulamaDenetle(o: Ortam): Promise<BagimlilikDurumu> {
  const base = { ad: 'uygulama' as const, baslik: BASLIK.uygulama, zorunlu: true };
  if (!o.inst) return { ...base, durum: 'eksik', surum: null, ayrinti: 'kurulu değil', kaynak: null };
  const v = o.inst.active();
  const kaynak = o.paketler.find((p) => p.urun === 'yonga' && p.surum === v && p.platform === PLATFORM)?.dir ?? null;
  const vd = o.inst.versionDir(v);
  try {
    const { manifest } = readSignedManifest(vd, o.inst.trustedKey());
    const r = await verifyFiles(vd, manifest);
    if (!r.ok) return { ...base, durum: 'bozuk', surum: v, ayrinti: `${r.missing.length} eksik, ${r.changed.length} değişmiş dosya`, kaynak };
    return { ...base, durum: 'tamam', surum: v, ayrinti: `Node ${manifest.node ?? '?'}, ${Object.keys(manifest.dosyalar).length} dosya sağlam`, kaynak };
  } catch (err) {
    return { ...base, durum: 'bozuk', surum: v, ayrinti: (err as Error).message.split('\n')[0]!, kaynak };
  }
}

function vcDenetle(o: Ortam): BagimlilikDurumu {
  const base = { ad: 'vc-calisma-zamani' as const, baslik: BASLIK['vc-calisma-zamani'], zorunlu: hasServer(o.rol) };
  const kaynak = ogePaketi(o, 'vc-calisma-zamani')?.dir ?? null;
  if (process.platform !== 'win32') return { ...base, durum: 'tamam', surum: null, ayrinti: 'Windows dışı', kaynak: null };
  const sys = vcSurumu(sistemKlasoru(o));
  if (surumEnAz(sys, VC_EN_AZ)) return { ...base, durum: 'tamam', surum: sys, ayrinti: 'sistemde', kaynak };
  const motor = o.inst?.engineDir() ?? null;
  const yerel = motor ? vcSurumu(motor) : null;
  if (surumEnAz(yerel, VC_EN_AZ)) {
    return { ...base, durum: 'tamam', surum: yerel, ayrinti: `sistemde ${sys ? `eski (${sys})` : 'yok'}; motor klasöründeki yerel kopya kullanılıyor`, kaynak };
  }
  return {
    ...base,
    durum: sys ? 'eski' : 'eksik',
    surum: sys,
    ayrinti: sys ? `${sys} < ${VC_EN_AZ}` : `${VC_DLL.join(', ')} sistemde yok`,
    kaynak,
  };
}

/** Motorun istediği en düşük CUDA sürümü: kurulu motordan, yoksa teslim diskindeki en yeni motor paketinden. */
function motorCuda(o: Ortam): string | null {
  const dir = o.inst?.engineDir();
  const meta = dir ? readJson<{ arka?: string; cuda?: string }>(path.join(dir, '.yonga-motor.json')) : null;
  if (meta) return meta.arka === 'cuda' ? (meta.cuda ?? null) : null;
  const pk = enYeni(o.paketler.filter((p) => p.urun === 'yonga-motor' && p.platform === PLATFORM));
  return pk?.motor?.arka === 'cuda' ? (pk.motor.cuda ?? null) : null;
}

/** Sürücü yüklü olmasa da NVIDIA PCI aygıtını görür (VEN_10DE). */
export function nvidiaAygitiVarMi(): boolean {
  if (process.platform !== 'win32') return false;
  const r = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', "(Get-CimInstance Win32_VideoController).PNPDeviceID -join ';'"],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  );
  return /VEN_10DE/i.test(r.stdout ?? '');
}

function nvidiaDenetle(o: Ortam): BagimlilikDurumu {
  const base = { ad: 'nvidia-surucu' as const, baslik: BASLIK['nvidia-surucu'] };
  const kaynak = ogePaketi(o, 'nvidia-surucu')?.dir ?? null;
  const gerekli = motorCuda(o);
  const g = o.donanim.gpular;
  if (g.length) {
    const surucu = g[0]!.surucu;
    if (gerekli && !cudaAtLeast(o.donanim.cuda, gerekli)) {
      return { ...base, zorunlu: true, durum: 'eski', surum: surucu, ayrinti: `CUDA ${o.donanim.cuda ?? '?'}; motor en az ${gerekli} ister`, kaynak };
    }
    return { ...base, zorunlu: true, durum: 'tamam', surum: surucu, ayrinti: `CUDA ${o.donanim.cuda ?? '?'} · ${g.map((x) => x.ad).join(', ')}`, kaynak };
  }
  if ((o.nvidiaAygiti ?? nvidiaAygitiVarMi)()) {
    return { ...base, zorunlu: true, durum: 'eksik', surum: null, ayrinti: 'NVIDIA GPU var ama sürücü yok (nvidia-smi çalışmıyor)', kaynak };
  }
  return { ...base, zorunlu: false, durum: 'eksik', surum: null, ayrinti: 'NVIDIA GPU bulunamadı: modeller işlemcide çalışır (çok yavaş)', kaynak: null };
}

function motorDenetle(o: Ortam): BagimlilikDurumu {
  const base = { ad: 'motor' as const, baslik: BASLIK.motor, zorunlu: true };
  const pk = enYeni(o.paketler.filter((p) => p.urun === 'yonga-motor' && p.platform === PLATFORM));
  const kaynak = pk?.dir ?? null;
  const dir = o.inst?.engineDir() ?? null;
  if (!dir || !existsSync(dir)) return { ...base, durum: 'eksik', surum: null, ayrinti: 'kurulu değil', kaynak };
  const meta = readJson<{ surum?: string; llamaCpp?: string; arka?: string; cuda?: string }>(path.join(dir, '.yonga-motor.json'));
  const surum = meta?.surum ?? path.basename(dir);
  const server = path.join(dir, exe('llama-server'));
  if (!existsSync(server)) return { ...base, durum: 'bozuk', surum, ayrinti: `${path.basename(server)} yok`, kaynak };
  if (process.platform === 'win32') {
    // Önce DLL'ler: eksikken çalıştırmak yalnızca 0xC0000135 verir, nedenini söylemez.
    const yok = VC_DLL.filter((f) => !existsSync(path.join(dir, f)) && !existsSync(path.join(sistemKlasoru(o), f)));
    if (yok.length) return { ...base, durum: 'bozuk', surum, ayrinti: `VC++ çalışma zamanı yok (${yok.join(', ')}): önce vc-calisma-zamani`, kaynak };
  }
  const r = spawnSync(server, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  if (r.error || r.status !== 0) {
    return { ...base, durum: 'bozuk', surum, ayrinti: `llama-server açılmadı: ${r.error ? r.error.message : cikisKodu(r.status)}`, kaynak };
  }
  const build = parseLlamaBuild(`${r.stdout ?? ''}${r.stderr ?? ''}`);
  let aygit = 'CPU';
  if (meta?.arka === 'cuda' && o.donanim.gpular.length) {
    const d = spawnSync(server, ['--list-devices'], { encoding: 'utf8', windowsHide: true, timeout: 120_000 });
    const out = `${d.stdout ?? ''}${d.stderr ?? ''}`;
    const cuda = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^CUDA\d+\s*:/.test(l));
    if (!cuda.length) return { ...base, durum: 'bozuk', surum, ayrinti: 'CUDA arka ucu GPU\'yu görmüyor (sürücü ya da cudart/cublas DLL\'leri)', kaynak };
    aygit = cuda.map((l) => l.replace(/\s*\(.*$/, '')).join(', ');
  }
  const etiket = `${build ?? meta?.llamaCpp ?? '?'}${meta?.arka ? ` ${meta.arka}${meta.cuda ?? ''}` : ''}`;
  if (pk && yeniMi(pk.surum, surum)) return { ...base, durum: 'eski', surum: etiket, ayrinti: `teslim diskinde daha yeni motor: ${pk.surum}`, kaynak };
  return { ...base, durum: 'tamam', surum: etiket, ayrinti: aygit, kaynak };
}

function modellerDenetle(o: Ortam): BagimlilikDurumu {
  const base = { ad: 'modeller' as const, baslik: BASLIK.modeller, zorunlu: true };
  const plan = o.inst ? readSavedPlan(o.inst) : null;
  const paketler = o.paketler.filter((p) => p.urun === 'yonga-modeller');
  if (!o.inst || !plan) return { ...base, durum: 'eksik', surum: null, ayrinti: 'model paketi kurulmamış (yonga-kurulum modeller-kur <paket>)', kaynak: null };
  const kaynak = enYeni(paketler.filter((p) => p.katman === plan.katman))?.dir ?? null;
  let katalog;
  try {
    katalog = kuruluKatalog(o.inst) ?? bundledKatalog();
  } catch {
    katalog = bundledKatalog();
  }
  // Bütün modellerin olması gerekmez: dosyası olmayan rol atlanır, sistem eldekilerle çalışır. Hiç sohbet modeli
  // yoksa sohbet ve ajan çalışmaz (zorunlu eksik); bazıları yoksa bilgi olarak yazılır (zorunlu değil).
  const bozuk: string[] = [];
  let p;
  try {
    const yerel = readYerelAyar(o.inst);
    p = motorPlani(katalog, plan.katman, { modelDir: plan.modelDir, ...(yerel ? { yerel } : {}), dosyaVar: dosyaDiskte(bozuk) });
  } catch (err) {
    return { ...base, durum: 'bozuk', surum: plan.katman, ayrinti: (err as Error).message, kaynak };
  }
  const surum = `${plan.katman} (katalog ${plan.katalog})`;
  const liste = [...p.eksik.map((e) => `yok: ${e.rol} (${e.modelAdi})`), ...bozuk.map((x) => `boyut tutmuyor: ${path.basename(x.split(' (')[0]!)}`)];
  const kisa = (l: string[]) => l.slice(0, 3).join('; ') + (l.length > 3 ? ` (+${l.length - 3})` : '');
  if (!p.roller.ana) return { ...base, durum: bozuk.length ? 'bozuk' : 'eksik', surum, ayrinti: `hiç sohbet modeli yok${liste.length ? `: ${kisa(liste)}` : ''}`, kaynak };
  const toplam = p.dosyalar.reduce((s, d) => s + d.boyut, 0);
  const ozet = `${p.dosyalar.length} dosya, ${(toplam / 1e9).toFixed(1)} GB · ${plan.modelDir}`;
  if (liste.length) return { ...base, zorunlu: false, durum: 'eksik', surum, ayrinti: `${ozet} · ${kisa(liste)} (sistem eldekilerle çalışır)`, kaynak };
  return { ...base, durum: 'tamam', surum, ayrinti: ozet, kaynak };
}

/** Ajanın asıl kullandığı araçlar (yoksa derleme/test/analiz yapamaz) ve isteğe bağlılar. */
export const ANA_ARACLAR: Record<string, string[]> = { clang: ['clang'], cmake: ['cmake'], ninja: ['ninja'], cppcheck: ['cppcheck'] };
export const EK_ARACLAR: Record<string, string[]> = { python: ['python3', 'python'], git: ['git'], 'qemu-system-arm': ['qemu-system-arm'] };

/**
 * Araçların bilinen kurulum klasörleri (ajanın araç keşfiyle — embedded/discover.ts — aynı yerler): Visual Studio'nun
 * LLVM/CMake/Ninja'sı, Program Files altındaki LLVM, CMake, Cppcheck, Git, QEMU, Python.
 */
export function bilinenAracKlasorleri(): string[] {
  if (process.platform !== 'win32') return [];
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const altlar = (d: string) => {
    try {
      return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name));
    } catch {
      return [];
    }
  };
  const vs = [pf, pf86].flatMap((p) => altlar(path.join(p, 'Microsoft Visual Studio')).flatMap(altlar));
  const python = [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Python'), pf].flatMap((d) => altlar(d).filter((x) => /^Python3\d*$/i.test(path.basename(x))));
  return [
    path.join(pf, 'LLVM', 'bin'),
    path.join(pf, 'CMake', 'bin'),
    path.join(pf, 'Cppcheck'),
    path.join(pf86, 'Cppcheck'),
    path.join(pf, 'Git', 'cmd'),
    path.join(pf, 'qemu'),
    ...python,
    ...vs.map((v) => path.join(v, 'VC', 'Tools', 'Llvm', 'x64', 'bin')),
    ...vs.map((v) => path.join(v, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake', 'CMake', 'bin')),
    ...vs.map((v) => path.join(v, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake', 'Ninja')),
  ].filter((d) => existsSync(d));
}

/** Araç paketi klasörü (discover.ts ile aynı düzen: kök, *\bin, *), PATH ve bilinen klasörlerde çalıştırılabilir arar. */
export function aracBul(adlar: string[], toolsDir: string | null, pathDegeri: string, bilinen: string[] = []): string | null {
  const dirs: string[] = [];
  if (toolsDir && existsSync(toolsDir)) {
    dirs.push(toolsDir);
    let alt: string[] = [];
    try {
      alt = readdirSync(toolsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(toolsDir, e.name));
    } catch {
      /* okunamadı */
    }
    for (const a of alt) dirs.push(path.join(a, 'bin'), a);
  }
  dirs.push(...pathDegeri.split(path.delimiter).filter(Boolean), ...bilinen);
  for (const d of dirs) {
    if (/[\\/]WindowsApps[\\/]?$/i.test(d)) continue; // Microsoft Store saplamaları gerçek yorumlayıcı değil
    for (const n of adlar) {
      const p = path.join(d, exe(n));
      try {
        if (statSync(p).isFile()) return p;
      } catch {
        /* yok */
      }
    }
  }
  return null;
}

/**
 * clang ile küçük bir Windows C++ programı denetlenir (-fsyntax-only). clang'ın kendisi araç paketinde gelir ama Windows
 * programlarının standart kütüphanesi (MSVC başlıkları) ve Windows SDK gelmez: onlar Visual Studio Build Tools'la kurulur.
 * Yoksa gömülü (ARM, çıplak metal) derleme yine çalışır. true: var, false: yok, null: denenemedi.
 */
export function hostStdDene(clang: string): boolean | null {
  const r = spawnSync(clang, ['-fsyntax-only', '-x', 'c++', '-'], {
    input: '#include <cstdio>\n#include <vector>\nint main() { std::vector<int> v; std::printf("%zu", v.size()); }\n',
    timeout: 30_000,
    windowsHide: true,
    encoding: 'utf8',
  });
  if (r.error) return null;
  if (r.status === 0) return true;
  return /file not found|No such file/i.test(r.stderr ?? '') ? false : null;
}

export const HOST_STD_YOK =
  "clang Windows programı derleyemez: MSVC başlıkları ve Windows SDK yok (Visual Studio Build Tools gerekir); gömülü (ARM) derleme çalışır";

function araclarDenetle(o: Ortam): BagimlilikDurumu {
  const base = { ad: 'araclar' as const, baslik: BASLIK.araclar, zorunlu: false };
  const pk = enYeni(o.paketler.filter((p) => p.urun === 'yonga-araclar' && p.platform === PLATFORM));
  const kaynak = pk?.dir ?? null;
  const toolsDir = o.inst?.toolsDir ?? null;
  const info = toolsDir ? readJson<{ surum?: string }>(path.join(toolsDir, '.yonga-araclar.json')) : null;
  const pathDegeri = o.pathDegeri ?? process.env.PATH ?? '';
  const bilinen = o.bilinenKlasorler ?? bilinenAracKlasorleri();
  const bul = (tablo: Record<string, string[]>) => Object.entries(tablo).filter(([, adlar]) => !aracBul(adlar, toolsDir, pathDegeri, bilinen)).map(([id]) => id);
  const yok = bul(ANA_ARACLAR);
  const ekYok = bul(EK_ARACLAR);
  const not = ekYok.length ? `isteğe bağlı eksik: ${ekYok.join(', ')}` : 'isteğe bağlılar da var';
  const surum = info?.surum ?? null;
  if (pk && (!info?.surum || yeniMi(pk.surum, info.surum))) {
    return { ...base, durum: info ? 'eski' : 'eksik', surum, ayrinti: `${info ? `teslim diskinde daha yeni araç paketi: ${pk.surum}` : 'araç paketi kurulmamış'}${yok.length ? `; bulunamayan: ${yok.join(', ')}` : ''}`, kaynak };
  }
  if (yok.length) return { ...base, durum: 'eksik', surum, ayrinti: `bulunamayan: ${yok.join(', ')}; ${not}`, kaynak };
  const clang = process.platform === 'win32' ? aracBul(ANA_ARACLAR.clang!, toolsDir, pathDegeri, bilinen) : null;
  const std = clang ? (o.hostStdDene ?? hostStdDene)(clang) : null;
  return { ...base, durum: 'tamam', surum: surum ?? 'sistemde', ayrinti: std === false ? `${not}; ${HOST_STD_YOK}` : not, kaynak };
}

async function tekDenetle(o: Ortam, ad: BagimlilikAdi): Promise<BagimlilikDurumu> {
  switch (ad) {
    case 'windows':
      return windowsDenetle(o);
    case 'uygulama':
      return uygulamaDenetle(o);
    case 'vc-calisma-zamani':
      return vcDenetle(o);
    case 'nvidia-surucu':
      return nvidiaDenetle(o);
    case 'motor':
      return motorDenetle(o);
    case 'modeller':
      return modellerDenetle(o);
    case 'araclar':
      return araclarDenetle(o);
  }
}

/** Rolün bağımlılıklarını sırayla denetler (sadece verilirse yalnızca onları). */
export async function denetle(o: Ortam, sadece?: BagimlilikAdi[]): Promise<BagimlilikDurumu[]> {
  const out: BagimlilikDurumu[] = [];
  for (const ad of roldekiler(o.rol)) {
    if (sadece && !sadece.includes(ad)) continue;
    if (ad === 'uygulama' && !o.inst) continue; // ilk kurulumda uygulama henüz kopyalanmadı
    out.push(await tekDenetle(o, ad));
  }
  return out;
}

// ------------------------------------------------------------------ kurulum

export interface KurmaSonucu {
  kurulan: BagimlilikAdi[];
  hatalar: { ad: BagimlilikAdi; hata: string }[];
  atlanan: { ad: BagimlilikAdi; neden: string }[];
  /** Bir sistem bileşeni yeniden başlatma istedi */
  yenidenBaslatma: boolean;
  /** Motor dosyaları değişti (denetleyici motorları yeniden başlatmalı) */
  motorDegisti: boolean;
  /** Model dosyaları kopyalandı (denetleyici planı yeniden yüklemeli) */
  modellerDegisti: boolean;
  /** Kurulumdan sonraki denetim */
  durumlar: BagimlilikDurumu[];
}

/**
 * İmzalı bağımlılık paketindeki bir kurulumu çalıştırır: dosya özeti doğrulanarak geçici klasöre kopyalanır,
 * sessiz kurulum bağımsız değişkenleriyle çalıştırılır. Yeniden başlatma gerekip gerekmediğini döner.
 */
export async function ogeKur(inst: Install, paketDir: string, ad: string, log: Log): Promise<{ yenidenBaslatma: boolean }> {
  const { manifest: m } = readSignedManifest(paketDir, inst.trustedKey());
  if (m.urun !== 'yonga-bagimliliklar') throw new PackageError(`${paketDir} bir bağımlılık paketi değil (${m.urun}).`);
  const oge: KurulumOgesi | undefined = m.bagimliliklar?.find((b) => b.ad === ad);
  if (!oge) throw new PackageError(`Bağımlılık paketinde "${ad}" yok.`);
  const f = m.dosyalar[oge.dosya];
  if (!f || !Array.isArray(oge.argumanlar) || !oge.argumanlar.every((x) => typeof x === 'string') || !Array.isArray(oge.basariKodlari)) {
    throw new PackageError(`Bağımlılık paketindeki "${ad}" tanımı geçersiz.`);
  }
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'yonga-bagimlilik-'));
  try {
    const dosya = path.join(tmp, path.basename(oge.dosya));
    await copyVerified(path.join(paketDir, ...oge.dosya.split('/')), dosya, f, oge.dosya);
    const uzanti = path.extname(dosya).toLowerCase();
    const [cmd, args] =
      uzanti === '.msi'
        ? ['msiexec.exe', ['/i', dosya, '/qn', '/norestart', ...oge.argumanlar]]
        : uzanti === '.cmd' || uzanti === '.bat'
          ? ['cmd.exe', ['/d', '/c', dosya, ...oge.argumanlar]]
          : [dosya, oge.argumanlar];
    log(`  ${oge.baslik}${oge.surum ? ` ${oge.surum}` : ''}: ${path.basename(dosya)} ${oge.argumanlar.join(' ')}`);
    const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 60 * 60_000, cwd: tmp });
    if (r.error) throw new PackageError(`${oge.baslik} kurulumu başlatılamadı: ${r.error.message}`);
    if (r.status === null || !oge.basariKodlari.includes(r.status)) {
      const son = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split(/\r?\n/).slice(-3).join(' | ');
      throw new PackageError(`${oge.baslik} kurulumu başarısız: çıkış ${cikisKodu(r.status)}${son ? ` — ${son}` : ''}`);
    }
    const yeniden = oge.yenidenBaslatma || r.status === 3010 || r.status === 1641;
    log(`  ${oge.baslik} kuruldu (çıkış ${r.status}${yeniden ? ', yeniden başlatma gerekiyor' : ''}).`);
    return { yenidenBaslatma: yeniden };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Eksik, eski ya da bozuk bağımlılıkları teslim diskinden kurar. Her biri kurulmadan hemen önce yeniden
 * denetlenir (ör. VC++ kurulunca motor kendiliğinden düzelir, yeniden kopyalanmaz). Hatalar toplanır; bir
 * bağımlılığın hatası diğerlerini durdurmaz.
 */
export async function eksikleriKur(o: Ortam, log: Log, secim?: { sadece?: BagimlilikAdi[] }): Promise<KurmaSonucu> {
  const sonuc: KurmaSonucu = { kurulan: [], hatalar: [], atlanan: [], yenidenBaslatma: false, motorDegisti: false, modellerDegisti: false, durumlar: [] };
  for (const ad of roldekiler(o.rol)) {
    if (secim?.sadece && !secim.sadece.includes(ad)) continue;
    if (ad === 'uygulama' && !o.inst) continue;
    const d = await tekDenetle(o, ad);
    if (d.durum === 'tamam') continue;
    if (ad === 'windows') {
      sonuc.atlanan.push({ ad, neden: `kurulamaz: ${d.ayrinti}` });
      continue;
    }
    if (!d.kaynak) {
      sonuc.atlanan.push({ ad, neden: `teslim diskinde kaynak yok (${d.ayrinti})` });
      continue;
    }
    if (!o.inst) {
      sonuc.atlanan.push({ ad, neden: 'önce uygulama kurulmalı' });
      continue;
    }
    if (YONETICI.has(ad) && !o.yonetici) {
      sonuc.atlanan.push({ ad, neden: 'yönetici izni gerekir (komut istemini "Yönetici olarak çalıştır" ile açın)' });
      continue;
    }
    log(`Kuruluyor: ${d.baslik} (${d.durum}: ${d.ayrinti}) ← ${path.basename(d.kaynak)}`);
    try {
      switch (ad) {
        case 'uygulama':
          await repair({ inst: o.inst, source: d.kaynak, log });
          break;
        case 'vc-calisma-zamani':
        case 'nvidia-surucu': {
          const r = await ogeKur(o.inst, d.kaynak, ad, log);
          sonuc.yenidenBaslatma ||= r.yenidenBaslatma;
          o.inst.addHistory({ islem: 'bagimlilik', surum: o.paketler.find((p) => p.dir === d.kaynak)?.surum ?? '?', ad });
          if (ad === 'nvidia-surucu') o.donanim = (o.donanimYenile ?? detectHardware)();
          break;
        }
        case 'motor': {
          const r = await installEngine({ inst: o.inst, packageDir: d.kaynak, cuda: o.donanim.gpular.length ? o.donanim.cuda : null, log });
          o.inst.addHistory({ islem: 'motor', surum: r.surum, ...(r.onceki ? { onceki: r.onceki } : {}) });
          sonuc.motorDegisti ||= r.degisti;
          break;
        }
        case 'modeller': {
          const plan = readSavedPlan(o.inst);
          const r = await installModels({ inst: o.inst, packageDir: d.kaynak, ...(plan ? { modelDir: plan.modelDir } : {}), log });
          o.inst.addHistory({ islem: 'modeller', surum: r.katalog.surum });
          sonuc.modellerDegisti ||= r.kopyalanan > 0;
          break;
        }
        case 'araclar':
          await installTools({ inst: o.inst, packageDir: d.kaynak, log });
          break;
      }
      sonuc.kurulan.push(ad);
    } catch (err) {
      const hata = (err as Error).message.split('\n')[0]!;
      sonuc.hatalar.push({ ad, hata });
      log(`HATA (${d.baslik}): ${hata}`);
    }
  }
  sonuc.durumlar = await denetle(o, secim?.sadece);
  return sonuc;
}

// ------------------------------------------------------------------ bağımlılık paketi (geliştirme bilgisayarında)

/** NVIDIA sürücü kurulum programının sessiz kurulum bağımsız değişkenleri (sürücü sürümüne göre değişebilir). */
export const NVIDIA_SESSIZ = ['-s', '-noreboot', '-noeula'];

/**
 * yonga-bagimliliklar paketi: sistem bileşenlerinin kurulum programları + imzalı kurulum tanımları.
 *   vcRedist: vc_redist.x64.exe (verilmezse Visual Studio'nun Redist klasöründen alınır; null: eklenmez)
 *   nvidia:   NVIDIA sürücü kurulum programı (isteğe bağlı; hedef GPU için doğru sürücü seçilmeli)
 */
export async function buildDepsPackage(o: {
  surum: string;
  vcRedist?: string | null;
  nvidia?: string | null;
  nvidiaArgs?: string[];
  outDir: string;
  keyFile: string;
  overwrite: boolean;
  log: Log;
}): Promise<{ dir: string; manifest: Manifest }> {
  if (!isValidVersion(o.surum)) throw new PackageError(`Geçersiz sürüm: ${o.surum} (ör. 2026.12.10)`);
  const vc = o.vcRedist === null ? null : (o.vcRedist ?? vsVcRedist());
  if (o.vcRedist === undefined && !vc) o.log("UYARI: Visual Studio'da vc_redist.x64.exe bulunamadı; --vc-redist <dosya> ile verin.");
  for (const f of [vc, o.nvidia]) if (f && !existsSync(f)) throw new PackageError(`Dosya bulunamadı: ${f}`);
  if (!vc && !o.nvidia) throw new PackageError('Pakete konacak bileşen yok: --vc-redist ya da --nvidia verin.');
  const dir = path.join(o.outDir, `yonga-bagimliliklar-${o.surum}-${PLATFORM}`);
  if (existsSync(dir)) {
    if (!o.overwrite) throw new PackageError(`${dir} zaten var. Silin ya da --uzerine-yaz kullanın.`);
    rmSync(dir, { recursive: true, force: true });
  }
  const ogeler: KurulumOgesi[] = [];
  const koy = (src: string, rel: string) => {
    const dest = path.join(dir, ...rel.split('/'));
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(src, dest);
  };
  if (vc) {
    const rel = `dosyalar/${path.basename(vc)}`;
    koy(vc, rel);
    const surum = peSurumu(vc);
    ogeler.push({
      ad: 'vc-calisma-zamani',
      baslik: 'Microsoft Visual C++ çalışma zamanı (x64)',
      dosya: rel,
      argumanlar: ['/install', '/quiet', '/norestart'],
      basariKodlari: [0, 1638, 3010],
      yenidenBaslatma: false,
      ...(surum ? { surum } : {}),
    });
    o.log(`VC++ çalışma zamanı: ${vc}${surum ? ` (${surum})` : ''}`);
  }
  if (o.nvidia) {
    const rel = `dosyalar/nvidia/${path.basename(o.nvidia)}`;
    koy(o.nvidia, rel);
    const surum = peSurumu(o.nvidia);
    ogeler.push({
      ad: 'nvidia-surucu',
      baslik: 'NVIDIA sürücüsü',
      dosya: rel,
      argumanlar: o.nvidiaArgs ?? NVIDIA_SESSIZ,
      basariKodlari: [0, 3010],
      yenidenBaslatma: true,
      ...(surum ? { surum } : {}),
    });
    o.log(`NVIDIA sürücüsü: ${o.nvidia}${surum ? ` (${surum})` : ''}`);
  }
  const satirlar = [
    `Yonga bağımlılık paketi ${o.surum} (${PLATFORM})`,
    '',
    'İçindekiler:',
    ...ogeler.map((b) => `  ${b.baslik}${b.surum ? ` ${b.surum}` : ''}  (${b.dosya})`),
    '',
    'İlk kurulumda KUR.cmd bu paketi kendisi bulur ve eksik bileşenleri kurar. Sonradan denetlemek ve kurmak için',
    '(yönetici olarak):  yonga-kurulum bagimliliklar --kur --teslim "<teslim diski>"',
    '',
  ];
  writeFileSync(path.join(dir, 'BENIOKU.txt'), satirlar.join('\r\n'));
  const manifest = await signPackage(dir, o.keyFile, { urun: 'yonga-bagimliliklar', surum: o.surum, bagimliliklar: ogeler }, o.log);
  o.log(`Tamam: ${ogeler.length} bileşen, ${(totalSize(manifest) / 1048576).toFixed(1)} MB`);
  return { dir, manifest };
}

// ------------------------------------------------------------------ rapor

// Zorunlu eksikler büyük, isteğe bağlılar küçük harfle (Türkçede "İ".toLowerCase() noktalı i bırakır: elle yazıldı).
const ETIKET: Record<DurumTuru, string> = { tamam: 'tamam', eksik: 'EKSİK', eski: 'ESKİ', bozuk: 'BOZUK' };
const ETIKET_KUCUK: Record<DurumTuru, string> = { tamam: 'tamam', eksik: 'eksik', eski: 'eski', bozuk: 'bozuk' };

/** Denetim tablosu (her bağımlılık bir satır; eksikse kaynağı ikinci satırda). */
export function durumSatirlari(ds: BagimlilikDurumu[]): string[] {
  const w = Math.max(...ds.map((d) => d.baslik.length), 10);
  const out: string[] = [];
  for (const d of ds) {
    const etiket = d.zorunlu ? ETIKET[d.durum] : ETIKET_KUCUK[d.durum];
    out.push(`[${etiket.padEnd(5)}] ${d.baslik.padEnd(w)}  ${d.surum ?? '—'}${d.ayrinti ? ` · ${d.ayrinti}` : ''}`);
    if (d.durum !== 'tamam' && d.kaynak) out.push(`${' '.repeat(8 + w)}  kaynak: ${path.basename(d.kaynak)}`);
  }
  return out;
}

/** Zorunlu olup tamam olmayanlar. */
export function eksikZorunlular(ds: BagimlilikDurumu[]): BagimlilikDurumu[] {
  return ds.filter((d) => d.zorunlu && d.durum !== 'tamam');
}
