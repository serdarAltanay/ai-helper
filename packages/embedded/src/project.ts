// Proje tanıma: derleme sistemi, derleme klasörleri, derleyici, MCU/çekirdek, RTOS, SDK, linker script, ELF.
// Tahmindir; YONGA.md'deki bilgiler her zaman önceliklidir.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ProjectSummary } from '@yonga/protocol';
import { parseCommands, projectNotesPath } from './yongamd.ts';

const SKIP = new Set(['.git', '.svn', '.hg', '.yonga', '.ajan', 'node_modules', '.vs', '.vscode', '.idea', '__pycache__', '.cache', '.settings', '.metadata']);
const MAX_ENTRIES = 40_000;
const MAX_DEPTH = 9;

interface Walk {
  files: string[]; // göreli, '/' ayraçlı
  dirs: string[];
}

function walk(root: string): Walk {
  const files: string[] = [];
  const dirs: string[] = [];
  const stack: [string, number][] = [['', 0]];
  let count = 0;
  while (stack.length && count < MAX_ENTRIES) {
    const [rel, depth] = stack.pop()!;
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++count > MAX_ENTRIES) break;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP.has(e.name) || e.name.startsWith('.')) continue;
        dirs.push(r);
        if (depth < MAX_DEPTH) stack.push([r, depth + 1]);
      } else if (e.isFile()) files.push(r);
    }
  }
  return { files, dirs };
}

function read(p: string, max = 512 * 1024): string {
  try {
    const st = statSync(p);
    if (!st.isFile() || st.size > max * 8) return '';
    return readFileSync(p, 'utf8').slice(0, max);
  } catch {
    return '';
  }
}

const isBuildDirName = (n: string) => /^(build|builds|out|cmake-build-[\w-]+|_build|bin|obj|Debug|Release|RelWithDebInfo|MinSizeRel)$/i.test(n);

export function detectProject(root: string): ProjectSummary {
  const { files, dirs } = walk(root);
  const has = (re: RegExp) => files.some((f) => re.test(f));
  const top = (name: string) => existsSync(path.join(root, name));

  const buildSystems: string[] = [];
  if (top('CMakeLists.txt')) buildSystems.push('cmake');
  if (top('CMakePresets.json')) buildSystems.push('cmake-presets');
  if (top('Makefile') || top('makefile') || top('GNUmakefile')) buildSystems.push('make');
  if (has(/(^|\/)[^/]+\.ioc$/)) buildSystems.push('cubemx');
  if (top('.cproject')) buildSystems.push('cubeide/eclipse');
  if (has(/\.uvprojx$/)) buildSystems.push('keil');
  if (has(/\.ewp$/)) buildSystems.push('iar');
  if (top('platformio.ini')) buildSystems.push('platformio');
  if (top('west.yml') || top('prj.conf')) buildSystems.push('zephyr');
  if (top('sdkconfig') || top('sdkconfig.defaults')) buildSystems.push('esp-idf');
  if (top('meson.build')) buildSystems.push('meson');

  // Derleme klasörleri: CMakeCache.txt içerenler (kök dahil değil).
  const buildDirs = files
    .filter((f) => f.endsWith('/CMakeCache.txt'))
    .map((f) => f.slice(0, -'/CMakeCache.txt'.length))
    .sort((a, b) => (a === 'build' ? -1 : b === 'build' ? 1 : a.localeCompare(b)));
  const cdb =
    files.find((f) => f === 'compile_commands.json') ??
    buildDirs.map((d) => `${d}/compile_commands.json`).find((f) => files.includes(f)) ??
    files.find((f) => f.endsWith('/compile_commands.json')) ??
    null;

  // Derleyici ve bayraklar
  let compiler: string | null = null;
  let cpu: string | null = null;
  const defines = new Set<string>();
  for (const bd of buildDirs.slice(0, 3)) {
    const cache = read(path.join(root, bd, 'CMakeCache.txt'));
    const c = /^CMAKE_C_COMPILER:\w+=(.+)$/m.exec(cache)?.[1] ?? /^CMAKE_CXX_COMPILER:\w+=(.+)$/m.exec(cache)?.[1];
    if (c && !compiler) compiler = path.basename(c.trim()).replace(/\.exe$/i, '');
  }
  if (cdb) {
    const text = read(path.join(root, cdb), 2 * 1024 * 1024);
    const first = /"(?:command|arguments)"\s*:\s*(?:"([^"]*)"|\[\s*"([^"]*)")/.exec(text);
    if (first && !compiler) compiler = path.basename((first[1] ?? first[2] ?? '').split(/\s+/)[0]!.replace(/\\\\/g, '/')).replace(/\.exe$/i, '') || null;
    for (const m of text.slice(0, 400_000).matchAll(/-D\s*([A-Z][A-Za-z0-9_]*)/g)) defines.add(m[1]!);
    cpu ??= /-mcpu=([\w.+-]+)/.exec(text)?.[1] ?? /-march=([\w.+-]+)/.exec(text)?.[1] ?? null;
  }
  const buildText = ['CMakeLists.txt', 'Makefile', 'makefile', 'cmake/gcc-arm-none-eabi.cmake', 'platformio.ini']
    .map((f) => read(path.join(root, f), 200_000))
    .join('\n');
  const toolchainFiles = files.filter((f) => /\.cmake$/i.test(f) && /toolchain|arm|gcc|clang/i.test(path.basename(f))).slice(0, 5);
  const tcText = toolchainFiles.map((f) => read(path.join(root, f), 100_000)).join('\n');
  for (const m of (buildText + tcText).matchAll(/-D\s*([A-Z][A-Za-z0-9_]*)/g)) defines.add(m[1]!);
  cpu ??= /-mcpu=([\w.+-]+)/.exec(buildText + tcText)?.[1] ?? null;
  if (!compiler) {
    if (/arm-none-eabi-gcc|arm-none-eabi-/.test(buildText + tcText)) compiler = 'arm-none-eabi-gcc';
    else if (/iccarm/i.test(buildText)) compiler = 'iccarm';
    else if (/armclang/i.test(buildText)) compiler = 'armclang';
  }

  // MCU: .ioc > tanımlar > startup/linker dosya adları
  let mcu: string | null = null;
  const ioc = files.find((f) => f.endsWith('.ioc'));
  if (ioc) mcu = /^Mcu\.UserName=(\S+)/m.exec(read(path.join(root, ioc)))?.[1] ?? null;
  mcu ??= [...defines].find((d) => /^(STM32[A-Z]\d\w*x\w*|STM32[A-Z]\d{2,3}\w*|NRF5\d{3}(_XX\w*)?|NRF91\d{2}\w*|NRF53\d{2}\w*|LPC\d{2,4}\w*|MK\d{2}\w+|CPU_\w+|SAM[A-Z]\d+\w*|ATSAM\w+|__SAM\w+|EFR32\w+|RP2040|RP2350|GD32\w+|CH32V\d+\w*|MSP430\w+|TM4C\w+)$/.test(d)) ?? null;
  if (!mcu) {
    const st = files.map((f) => path.basename(f)).find((n) => /^startup_(stm32\w+|nrf\w+|lpc\w+|sam\w+|gd32\w+)\.[sS]$/.test(n));
    if (st) mcu = st.replace(/^startup_/, '').replace(/\.[sS]$/, '').toUpperCase();
  }
  if (!cpu && mcu) {
    const fam = /^STM32([A-Z]\d)/.exec(mcu.toUpperCase())?.[1];
    const map: Record<string, string> = {
      F0: 'cortex-m0', G0: 'cortex-m0plus', L0: 'cortex-m0plus', C0: 'cortex-m0plus', F1: 'cortex-m3', F2: 'cortex-m3', L1: 'cortex-m3',
      F3: 'cortex-m4', F4: 'cortex-m4', G4: 'cortex-m4', L4: 'cortex-m4', WB: 'cortex-m4', WL: 'cortex-m4', F7: 'cortex-m7',
      H7: 'cortex-m7', L5: 'cortex-m33', U5: 'cortex-m33', H5: 'cortex-m33',
    };
    if (fam) cpu = map[fam] ?? null;
  }

  // RTOS ve SDK
  const names = new Set(files.map((f) => path.basename(f)));
  let rtos: string | null = null;
  if (names.has('FreeRTOSConfig.h') || dirs.some((d) => /(^|\/)FreeRTOS(-Kernel)?$/i.test(d))) rtos = 'FreeRTOS';
  else if (buildSystems.includes('zephyr') || /find_package\s*\(\s*Zephyr/.test(buildText)) rtos = 'Zephyr';
  else if (names.has('tx_api.h') || names.has('tx_user.h')) rtos = 'ThreadX (Azure RTOS)';
  else if (names.has('RTX_Config.h')) rtos = 'Keil RTX5';
  else if (names.has('RTOS.h') && names.has('SEGGER.h')) rtos = 'embOS';
  if (rtos && names.has('cmsis_os2.h')) rtos += ' (CMSIS-RTOS2)';
  let sdk: string | null = null;
  if (dirs.some((d) => /(^|\/)STM32\w+_HAL_Driver$/i.test(d))) sdk = 'STM32 HAL/LL (CubeMX)';
  else if (buildSystems.includes('esp-idf')) sdk = 'ESP-IDF';
  else if (names.has('nrfx.h') || dirs.some((d) => /nRF5_SDK|nrfx$/i.test(d))) sdk = 'Nordic nrfx / nRF SDK';
  else if (files.some((f) => /(^|\/)fsl_\w+\.h$/.test(f))) sdk = 'NXP MCUXpresso SDK';
  else if (/pico_sdk_init/.test(buildText)) sdk = 'Raspberry Pi Pico SDK';
  else if (names.has('core_cm4.h') || names.has('core_cm7.h') || names.has('core_cm3.h') || names.has('core_cm0plus.h') || names.has('core_cm33.h')) sdk = 'CMSIS';

  // Linker script ve ELF
  const linkerScripts = files.filter((f) => /\.(ld|lds|icf|sct)$/i.test(f) && !f.split('/').some(isBuildDirName)).slice(0, 20);
  const elfs = files
    .filter((f) => /\.(elf|axf)$/i.test(f) || (/\.out$/i.test(f) && f.split('/').some(isBuildDirName)))
    .map((f) => ({ f, t: (() => { try { return statSync(path.join(root, f)).mtimeMs; } catch { return 0; } })() }))
    .sort((a, b) => b.t - a.t);

  const count = (re: RegExp) => files.filter((f) => re.test(f) && !f.split('/').some(isBuildDirName)).length;
  const hasTests =
    buildDirs.some((d) => /add_test\(/.test(read(path.join(root, d, 'CTestTestfile.cmake'), 100_000)) || files.some((f) => f.startsWith(`${d}/`) && f.endsWith('/CTestTestfile.cmake') && /add_test\(/.test(read(path.join(root, f), 50_000)))) ||
    /enable_testing\s*\(|add_test\s*\(/.test(buildText) ||
    files.some((f) => /(^|\/)(tests?|unittest|unit_tests?)\/.+\.(c|cc|cpp)$/i.test(f));

  const notes = projectNotesPath(root);
  const notesText = notes ? read(notes, 64 * 1024) : '';
  return {
    root,
    buildSystems,
    buildDirs,
    compileCommands: cdb,
    compiler,
    mcu,
    cpu,
    rtos,
    sdk,
    linkerScripts,
    elf: elfs[0]?.f ?? null,
    hasTests,
    files: { c: count(/\.c$/i), cpp: count(/\.(cc|cpp|cxx)$/i), h: count(/\.(h|hh|hpp|hxx)$/i), asm: count(/\.(s|S|asm)$/) },
    hasYongaMd: notes !== null,
    commands: parseCommands(notesText),
  };
}

/** C/C++ projesi mi (gömülü araçlar sunulsun mu). */
export function isCProject(p: ProjectSummary): boolean {
  return (
    p.files.c + p.files.cpp + p.files.h > 0 ||
    p.buildSystems.some((b) => b !== 'meson') ||
    !!p.compileCommands ||
    // Boş klasör ama YONGA.md derleme/test komutu veriyor: derleme araçları ilk adımdan sunulsun.
    !!p.commands.derleme ||
    !!p.commands.test
  );
}

/** Linker script seçimi: YONGA.md "linker" > derleme dosyalarında adı geçen > tek aday > adında FLASH geçen. */
export function pickLinkerScript(p: ProjectSummary): string | null {
  if (p.commands.linker) return p.commands.linker;
  const gnu = p.linkerScripts.filter((f) => /\.(ld|lds)$/i.test(f));
  if (gnu.length <= 1) return gnu[0] ?? null;
  const texts = [
    ...p.buildDirs.map((d) => read(path.join(p.root, d, 'build.ninja'), 4 * 1024 * 1024)),
    read(path.join(p.root, 'CMakeLists.txt')),
    read(path.join(p.root, 'Makefile')),
  ].join('\n');
  const referenced = gnu.find((f) => texts.includes(path.basename(f)));
  return referenced ?? gnu.find((f) => /flash/i.test(f)) ?? gnu[0]!;
}

export function summarizeProject(p: ProjectSummary): string {
  const parts: string[] = [];
  if (p.buildSystems.length) parts.push(`derleme sistemi: ${p.buildSystems.join(', ')}`);
  if (p.buildDirs.length) parts.push(`derleme klasörü: ${p.buildDirs.slice(0, 3).join(', ')}`);
  if (p.compiler) parts.push(`derleyici: ${p.compiler}`);
  if (p.mcu || p.cpu) parts.push(`hedef: ${[p.mcu, p.cpu].filter(Boolean).join(' / ')} (tahmin)`);
  if (p.rtos) parts.push(`RTOS: ${p.rtos}`);
  if (p.sdk) parts.push(`SDK: ${p.sdk}`);
  if (p.linkerScripts.length) parts.push(`linker script: ${p.linkerScripts.slice(0, 3).join(', ')}`);
  if (p.elf) parts.push(`son ELF: ${p.elf}`);
  if (p.compileCommands) parts.push(`compile_commands.json: ${p.compileCommands}`);
  parts.push(`dosyalar: ${p.files.c} .c, ${p.files.cpp} .cpp, ${p.files.h} başlık, ${p.files.asm} asm`);
  return parts.join(' · ');
}
