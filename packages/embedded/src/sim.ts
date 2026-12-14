// Donanımsız çalıştırma: QEMU ve Renode. Asıl kullanım hedef komut kümesinde birim testi (Unity vb.):
// testler semihosting ya da UART ile yazar, semihosting SYS_EXIT ile çıkış kodu döner. Sürekli dönen
// firmware'de beklenen/hata desenleri ve zaman aşımı ile durdurulur.
//
// QEMU'nun STM32 desteği sınırlıdır (USART, zamanlayıcı, EXTI, SYSCFG; F4'te GPIO/DMA/I2C yok, RCC yalnızca
// açma/sıfırlama). HAL'in saat kurulumunda hazır bayrağı bekleyen kod takılabilir; çevre birimi davranışı için
// Renode (betikle) daha uygundur.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readSync, closeSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ProjectSummary, TestReport } from '@yonga/protocol';
import type { ElfInfo } from './elf.ts';
import type { LinkerRegion } from './memory.ts';
import { parseTestOutput } from './tests.ts';

// ------------------------------------------------------------------ QEMU makineleri

export interface QemuMachine {
  name: string;
  soc: string;
  core: string;
  /** Yükleme bölgeleri (ELF LOAD segmentleri bunlara sığmalı). */
  memory: { name: string; origin: number; size: number }[];
  note?: string;
}

const KB = 1024;
const MB = 1024 * KB;

export const QEMU_MACHINES: Record<string, QemuMachine> = {
  netduinoplus2: {
    name: 'netduinoplus2',
    soc: 'STM32F405RG',
    core: 'cortex-m4',
    memory: [
      { name: 'FLASH', origin: 0x08000000, size: 1 * MB },
      { name: 'SRAM', origin: 0x20000000, size: 128 * KB },
      { name: 'CCM', origin: 0x10000000, size: 64 * KB },
    ],
    note: 'STM32F405/F407/F415/F417 aynı bellek haritasını paylaşır.',
  },
  'olimex-stm32-h405': {
    name: 'olimex-stm32-h405',
    soc: 'STM32F405RG',
    core: 'cortex-m4',
    memory: [
      { name: 'FLASH', origin: 0x08000000, size: 1 * MB },
      { name: 'SRAM', origin: 0x20000000, size: 128 * KB },
      { name: 'CCM', origin: 0x10000000, size: 64 * KB },
    ],
  },
  netduino2: {
    name: 'netduino2',
    soc: 'STM32F205RF',
    core: 'cortex-m3',
    memory: [
      { name: 'FLASH', origin: 0x08000000, size: 1 * MB },
      { name: 'SRAM', origin: 0x20000000, size: 128 * KB },
    ],
  },
  stm32vldiscovery: {
    name: 'stm32vldiscovery',
    soc: 'STM32F100RB',
    core: 'cortex-m3',
    memory: [
      { name: 'FLASH', origin: 0x08000000, size: 128 * KB },
      { name: 'SRAM', origin: 0x20000000, size: 8 * KB },
    ],
    note: 'STM32F100: 8 KB RAM. STM32F103 için yazılmış firmware RAM taşmasıyla çökebilir.',
  },
  'b-l475e-iot01a': {
    name: 'b-l475e-iot01a',
    soc: 'STM32L475VG',
    core: 'cortex-m4',
    memory: [
      { name: 'FLASH', origin: 0x08000000, size: 1 * MB },
      { name: 'SRAM1', origin: 0x20000000, size: 96 * KB },
      { name: 'SRAM2', origin: 0x10000000, size: 32 * KB },
    ],
  },
  'mps2-an385': { name: 'mps2-an385', soc: 'ARM MPS2 AN385', core: 'cortex-m3', memory: mps2Memory() },
  'mps2-an386': { name: 'mps2-an386', soc: 'ARM MPS2 AN386', core: 'cortex-m4', memory: mps2Memory() },
  'mps2-an500': { name: 'mps2-an500', soc: 'ARM MPS2 AN500', core: 'cortex-m7', memory: mps2Memory() },
  'mps2-an505': { name: 'mps2-an505', soc: 'ARM MPS2 AN505', core: 'cortex-m33', memory: [] },
  'mps3-an547': { name: 'mps3-an547', soc: 'ARM MPS3 AN547', core: 'cortex-m55', memory: [] },
};

function mps2Memory() {
  return [
    { name: 'SSRAM1 (kod)', origin: 0x00000000, size: 4 * MB },
    { name: 'SSRAM2/3', origin: 0x20000000, size: 4 * MB },
  ];
}

/**
 * Projeye uygun QEMU makinesi: STM32 ailesinden (bellek haritası aynı olan kart), değilse çekirdek ve
 * linker script'te kodun 0x0'dan başlamasına göre MPS2 kartları. Bulunamazsa null.
 */
export function qemuMachineFor(p: ProjectSummary, regions: LinkerRegion[]): { machine: string; why: string } | null {
  const mcu = (p.mcu ?? '').toUpperCase();
  if (/^STM32F4[01][57]/.test(mcu)) return { machine: 'netduinoplus2', why: `${p.mcu} → STM32F405 kartı (aynı bellek haritası)` };
  if (/^STM32F2/.test(mcu)) return { machine: 'netduino2', why: `${p.mcu} → STM32F205 kartı` };
  if (/^STM32F10[0-3]/.test(mcu)) return { machine: 'stm32vldiscovery', why: `${p.mcu} → STM32F100 kartı (8 KB RAM)` };
  if (/^STM32L4[78]/.test(mcu)) return { machine: 'b-l475e-iot01a', why: `${p.mcu} → STM32L475 kartı` };
  const codeAtZero = regions.some((r) => r.origin === 0 && /flash|rom|code|text|itcm/i.test(r.name));
  if (codeAtZero || !regions.length) {
    const byCore: Record<string, string> = { 'cortex-m3': 'mps2-an385', 'cortex-m4': 'mps2-an386', 'cortex-m7': 'mps2-an500', 'cortex-m33': 'mps2-an505', 'cortex-m55': 'mps3-an547' };
    const m = p.cpu ? byCore[p.cpu.toLowerCase()] : undefined;
    if (m && codeAtZero) return { machine: m, why: `${p.cpu}, kod 0x0'da → ${m}` };
  }
  return null;
}

/** ELF'in yüklenen segmentleri makinenin belleğine sığıyor mu? Sığmayanlar için açıklama. */
export function checkElfFits(elf: ElfInfo, machine: QemuMachine): string[] {
  if (!machine.memory.length) return [];
  const problems: string[] = [];
  for (const s of elf.segments) {
    if (s.type !== 1 || (!s.filesz && !s.memsz)) continue;
    for (const [addr, size, what] of [
      [s.paddr, s.filesz, 'yükleme (LMA)'],
      [s.vaddr, s.memsz, 'çalışma (VMA)'],
    ] as const) {
      if (!size) continue;
      const ok = machine.memory.some((m) => addr >= m.origin && addr + size <= m.origin + m.size);
      if (!ok) {
        const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(8, '0')}`;
        problems.push(`${what} ${hex(addr)}–${hex(addr + size)} (${size} B) ${machine.name} belleğine sığmıyor (${machine.memory.map((m) => `${m.name} ${hex(m.origin)}+${m.size / KB} KB`).join(', ')})`);
      }
    }
  }
  return problems;
}

export const UART_FILES = 6;

/**
 * QEMU argümanları. Seri portların her biri ayrı dosyaya (USART1…6 / UART0…5 sırasıyla), semihosting konsolu
 * ayrı dosyaya yazılır; stdout/stderr yalnızca QEMU'nun kendi iletileri içindir. Dosya yolları çalışma klasörüne
 * (simDir) göredir: QEMU seçenek sözdizimi virgül içeren yolları bölmesin diye.
 */
export function qemuArgs(o: { machine: string; elf: string; cpu?: string | null }): string[] {
  const args = ['-M', o.machine, '-kernel', o.elf, '-display', 'none', '-monitor', 'none', '-no-reboot'];
  for (let i = 0; i < UART_FILES; i++) args.push('-serial', `file:uart${i}.txt`);
  args.push('-chardev', 'file,id=semi,path=semihosting.txt', '-semihosting-config', 'enable=on,target=native,chardev=semi');
  return args;
}

export function uartLabel(machine: string, i: number): string {
  return machine.startsWith('mps') ? `UART${i}` : i === 3 || i === 4 ? `UART${i + 1}` : `USART${i + 1}`;
}

// ------------------------------------------------------------------ Renode

/** Renode headless bayrağı sürüme göre değişti (--disable-xwt → --disable-gui); yardım metninden seçilir. */
export function renodeArgs(o: { script: string; elf: string; headlessFlag: string }): string[] {
  const esc = (p: string) => p.replace(/\\/g, '/');
  return ['--console', o.headlessFlag, '--plain', '-e', `$bin=@${esc(o.elf)}; $elf=@${esc(o.elf)}; include @${esc(o.script)}; start`];
}

/**
 * Renode'un UART çözümleyicisi (showAnalyzer) başsız modda her satırı günlüğe yazar:
 *   [23:29:19.4264] [INFO] usart2: [host:  88.73ms (+0.91ms)|virt: 0s (+0s)] SELFTEST OK
 * Bu satırlar ayrı bir kanala (USART2) önekleri atılarak aktarılır; böylece Unity/GoogleTest özeti ve beklenen
 * çıktı satır başına bağlı desenlerle de bulunur. Diğer satırlar Renode günlüğünde kalır.
 */
export function renodeUartLine(line: string): { label: string; text: string } | null {
  const m = /^(?:\([\w-]+\)\s*)?(?:\[[\d:.]+\]\s*)?\[(?:INFO|NOISY|DEBUG)\]\s*(?:[\w-]+\/)?([\w.-]+):\s*\[host:[^\]]*\]\s?(.*)$/.exec(line);
  if (!m) return null;
  return { label: m[1]!.replace(/^sysbus\./, '').toUpperCase(), text: m[2]! };
}

/** Renode'un platform dosyalarındaki SVD gibi uzak dosyaları indirememesi (çevrimdışı makinede olağan). */
export const RENODE_DOWNLOAD_FAIL = /Failed to download from ([^\s,]+)/;

// ------------------------------------------------------------------ çalıştırma

export type StopReason = 'cikis' | 'beklenen' | 'hata-deseni' | 'test-sonu' | 'zaman-asimi' | 'iptal' | 'baslamadi';

export interface SimChannel {
  label: string;
  text: string;
}

export interface SimResult {
  exitCode: number | null;
  stoppedBy: StopReason;
  /** Durmaya yol açan satır (beklenen / hata deseni). */
  matched: string | null;
  durationMs: number;
  channels: SimChannel[];
  tests: TestReport | null;
}

export interface SimRunOptions {
  file: string;
  args: string[];
  cwd: string;
  timeoutSec: number;
  signal: AbortSignal;
  expect?: RegExp | null;
  fail?: RegExp | null;
  /** cwd'ye göre izlenecek dosyalar (seri port, semihosting) ve etiketleri. */
  watch?: { file: string; label: string }[];
  /** Ana süreç çıktısının etiketi. */
  processLabel: string;
  /** Süreç çıktısındaki bazı satırları ayrı kanallara ayırır (Renode UART satırları). */
  lineDemux?: (line: string) => { label: string; text: string } | null;
  env?: NodeJS.ProcessEnv;
}

/** Varsayılan hata deseni: QEMU'nun ölümcül hatası, HardFault iletileri, Unity'nin başarısız özeti ayrıca ele alınır. */
export const DEFAULT_FAIL = /qemu(-system-\w+)?: fatal:|Lockup: can't escalate|\bHard ?Fault\b/i;
const UNITY_SUMMARY = /^\s*\d+\s+Tests\s+\d+\s+Failures\s+\d+\s+Ignored\s*\r?\n\s*(OK|FAIL)\b/m;
const GTEST_SUMMARY = /^\[\s*(PASSED|FAILED)\s*\]\s+\d+\s+tests?/m;
const MAX_CHANNEL = 200_000;

/** Dosyanın yeni eklenen kısmını okur. */
class Tail {
  pos = 0;
  text = '';
  readonly abs: string;
  readonly label: string;
  constructor(abs: string, label: string) {
    this.abs = abs;
    this.label = label;
  }
  poll(): string {
    let size = 0;
    try {
      size = statSync(this.abs).size;
    } catch {
      return '';
    }
    if (size <= this.pos) return '';
    const fd = openSync(this.abs, 'r');
    try {
      const len = Math.min(size - this.pos, 1 * MB);
      const buf = Buffer.alloc(len);
      const n = readSync(fd, buf, 0, len, this.pos);
      this.pos += n;
      const s = buf.subarray(0, n).toString('utf8');
      if (this.text.length < MAX_CHANNEL) this.text += s;
      return s;
    } finally {
      closeSync(fd);
    }
  }
}

/** Satır sonlarını ve terminal denetim kodlarını temizler. */
export function cleanOutput(s: string): string {
  return s
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
}

export function runEmulator(o: SimRunOptions): Promise<SimResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    mkdirSync(o.cwd, { recursive: true });
    const tails = (o.watch ?? []).map((w) => {
      const abs = path.join(o.cwd, w.file);
      rmSync(abs, { force: true });
      return new Tail(abs, w.label);
    });
    const proc: SimChannel = { label: o.processLabel, text: '' };
    let stopped: StopReason | null = null;
    let matched: string | null = null;
    let finished = false;
    // Desenler tüm kanalların birleşiminde aranır (satır bölünmesine karşı her kanalın sonu tutulur).
    const recent = new Map<string, string>();

    // stdin açık bir boru olarak kalır, hiç yazılmaz: Renode'un konsol monitörü stdin'de EOF görünce kapanır
    // (firmware birkaç saniye sonra kesilirdi). Süreç her durumda kill() ile sonlandırılır.
    const child = spawn(o.file, o.args, { cwd: o.cwd, env: o.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    child.stdin.on('error', () => {
      /* süreç kapanırken boru kırılabilir */
    });

    const stop = (why: StopReason, line: string | null = null) => {
      if (stopped) return;
      stopped = why;
      matched = line;
      try {
        child.kill();
      } catch {
        /* zaten kapalı */
      }
    };

    const check = (label: string, chunk: string) => {
      if (!chunk || stopped) return;
      const text = cleanOutput((recent.get(label) ?? '') + chunk);
      recent.set(label, text.slice(-4000));
      const lineOf = (idx: number) => {
        const s = text.lastIndexOf('\n', idx) + 1;
        const e = text.indexOf('\n', idx);
        return text.slice(s, e < 0 ? undefined : e).trim();
      };
      const f = DEFAULT_FAIL.exec(text) ?? o.fail?.exec(text);
      if (f) return stop('hata-deseni', `${label}: ${lineOf(f.index)}`);
      if (o.expect) {
        const m = o.expect.exec(text);
        if (m) return stop('beklenen', `${label}: ${lineOf(m.index)}`);
      }
      const u = UNITY_SUMMARY.exec(text) ?? GTEST_SUMMARY.exec(text);
      if (u) return stop('test-sonu', `${label}: ${lineOf(u.index)}`);
    };

    // Süreç çıktısı: lineDemux varsa satır satır ayrılır (yarım satır bir sonraki parçayı bekler).
    const split = new Map<string, SimChannel>();
    let partial = '';
    const toProc = (s: string) => {
      if (proc.text.length < MAX_CHANNEL) proc.text += s;
      check(proc.label, s);
    };
    const feed = (s: string, flush = false) => {
      if (!o.lineDemux) return toProc(s);
      const lines = (partial + s).split('\n');
      partial = flush ? '' : lines.pop()!;
      for (const raw of lines) {
        const line = raw.replace(/\r$/, '');
        const hit = o.lineDemux(cleanOutput(line));
        if (!hit) {
          toProc(`${line}\n`);
          continue;
        }
        let ch = split.get(hit.label);
        if (!ch) split.set(hit.label, (ch = { label: hit.label, text: '' }));
        if (ch.text.length < MAX_CHANNEL) ch.text += `${hit.text}\n`;
        check(hit.label, `${hit.text}\n`);
      }
    };
    child.stdout.on('data', (c: Buffer) => feed(c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => feed(c.toString('utf8')));

    const poller = setInterval(() => {
      for (const t of tails) check(t.label, t.poll());
    }, 150);
    const timer = setTimeout(() => stop('zaman-asimi'), Math.max(1, o.timeoutSec) * 1000);
    const onAbort = () => stop('iptal');
    o.signal.addEventListener('abort', onAbort, { once: true });

    const finish = (code: number | null, startError?: string) => {
      if (finished) return;
      finished = true;
      clearInterval(poller);
      clearTimeout(timer);
      o.signal.removeEventListener('abort', onAbort);
      // Süreç kapandıktan sonra dosyalara son yazılanlar da okunsun.
      for (const t of tails) check(t.label, t.poll());
      if (partial) feed('', true);
      if (startError) proc.text += `${startError}\n`;
      const channels = [
        ...tails.map((t) => ({ label: t.label, text: cleanOutput(t.text) })),
        ...[...split.values()].map((c) => ({ label: c.label, text: cleanOutput(c.text) })),
        { label: proc.label, text: cleanOutput(proc.text) },
      ].filter((c) => c.text.trim());
      const all = channels.map((c) => c.text).join('\n');
      resolve({
        exitCode: code,
        stoppedBy: startError ? 'baslamadi' : (stopped ?? 'cikis'),
        matched,
        durationMs: Date.now() - started,
        channels,
        tests: parseTestOutput(all),
      });
    };
    child.on('error', (err) => finish(null, `başlatılamadı: ${err.message}`));
    child.on('close', (code) => finish(stopped ? null : code));
  });
}

/** Simülasyonun başarısı: hata deseni yok; çıkış kodu 0 ya da beklenen çıktı ya da (beklenti yoksa) çalışmaya devam. */
export function simSucceeded(r: SimResult, expectGiven: boolean): boolean {
  if (r.stoppedBy === 'hata-deseni' || r.stoppedBy === 'baslamadi' || r.stoppedBy === 'iptal') return false;
  if (r.tests && r.tests.total > 0) return r.tests.failed === 0 && (r.stoppedBy !== 'cikis' || r.exitCode === 0);
  switch (r.stoppedBy) {
    case 'beklenen':
    case 'test-sonu':
      return true;
    case 'cikis':
      return r.exitCode === 0;
    case 'zaman-asimi':
      // Sürekli dönen firmware'de süre dolması olağandır; beklenen çıktı istendiyse görülmemiş demektir.
      return !expectGiven;
  }
}

export const STOP_TEXT: Record<StopReason, string> = {
  cikis: 'program sonlandı',
  beklenen: 'beklenen çıktı görüldü',
  'hata-deseni': 'hata çıktısı görüldü',
  'test-sonu': 'test özeti görüldü',
  'zaman-asimi': 'süre doldu',
  iptal: 'durduruldu',
  baslamadi: 'emülatör başlatılamadı',
};

export function simWorkDir(root: string): string {
  const d = path.join(root, '.yonga', 'sim');
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
  return d;
}
