// YONGA.md: kullanıcının kalıcı proje talimatları. "## Komutlar" bölümü ajanın derleme/test/analiz araçlarına
// hangi komutların çalıştırılacağını söyler; diğer bölümler sistem istemine olduğu gibi girer.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProjectSummary, ToolchainEntry } from '@yonga/protocol';

const ALIASES: Record<string, string> = {
  derleme: 'derleme',
  derle: 'derleme',
  build: 'derleme',
  yapilandirma: 'yapilandirma',
  yapilandir: 'yapilandirma',
  configure: 'yapilandirma',
  test: 'test',
  testler: 'test',
  tests: 'test',
  analiz: 'analiz',
  'statik-analiz': 'analiz',
  analysis: 'analiz',
  elf: 'elf',
  linker: 'linker',
  'linker-script': 'linker',
  misra: 'misra-kurallari',
  'misra-kurallari': 'misra-kurallari',
  temizle: 'temizle',
  clean: 'temizle',
  'misra-sapmalar': 'misra-sapmalar',
  sapmalar: 'misra-sapmalar',
  'misra-suppressions': 'misra-sapmalar',
  simulasyon: 'simulasyon',
  simulation: 'simulasyon',
  sim: 'simulasyon',
  'qemu-makine': 'qemu-makine',
  'qemu-machine': 'qemu-makine',
  'renode-betik': 'renode-betik',
  'renode-script': 'renode-betik',
};

const foldKey = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, '-')
    .trim();

/** "## Komutlar" altındaki "- anahtar: değer" satırları. Boş/açıklama değerleri atlanır. */
export function parseCommands(md: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let inSection = false;
  let fence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) fence = !fence;
    if (fence) continue;
    const h = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      inSection = /^komutlar\b|^commands\b/i.test(foldKey(h[1]!).replace(/-/g, ' '));
      continue;
    }
    if (!inSection) continue;
    const m = /^\s*(?:[-*]\s+)?([^:`]+?)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    const key = ALIASES[foldKey(m[1]!)];
    let value = m[2]!.trim();
    const bt = /^`([^`]+)`$/.exec(value);
    if (bt) value = bt[1]!;
    if (!key || !value || /^\(.*\)$/.test(value) || value === '-' || /^yok$/i.test(value)) continue;
    out[key] = value;
  }
  return out;
}

/** Proje notu dosyası: YONGA.md; yoksa eski adı AJAN.md; ikisi de yoksa null. */
export function projectNotesPath(root: string): string | null {
  for (const name of ['YONGA.md', 'AJAN.md']) {
    const f = path.join(root, name);
    if (existsSync(f)) return f;
  }
  return null;
}

export function readCommands(root: string): Record<string, string> {
  const f = projectNotesPath(root);
  if (!f) return {};
  try {
    return parseCommands(readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
}

const WIN = process.platform === 'win32';
const q = (p: string) => (/[\s&()]/.test(p) ? `"${p}"` : p);

/** Önceki komut başarılıysa ikincisini çalıştır (PowerShell 5.1'de && yok). */
export function andThen(a: string, b: string): string {
  return WIN ? `${a}; if ($LASTEXITCODE -eq 0) { ${b} }` : `${a} && ${b}`;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export interface InferredCommands {
  derleme: string | null;
  test: string | null;
  /** Neden bu komut seçildi (kullanıcıya gösterilir). */
  why: string;
}

/** YONGA.md'de komut yoksa proje yapısından tahmin. */
export function inferCommands(p: ProjectSummary, tools: ToolchainEntry[]): InferredCommands {
  const has = (id: string) => tools.some((t) => t.id === id);
  let derleme: string | null = null;
  let why = '';
  if (p.buildSystems.includes('cmake-presets')) {
    const presets = readJson<{ configurePresets?: { name: string; hidden?: boolean; binaryDir?: string }[]; buildPresets?: { name: string; hidden?: boolean; configurePreset?: string }[] }>(
      path.join(p.root, 'CMakePresets.json'),
    );
    const bp = presets?.buildPresets?.find((x) => !x.hidden);
    const cp = presets?.configurePresets?.find((x) => !x.hidden && (!bp?.configurePreset || x.name === bp.configurePreset));
    if (bp) {
      const bin = cp?.binaryDir?.replace('${sourceDir}', p.root).replace(/\$\{presetName\}/g, cp.name);
      const configured = bin ? existsSync(path.join(bin, 'CMakeCache.txt')) : p.buildDirs.length > 0;
      derleme = configured || !cp ? `cmake --build --preset ${bp.name}` : andThen(`cmake --preset ${cp.name}`, `cmake --build --preset ${bp.name}`);
      why = 'CMakePresets.json';
    }
  }
  if (!derleme && p.buildDirs.length) {
    derleme = `cmake --build ${q(p.buildDirs[0]!)}`;
    why = `yapılandırılmış derleme klasörü (${p.buildDirs[0]})`;
  }
  if (!derleme && p.buildSystems.includes('cmake')) {
    const gen = has('ninja') ? ' -G Ninja' : '';
    derleme = andThen(`cmake -S . -B build${gen} -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`, 'cmake --build build');
    why = 'CMakeLists.txt (build/ klasörü oluşturulur)';
  }
  if (!derleme && p.buildSystems.includes('make')) {
    const mk = tools.find((t) => t.id === 'make');
    const name = mk ? path.basename(mk.path).replace(/\.exe$/i, '') : 'make';
    derleme = `${name} -j${Math.max(1, Math.min(16, os.cpus().length))}`;
    why = 'Makefile';
  }
  let test: string | null = null;
  const testDir = p.buildDirs.find((d) => existsSync(path.join(p.root, d, 'CTestTestfile.cmake')));
  // ctest derlemez: önce test hedefleri derlenir.
  if (testDir) test = andThen(`cmake --build ${q(testDir)}`, `ctest --test-dir ${q(testDir)} --output-on-failure`);
  return { derleme, test, why };
}

/** `yonga init` taslağı: tespit edilenleri yazar; kullanıcı düzeltir. */
export function draftYongaMd(p: ProjectSummary, tools: ToolchainEntry[]): string {
  const inferred = inferCommands(p, tools);
  const v = (id: string) => {
    const t = tools.find((x) => x.id === id);
    return t ? `${id}${t.version ? ` ${t.version}` : ''}` : null;
  };
  const compiler = p.compiler ? (v(p.compiler) ?? p.compiler) : null;
  const linker = p.linkerScripts.find((f) => /flash/i.test(f)) ?? p.linkerScripts[0] ?? null;
  const cube = p.buildSystems.includes('cubemx') || (p.sdk ?? '').includes('CubeMX');
  const lines: string[] = [
    '# Proje notları',
    '',
    '<!-- Ajan bu dosyayı her oturumun başında okur. Tahmin edilen bilgileri doğrulayın ve düzeltin. -->',
    '',
    '## Hedef',
    '',
    `- MCU: ${p.mcu ?? '(belirtin, ör. STM32F407VGT6)'}${p.mcu ? ' (tahmin)' : ''}`,
    `- Çekirdek: ${p.cpu ?? '(ör. cortex-m4, FPU var/yok)'}`,
    `- Araç zinciri: ${[compiler, p.buildSystems.includes('cmake') ? v('cmake') ?? 'cmake' : null, p.buildSystems.includes('make') ? 'make' : null].filter(Boolean).join(', ') || '(belirtin)'}`,
    `- RTOS: ${p.rtos ?? 'yok (bare-metal)'}`,
    `- SDK / HAL: ${p.sdk ?? '(belirtin)'}`,
    '- Dil standardı: (ör. C11, C++17; istisna ve RTTI kapalı)',
    '',
    '## Komutlar',
    '',
    '<!-- Ajanın derleme/test/analiz araçları bu komutları çalıştırır. Boş bırakılırsa proje yapısından tahmin edilir. -->',
    `- derleme: ${inferred.derleme ?? '(ör. cmake --build build)'}`,
    `- test: ${inferred.test ?? '(ör. ctest --test-dir build-host --output-on-failure)'}`,
    '- analiz: (boş: ajan bulunan cppcheck / clang-tidy ile kendisi çalıştırır)',
    `- elf: ${p.elf ?? '(ör. build/firmware.elf)'}`,
    `- linker: ${linker ?? '(ör. STM32F407VGTX_FLASH.ld)'}`,
    '- misra-kurallari: (lisanslı MISRA C:2012 belgesinden hazırlanan kural metni dosyası, ör. D:/standartlar/misra-c2012.txt)',
    '- misra-sapmalar: (onaylı sapmalar, cppcheck bastırma biçimi, ör. docs/misra-sapmalar.txt)',
    '- qemu-makine: (boş: MCU\'dan seçilir; ör. netduinoplus2, mps2-an386)',
    '- renode-betik: (Renode ile simülasyon için .resc betiği, ör. sim/kart.resc)',
    '- simulasyon: (özel emülatör komutu; {elf} yerine ELF yolu konur)',
    '',
    '## Kurallar',
    '',
    '- Başlatmadan sonra dinamik bellek (malloc/new) kullanılmaz.',
    '- ISR içinde bloklayan çağrı, printf ve uzun döngü yoktur; ISR ile paylaşılan veri volatile ya da atomiktir.',
    '- Register erişiminde okuma-değiştirme-yazma yarışlarına dikkat edilir; gerekirse kesmeler kısa süre kapatılır.',
    '- Kodlama standardı: (ör. MISRA C:2012; sapmalar docs/sapmalar.md dosyasında belgelenir)',
  ];
  if (cube) {
    lines.push(
      '- CubeMX tarafından üretilen dosyalarda yalnızca `/* USER CODE BEGIN ... */` ve `/* USER CODE END ... */` arasındaki bölümler düzenlenir; diğer kısımlar yeniden üretimde silinir.',
      '- `Drivers/` ve `Middlewares/` altındaki üretici kodu değiştirilmez.',
    );
  }
  if (p.rtos?.startsWith('FreeRTOS')) {
    lines.push('- ISR içinden yalnızca `...FromISR` FreeRTOS API\'leri çağrılır; `portYIELD_FROM_ISR` unutulmaz.');
  }
  lines.push('', '## Notlar', '', '- (Kart, pin atamaları, saat ayarları, bilinen errata, test donanımı…)', '');
  return lines.join('\n');
}
