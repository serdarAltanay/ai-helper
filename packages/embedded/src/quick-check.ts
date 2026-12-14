// Yazılan C/C++ dosyasının anında derleyici denetimi (yalnızca sözdizimi/tip: -fsyntax-only).
//
// Ajan bir C/C++ dosyası yazdığında araç sonucuna derleyicinin hataları eklenir; küçük modeller "derle" talimatını
// atlasa bile hatayı hemen görür ve düzeltir. Bağlama (link) hatalarını yakalamaz: onlar için proje derlenir.
//
// Derleyici ve bayraklar: compile_commands.json'da dosyanın (başlık için aynı klasördeki bir dosyanın) girdisi
// varsa onun bayrakları; yoksa clang (yoksa gcc) + dosyanın klasörü, proje kökü, include/inc klasörleri ve başlık
// dosyası bulunan klasörler.
// MSVC (cl) yalnızca geliştirici ortamında (INCLUDE tanımlı) başlıkları bulabildiği için kullanılmaz.
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Diagnostic, ProjectSummary, ToolchainEntry } from '@yonga/protocol';
import { splitCommand } from './compiledb.ts';
import { countDiagnostics, parseDiagnostics } from './diagnostics.ts';
import { toolPath } from './discover.ts';

export const C_SOURCE_RE = /\.(c|cc|cpp|cxx|c\+\+|h|hh|hpp|hxx|h\+\+|ipp|inl|tpp)$/i;
const CXX_EXT = /\.(cc|cpp|cxx|c\+\+|hh|hpp|hxx|h\+\+|ipp|inl|tpp)$/i;
const HEADER_EXT = /\.(h|hh|hpp|hxx|h\+\+|ipp|inl|tpp)$/i;
const SKIP_DIRS = /^(\.git|\.yonga|\.ajan|\.vs|\.vscode|node_modules|build.*|out|cmake-build-.*|dist|bin|obj)$/i;
const INCLUDE_DIR = /^(include|inc|api|public|headers?)$/i;

export interface QuickCheckResult {
  /** Kullanılan derleyicinin kısa adı (clang, gcc, arm-none-eabi-gcc). */
  compiler: string;
  /** compile_commands.json bayrakları mı, tahmini bayraklar mı. */
  flags: 'compile_commands' | 'tahmin';
  diagnostics: Diagnostic[];
  errors: number;
  warnings: number;
  /** Bulunamayan #include (derleme orada durur, sonrası denetlenemez). */
  missingHeader: string | null;
  /**
   * Bulunamayan başlık C/C++ standart kütüphanesinin (ya da Windows SDK'nın) başlığı: derleyicinin kendi kurulumu eksik
   * (ör. MSVC/Windows SDK'sız bilgisayarda clang). Kod hatası değildir; hata sayısı doğrulamaya katılmaz.
   */
  toolchainMissing: boolean;
  timedOut: boolean;
}

export interface QuickCheckOptions {
  root: string;
  /** Mutlak yol. */
  file: string;
  project: ProjectSummary;
  tools: ToolchainEntry[];
  extraPath?: string[];
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface Plan {
  exe: string;
  args: string[];
  cwd: string;
  name: string;
  flags: QuickCheckResult['flags'];
}

const norm = (p: string) => path.resolve(p).replace(/\\/g, '/').toLowerCase();

function isCxx(file: string, p: ProjectSummary): boolean {
  if (CXX_EXT.test(file)) return true;
  if (!/\.h$/i.test(file)) return false;
  if (p.files.cpp > 0 && p.files.c === 0) return true;
  try {
    return /\b(class|namespace|template\s*<|std::|constexpr|nullptr)\b/.test(readFileSync(file, 'utf8'));
  } catch {
    return p.files.cpp > 0;
  }
}

/** CMakeLists.txt'teki C++ standardı (yoksa 17). */
function cxxStandard(root: string): string {
  try {
    const m = /CMAKE_CXX_STANDARD\s+(\d{2})|cxx_std_(\d{2})/.exec(readFileSync(path.join(root, 'CMakeLists.txt'), 'utf8'));
    if (m) return m[1] ?? m[2]!;
  } catch {
    /* CMake yok */
  }
  return '17';
}

/**
 * Dosyanın klasörü, kök, include/inc klasörleri ve başlık dosyası bulunan klasörler (4 seviyeye kadar, en çok 40).
 * Başlık klasörleri de eklenir: tests/a_test.cpp içindeki `#include "a.h"` src/a.h'yi bulabilsin (CMake'te
 * target_include_directories ile verilen yollar bilinemez; yanlış "başlık bulunamadı" hatası modeli yanıltır).
 */
function includeDirs(root: string, file: string): string[] {
  const named: string[] = [];
  const withHeaders: string[] = [];
  let visited = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > 4 || ++visited > 2000) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((e) => e.isFile() && HEADER_EXT.test(e.name))) withHeaders.push(dir);
    for (const e of entries) {
      if (!e.isDirectory() || SKIP_DIRS.test(e.name)) continue;
      const full = path.join(dir, e.name);
      if (INCLUDE_DIR.test(e.name)) named.push(full);
      walk(full, depth + 1);
    }
  };
  walk(root, 0);
  return [...new Set([path.dirname(file), root, ...named, ...withHeaders])].slice(0, 40);
}

/** compile_commands.json girdisinden -fsyntax-only komutu (gcc/clang biçimi; cl girdileri atlanır). */
function fromCompileDb(o: QuickCheckOptions, cxx: boolean): Plan | null {
  if (!o.project.compileCommands) return null;
  const cdbPath = path.join(o.root, o.project.compileCommands);
  let entries: { directory: string; file: string; command?: string; arguments?: string[] }[];
  try {
    entries = JSON.parse(readFileSync(cdbPath, 'utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(entries) || !entries.length) return null;
  const abs = (e: { directory: string; file: string }) => norm(path.resolve(e.directory, e.file));
  const target = norm(o.file);
  const dir = norm(path.dirname(o.file));
  const sameLang = (e: { file: string }) => CXX_EXT.test(e.file) === cxx;
  const entry =
    entries.find((e) => abs(e) === target) ??
    (HEADER_EXT.test(o.file) ? (entries.find((e) => norm(path.dirname(abs(e))) === dir && sameLang(e)) ?? entries.find(sameLang)) : null);
  if (!entry) return null;
  const argv = entry.arguments ?? splitCommand(entry.command ?? '');
  const exe = argv[0];
  if (!exe || /(^|[\\/])(cl|clang-cl)(\.exe)?$/i.test(exe)) return null;
  const src = norm(path.resolve(entry.directory, entry.file));
  const args: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-c' || a === '-MD' || a === '-MMD') continue;
    if (a === '-o' || a === '-MF' || a === '-MT' || a === '-MQ') {
      i++;
      continue;
    }
    if (/^-o./.test(a) || /^-M[FTQ]./.test(a)) continue;
    if (!a.startsWith('-') && norm(path.resolve(entry.directory, a)) === src) continue;
    args.push(a);
  }
  const clang = /clang/i.test(path.basename(exe));
  args.push('-fsyntax-only', clang ? '-ferror-limit=20' : '-fmax-errors=20');
  if (HEADER_EXT.test(o.file)) args.push('-x', cxx ? 'c++' : 'c', ...(clang ? ['-Wno-pragma-once-outside-header'] : []));
  args.push(o.file);
  return { exe, args, cwd: entry.directory, name: path.basename(exe).replace(/\.exe$/i, ''), flags: 'compile_commands' };
}

function guessed(o: QuickCheckOptions, cxx: boolean): Plan | null {
  const arm = o.project.compiler === 'arm-none-eabi-gcc' ? toolPath(o.tools, 'arm-none-eabi-gcc') : null;
  const clang = toolPath(o.tools, 'clang');
  const gcc = toolPath(o.tools, 'gcc');
  const exe = arm ?? clang ?? gcc;
  if (!exe) return null;
  const isClang = exe === clang && !arm;
  const args = [
    '-fsyntax-only',
    isClang ? '-ferror-limit=20' : '-fmax-errors=20',
    '-x',
    cxx ? 'c++' : 'c',
    cxx ? `-std=c++${cxxStandard(o.root)}` : '-std=c11',
    // Başlık tek başına denetlenince "#pragma once in main file" uyarısı anlamsız.
    ...(isClang && HEADER_EXT.test(o.file) ? ['-Wno-pragma-once-outside-header'] : []),
    ...includeDirs(o.root, o.file).flatMap((d) => ['-I', d]),
    o.file,
  ];
  return { exe, args, cwd: o.root, name: arm ? 'arm-none-eabi-gcc' : isClang ? 'clang' : 'gcc', flags: 'tahmin' };
}

const STD_HEADERS = new Set(
  (
    // C
    'assert.h complex.h ctype.h errno.h fenv.h float.h inttypes.h iso646.h limits.h locale.h math.h setjmp.h signal.h ' +
    'stdalign.h stdarg.h stdatomic.h stdbool.h stddef.h stdint.h stdio.h stdlib.h stdnoreturn.h string.h tgmath.h ' +
    'threads.h time.h uchar.h wchar.h wctype.h ' +
    // C++
    'algorithm any array atomic barrier bit bitset cassert ccomplex cctype cerrno cfenv cfloat charconv chrono cinttypes ' +
    'ciso646 climits clocale cmath codecvt compare complex concepts condition_variable coroutine csetjmp csignal cstdarg ' +
    'cstddef cstdint cstdio cstdlib cstring ctime cuchar cwchar cwctype deque exception execution expected filesystem ' +
    'format forward_list fstream functional future initializer_list iomanip ios iosfwd iostream istream iterator latch ' +
    'limits list locale map memory memory_resource mutex new numbers numeric optional ostream print queue random ranges ' +
    'ratio regex scoped_allocator semaphore set shared_mutex source_location span spanstream sstream stack stacktrace ' +
    'stdexcept stop_token streambuf string string_view syncstream system_error thread tuple type_traits typeindex ' +
    'typeinfo unordered_map unordered_set utility valarray variant vector version ' +
    // Windows SDK / MS CRT
    'windows.h windef.h winbase.h winsock2.h ws2tcpip.h tchar.h io.h direct.h process.h conio.h malloc.h crtdbg.h'
  ).split(' '),
);

/** C/C++ standart kütüphanesinin (ya da Windows SDK'nın) başlığı mı: bulunamaması derleyici kurulumunun eksik olduğunu gösterir. */
export function isStdHeader(h: string): boolean {
  return STD_HEADERS.has(h.replace(/\\/g, '/').toLowerCase());
}

/** Bulunamayan #include'un adı (clang ve gcc biçimleri). */
export function missingInclude(output: string): string | null {
  const m = /fatal error: '([^']+)' file not found/.exec(output) ?? /fatal error: ([^:\n]+): No such file or directory/.exec(output);
  return m ? m[1]!.trim() : null;
}

export async function quickCheck(o: QuickCheckOptions): Promise<QuickCheckResult | null> {
  if (!C_SOURCE_RE.test(o.file)) return null;
  const cxx = isCxx(o.file, o.project);
  const plan = fromCompileDb(o, cxx) ?? guessed(o, cxx);
  if (!plan) return null;
  const env = { ...process.env };
  if (o.extraPath?.length) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
    env[key] = [...o.extraPath, env[key] ?? ''].join(path.delimiter);
  }
  const r = await new Promise<{ output: string; timedOut: boolean }>((resolve) => {
    execFile(
      plan.exe,
      plan.args,
      { cwd: plan.cwd, env, timeout: o.timeoutMs ?? 30_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024, signal: o.signal },
      (err, stdout, stderr) => {
        const killed = !!err && ((err as NodeJS.ErrnoException & { killed?: boolean }).killed === true || err.name === 'AbortError');
        resolve({ output: `${stdout}\n${stderr}`, timedOut: killed });
      },
    );
  });
  const diagnostics = parseDiagnostics(r.output, { root: o.root, buildDirs: o.project.buildDirs, tool: plan.name });
  const { errors, warnings } = countDiagnostics(diagnostics);
  const missingHeader = missingInclude(r.output);
  return {
    compiler: plan.name,
    flags: plan.flags,
    diagnostics,
    errors,
    warnings,
    missingHeader,
    toolchainMissing: !!missingHeader && isStdHeader(missingHeader),
    timedOut: r.timedOut,
  };
}

// Proje derleme komutu sayılan run_command komutları (yapılandırma tek başına sayılmaz: "cmake -B build").
const BUILD_CMD =
  /\bcmake(\.exe)?["']?\s+--build\b|(^|[\s;&|"'(\\/])(ninja|make|mingw32-make|gmake|msbuild|cl|clang|clang\+\+|clang-cl|gcc|g\+\+|c\+\+|cc|arm-none-eabi-gcc|arm-none-eabi-g\+\+|idf\.py|west|pio|platformio)(\.exe)?["']?(\s|$)/i;

export function isBuildCommand(cmd: string): boolean {
  return BUILD_CMD.test(cmd);
}

/** CMake/Make/Meson dosyası mı (değişirse proje yeniden derlenmeli). */
export const BUILD_FILE_RE = /(^|[\\/])(CMakeLists\.txt|CMakePresets\.json|[^\\/]+\.cmake|Makefile|makefile|GNUmakefile|[^\\/]+\.mk|meson\.build)$/;

