// Gömülü geliştirme araçları (derleme, statik analiz, test, bellek) ortak tipleri. YALNIZCA tip.

export type DiagSeverity = 'hata' | 'uyari' | 'not';

/** Derleyici / bağlayıcı / statik analiz bulgusu (GCC, Clang, MSVC, ld/lld, cppcheck, clang-tidy, CMake). */
export interface Diagnostic {
  /** Proje köküne göre (`/` ayraçlı) ya da proje dışındaysa mutlak yol. */
  file: string | null;
  line: number | null;
  col: number | null;
  severity: DiagSeverity;
  message: string;
  /** Uyarı bayrağı / kural kimliği: -Wunused-variable, bugprone-..., misra-c2012-10.4, C4996, LNK2019 */
  code: string | null;
  tool: string;
  /** Hemen ardından gelen "note:" satırları. */
  notes?: string[];
}

export interface MemoryRegionUsage {
  name: string;
  origin: number;
  size: number;
  used: number;
  /** Önceki rapora göre fark (bayt); ilk raporda null. */
  delta: number | null;
}

export interface MemorySection {
  name: string;
  addr: number;
  size: number;
  /** Bulunduğu bölge (linker script'ten). */
  region: string | null;
  /** Dosyada içerik taşımaz (.bss, NOLOAD). */
  nobits: boolean;
}

export interface MemorySymbol {
  name: string;
  size: number;
  kind: 'kod' | 'veri';
}

export interface MemoryReport {
  elf: string;
  /** ARM, AArch64, RISC-V, Xtensa… */
  arch: string;
  linkerScript: string | null;
  /** Linker script MEMORY bölgeleri; yoksa boş. */
  regions: MemoryRegionUsage[];
  /** Linker script yoksa: görüntü (flash) ve RAM toplamları. */
  totals: { image: number; ram: number; imageDelta: number | null; ramDelta: number | null };
  sections: MemorySection[];
  top: MemorySymbol[];
}

export interface TestReport {
  framework: string;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  failures: { name: string; message: string }[];
}

export interface ToolchainEntry {
  id: string;
  path: string;
  version: string | null;
  /** ayar: config.json · paket: kurulumla gelen tools/ · PATH · bilinen: bilinen kurulum klasörleri (VS, STM32CubeCLT, Arm GNU…) */
  source: 'ayar' | 'paket' | 'PATH' | 'bilinen';
}

export interface ProjectSummary {
  root: string;
  buildSystems: string[];
  buildDirs: string[];
  compileCommands: string | null;
  compiler: string | null;
  mcu: string | null;
  cpu: string | null;
  rtos: string | null;
  sdk: string | null;
  linkerScripts: string[];
  elf: string | null;
  hasTests: boolean;
  files: { c: number; cpp: number; h: number; asm: number };
  hasYongaMd: boolean;
  /** YONGA.md "## Komutlar" bölümü. */
  commands: Record<string, string>;
}

/** `yonga ui` proje kartı: klasör incelemesi. */
export interface FolderInspection {
  project: ProjectSummary;
  /** C/C++ projesi (gömülü araçlar sunulur). */
  cpp: boolean;
  tools: ToolchainEntry[];
  /** Bulunamayan araç kimlikleri. */
  missing: string[];
  /** YONGA.md'de komut yoksa tahmin edilenler. */
  inferred: { derleme: string | null; test: string | null; why: string };
  linker: string | null;
}
