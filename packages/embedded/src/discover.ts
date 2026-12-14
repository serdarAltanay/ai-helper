// Araç zinciri keşfi. Çevrimdışı makinelerde araçlar çoğu zaman PATH'te değildir (Visual Studio'nun LLVM'i,
// STM32CubeCLT, Arm GNU Toolchain kurulumları). Arama sırası:
//   1. ayar   : ~/.yonga/config.json → "araclar": { "cppcheck": "D:/araclar/cppcheck/cppcheck.exe" }
//   2. paket  : kurulum paketiyle gelen tools/ klasörü
//   3. PATH
//   4. bilinen: bilinen kurulum klasörleri (en yeni sürüm önce)
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ToolchainEntry } from '@yonga/protocol';

/** Araç kimliği → olası çalıştırılabilir adları. */
export const TOOL_NAMES: Record<string, string[]> = {
  cmake: ['cmake'],
  ctest: ['ctest'],
  ninja: ['ninja'],
  make: ['make', 'mingw32-make', 'gmake'],
  'arm-none-eabi-gcc': ['arm-none-eabi-gcc'],
  gcc: ['gcc'],
  clang: ['clang'],
  cl: ['cl'],
  'clang-tidy': ['clang-tidy'],
  'clang-format': ['clang-format'],
  clangd: ['clangd'],
  cppcheck: ['cppcheck'],
  // Simülasyon ve MISRA eklentisi
  'qemu-system-arm': ['qemu-system-arm'],
  renode: ['renode', 'Renode'],
  python: ['python3', 'python'],
};

const WIN = process.platform === 'win32';
const exe = (n: string) => (WIN ? `${n}.exe` : n);

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** "C:/Program Files/X/*\/bin" gibi kalıpları (yalnızca * joker) en yeni önce genişletir. */
export function expandDirs(pattern: string): string[] {
  const parts = pattern.split(/[\\/]+/);
  let bases = [parts[0]! + (WIN && /^[A-Za-z]:$/.test(parts[0]!) ? path.sep : '')];
  if (!WIN && pattern.startsWith('/')) bases = ['/'];
  for (const part of parts.slice(1)) {
    if (!part) continue;
    const next: string[] = [];
    for (const b of bases) {
      if (!part.includes('*')) {
        const p = path.join(b, part);
        if (existsSync(p)) next.push(p);
        continue;
      }
      const re = new RegExp(`^${part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, WIN ? 'i' : '');
      let names: string[] = [];
      try {
        names = readdirSync(b);
      } catch {
        continue;
      }
      const hits = names.filter((n) => re.test(n)).sort((a, z) => z.localeCompare(a, undefined, { numeric: true }));
      for (const n of hits) {
        const p = path.join(b, n);
        try {
          if (statSync(p).isDirectory()) next.push(p);
        } catch {
          /* erişilemiyor */
        }
      }
    }
    bases = next;
    if (!bases.length) break;
  }
  return bases;
}

/** Bilinen kurulum klasörleri (öncelik sırasıyla). */
export function knownToolDirs(): string[] {
  if (!WIN) {
    return [
      ...expandDirs('/opt/st/stm32cubeclt*/GNU-tools-for-STM32/bin'),
      ...expandDirs('/opt/st/stm32cubeclt*/CMake/bin'),
      ...expandDirs('/opt/st/stm32cubeclt*/Ninja/bin'),
      ...expandDirs('/opt/arm-gnu-toolchain*/bin'),
      ...expandDirs('/opt/gcc-arm-none-eabi*/bin'),
      ...expandDirs('/usr/lib/llvm-*/bin'),
      '/opt/renode',
      ...expandDirs('/opt/renode*'),
      path.join(os.homedir(), '.local', 'bin'),
    ].filter((d) => existsSync(d));
  }
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const vs = [...expandDirs(`${pf}/Microsoft Visual Studio/*/*`), ...expandDirs(`${pf86}/Microsoft Visual Studio/*/*`)];
  const dirs: string[] = [];
  for (const root of ['C:/ST']) {
    dirs.push(...expandDirs(`${root}/STM32CubeCLT*/GNU-tools-for-STM32/bin`));
    dirs.push(...expandDirs(`${root}/STM32CubeCLT*/CMake/bin`));
    dirs.push(...expandDirs(`${root}/STM32CubeCLT*/Ninja/bin`));
  }
  dirs.push(
    ...expandDirs(`${pf86}/Arm GNU Toolchain arm-none-eabi/*/bin`),
    ...expandDirs(`${pf}/Arm GNU Toolchain arm-none-eabi/*/bin`),
    ...expandDirs(`${pf86}/Arm/GNU Toolchain*/bin`),
    ...expandDirs(`${pf}/Arm/GNU Toolchain*/bin`),
    ...expandDirs(`${pf86}/GNU Arm Embedded Toolchain/*/bin`),
    ...expandDirs('C:/ST/STM32CubeIDE*/STM32CubeIDE/plugins/com.st.stm32cube.ide.mcu.externaltools.gnu-tools-for-stm32*/tools/bin'),
    ...expandDirs('C:/ST/STM32CubeIDE*/STM32CubeIDE/plugins/com.st.stm32cube.ide.mcu.externaltools.make*/tools/bin'),
    path.join(pf, 'LLVM', 'bin'),
    path.join(pf, 'CMake', 'bin'),
    path.join(pf, 'Cppcheck'),
    path.join(pf86, 'Cppcheck'),
    path.join(pf, 'qemu'),
    path.join(pf, 'Renode', 'bin'),
    path.join(pf, 'Renode'),
    ...expandDirs('C:/renode*'),
    ...expandDirs(`${process.env.LOCALAPPDATA ?? 'C:/Users/Default/AppData/Local'}/Programs/Python/Python3*`),
    ...expandDirs(`${pf}/Python3*`),
    ...expandDirs('C:/Python3*'),
    ...vs.map((v) => path.join(v, 'VC', 'Tools', 'Llvm', 'x64', 'bin')),
    ...vs.map((v) => path.join(v, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake', 'CMake', 'bin')),
    ...vs.map((v) => path.join(v, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake', 'Ninja')),
    ...vs.flatMap((v) => expandDirs(`${v}/VC/Tools/MSVC/*/bin/Hostx64/x64`).slice(0, 1)),
    'C:/msys64/ucrt64/bin',
    'C:/msys64/mingw64/bin',
    'C:/msys64/usr/bin',
  );
  return dirs.filter((d) => existsSync(d));
}

export interface DiscoverOptions {
  /** Kullanıcı ayarı: araç kimliği → çalıştırılabilir dosya. */
  overrides?: Record<string, string>;
  /** Kurulum paketindeki araç klasörleri (tools/*\/bin vb.). */
  bundledDirs?: string[];
  /** Sürüm sorgusu yapılmasın (hızlı). */
  noVersion?: boolean;
}

const versionCache = new Map<string, string | null>();

function runVersion(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 5000, windowsHide: true, encoding: 'utf8' }, (_err, stdout, stderr) => resolve(`${stdout ?? ''}\n${stderr ?? ''}`));
  });
}

export async function toolVersion(id: string, file: string): Promise<string | null> {
  let mtime = 0;
  try {
    mtime = statSync(file).mtimeMs;
  } catch {
    return null;
  }
  const key = `${file}|${mtime}`;
  if (versionCache.has(key)) return versionCache.get(key)!;
  const out = await runVersion(file, id === 'cl' ? [] : ['--version']);
  // "Renode v1.17.1" gibi v önekliler de; sayı bir sözcüğün ya da sürümün ortasından başlamasın.
  const m = /(?:version|Version)\s+v?(\d+(?:\.\d+)+)|(?:^|[^\w.])v?(\d+\.\d+(?:\.\d+)*)\b/.exec(out);
  const v = m ? (m[1] ?? m[2]!) : null;
  versionCache.set(key, v);
  return v;
}

let cache: { key: string; at: number; tools: ToolchainEntry[] } | null = null;

/** Bulunan araçlar. Sonuç 5 dakika önbelleklenir. */
export async function discoverTools(opts: DiscoverOptions = {}): Promise<ToolchainEntry[]> {
  const key = JSON.stringify([opts.overrides ?? {}, opts.bundledDirs ?? [], process.env.PATH ?? '', !!opts.noVersion]);
  if (cache && cache.key === key && Date.now() - cache.at < 300_000) return cache.tools;

  const pathDirs = (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter).filter(Boolean);
  const bundled = (opts.bundledDirs ?? []).flatMap((d) => [d, ...expandDirs(`${d}/*/bin`), ...expandDirs(`${d}/*`)]);
  const known = knownToolDirs();
  const found: ToolchainEntry[] = [];

  for (const [id, names] of Object.entries(TOOL_NAMES)) {
    const ov = opts.overrides?.[id];
    let hit: { path: string; source: ToolchainEntry['source'] } | null = null;
    if (ov && isFile(ov)) hit = { path: path.resolve(ov), source: 'ayar' };
    const search: [string[], ToolchainEntry['source']][] = [
      [bundled, 'paket'],
      [pathDirs, 'PATH'],
      [known, 'bilinen'],
    ];
    for (const [dirs, source] of search) {
      if (hit) break;
      for (const d of dirs) {
        const n = names.find((x) => isFile(path.join(d, exe(x))));
        if (n) {
          hit = { path: path.join(d, exe(n)), source };
          break;
        }
      }
    }
    // Windows'ta Microsoft Store'un sahte python/gcc kısayolları gibi WindowsApps yönlendirmelerini sayma.
    if (hit && /[\\/]WindowsApps[\\/]/i.test(hit.path)) hit = null;
    if (hit) found.push({ id, path: hit.path, version: null, source: hit.source });
  }
  // ctest, cmake ile aynı klasörde olmalı (farklı sürümler karışmasın).
  const cm = found.find((t) => t.id === 'cmake');
  const ct = found.find((t) => t.id === 'ctest');
  if (cm && (!ct || path.dirname(ct.path) !== path.dirname(cm.path))) {
    const p = path.join(path.dirname(cm.path), exe('ctest'));
    if (isFile(p)) {
      if (ct) Object.assign(ct, { path: p, source: cm.source });
      else found.push({ id: 'ctest', path: p, version: null, source: cm.source });
    }
  }
  if (!opts.noVersion) await Promise.all(found.map(async (t) => (t.version = await toolVersion(t.id, t.path))));
  cache = { key, at: Date.now(), tools: found };
  return found;
}

export function clearToolCache(): void {
  cache = null;
}

/** Komut çalıştırırken PATH'e EKLENECEK klasörler (kullanıcının PATH'i önce gelir). */
export function toolPathDirs(tools: ToolchainEntry[]): string[] {
  const pathDirs = new Set((process.env.PATH ?? '').split(path.delimiter).map((d) => path.resolve(d).toLowerCase()));
  const out: string[] = [];
  for (const t of tools) {
    const d = path.dirname(t.path);
    if (!pathDirs.has(path.resolve(d).toLowerCase()) && !out.includes(d)) out.push(d);
  }
  return out;
}

export function toolPath(tools: ToolchainEntry[], id: string): string | null {
  return tools.find((t) => t.id === id)?.path ?? null;
}

export function formatTools(tools: ToolchainEntry[]): string {
  if (!tools.length) return 'Araç bulunamadı.';
  return tools.map((t) => `${t.id}${t.version ? ` ${t.version}` : ''} (${t.source})`).join(', ');
}
