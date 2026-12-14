// simulate: firmware'i donanımsız (QEMU / Renode) çalıştırır. Asıl kullanım hedef komut kümesinde birim testi:
// Unity/GoogleTest çıktısı ayrıştırılır, semihosting SYS_EXIT çıkış kodu sonuçtur. Firmware'in semihosting ile
// ana makinede dosya açabilmesi nedeniyle her çalıştırma komut izninden geçer.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ProjectSummary, ToolDisplay } from '@yonga/protocol';
import {
  checkElfFits,
  detectProject,
  parseElf,
  parseLinkerMemory,
  pickLinkerScript,
  QEMU_MACHINES,
  qemuArgs,
  qemuMachineFor,
  renodeArgs,
  RENODE_DOWNLOAD_FAIL,
  renodeUartLine,
  runEmulator,
  simSucceeded,
  simWorkDir,
  splitCommand,
  STOP_TEXT,
  toolPath,
  uartLabel,
  UART_FILES,
  type SimResult,
} from '@yonga/embedded';
import { clip } from './text.ts';
import { envWith, gatedCommand, num, str, ToolInputError, type ToolContext, type ToolDef, type ToolOutcome } from './tools.ts';

const q = (s: string) => (/[\s"]/.test(s) ? `"${s}"` : s);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} sn`;

function regex(a: Record<string, unknown>, key: string): RegExp | null {
  const s = str(a, key);
  if (!s) return null;
  try {
    return new RegExp(s, 'm');
  } catch (err) {
    throw new ToolInputError(`${key} geçerli bir düzenli ifade değil: ${(err as Error).message}`);
  }
}

const renodeFlags = new Map<string, string>();

/** Renode 1.15'te --disable-xwt, --disable-gui oldu; yardım metninden hangisi varsa o kullanılır. */
function renodeHeadless(exe: string): Promise<string> {
  const cached = renodeFlags.get(exe);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve) => {
    execFile(exe, ['--help'], { timeout: 30_000, windowsHide: true, encoding: 'utf8' }, (_e, out, err) => {
      const flag = /--disable-gui/.test(`${out}${err}`) ? '--disable-gui' : '--disable-xwt';
      renodeFlags.set(exe, flag);
      resolve(flag);
    });
  });
}

interface Plan {
  emulator: 'qemu' | 'renode' | 'ozel';
  file: string;
  args: string[];
  shown: string;
  label: string;
  watch: { file: string; label: string }[];
  notes: string[];
}

function elfOf(ctx: ToolContext, p: ProjectSummary, arg: string | undefined): { abs: string; rel: string } {
  const rel = arg ?? p.commands.elf ?? p.elf;
  if (!rel) throw new ToolInputError('ELF dosyası bulunamadı. Önce build ile derleyin ya da elf parametresi / YONGA.md "elf:" satırı verin.');
  const abs = ctx.guard.resolve(rel);
  if (!existsSync(abs)) throw new ToolInputError(`ELF dosyası yok: ${ctx.guard.rel(abs)} (önce derleyin)`);
  return { abs, rel: ctx.guard.rel(abs) };
}

async function plan(ctx: ToolContext, p: ProjectSummary, a: Record<string, unknown>, elf: { abs: string; rel: string }, simDir: string): Promise<Plan> {
  const tools = ctx.embedded!.tools;
  const want = str(a, 'emulator') ?? 'otomatik';
  if (!['otomatik', 'qemu', 'renode'].includes(want)) throw new ToolInputError('emulator: otomatik, qemu ya da renode');

  // 1. YONGA.md'deki özel komut ({elf} yer tutucusu). Kabuksuz çalışır: süre dolunca emülatör doğrudan kapatılır.
  const custom = p.commands.simulasyon;
  if (custom && want === 'otomatik' && !str(a, 'machine')) {
    const argv = splitCommand(custom.replace(/\{elf\}/g, q(elf.abs)));
    if (!argv.length) throw new ToolInputError('YONGA.md "simulasyon:" komutu boş.');
    const exe = argv[0]!;
    const known = tools.find((t) => t.id === path.basename(exe).replace(/\.exe$/i, '').toLowerCase());
    return {
      emulator: 'ozel',
      file: known && !path.isAbsolute(exe) ? known.path : exe,
      args: argv.slice(1),
      shown: argv.map(q).join(' '),
      label: path.basename(exe).replace(/\.exe$/i, ''),
      watch: [],
      notes: [`YONGA.md "simulasyon:" komutu kullanıldı (kabuksuz çalışır; yönlendirme ve && desteklenmez).`],
    };
  }

  // 2. Renode (betikle)
  const script = p.commands['renode-betik'];
  if (want === 'renode' || (want === 'otomatik' && script)) {
    const exe = toolPath(tools, 'renode');
    if (!exe) throw new ToolInputError('Renode bulunamadı. Kurun ya da config.json "araclar": { "renode": "<tam yol>" } ile yolunu verin.');
    if (!script) {
      throw new ToolInputError(
        'Renode için betik gerekli: YONGA.md "## Komutlar" bölümüne "- renode-betik: sim/kart.resc" ekleyin. Betik makineyi kurar, ELF\'i "sysbus LoadELF $bin" ile yükler ve UART için "showAnalyzer sysbus.usart2" içerir.',
      );
    }
    const scriptAbs = ctx.guard.resolve(script);
    if (!existsSync(scriptAbs)) throw new ToolInputError(`Renode betiği yok: ${script}`);
    const args = renodeArgs({ script: scriptAbs, elf: elf.abs, headlessFlag: await renodeHeadless(exe) });
    return { emulator: 'renode', file: exe, args, shown: `renode ${args.map(q).join(' ')}`, label: 'renode', watch: [], notes: [] };
  }

  // 3. QEMU
  const exe = toolPath(tools, 'qemu-system-arm');
  if (!exe) throw new ToolInputError('qemu-system-arm bulunamadı. QEMU\'yu kurun ya da config.json "araclar": { "qemu-system-arm": "<tam yol>" } ile yolunu verin.');
  const ldRel = pickLinkerScript(p);
  const regions = ldRel && existsSync(ctx.guard.resolve(ldRel)) ? parseLinkerMemory(readFileSync(ctx.guard.resolve(ldRel), 'utf8')) : [];
  const chosen = str(a, 'machine') ?? p.commands['qemu-makine'] ?? null;
  const auto = chosen ? null : qemuMachineFor(p, regions);
  const machine = chosen ?? auto?.machine;
  if (!machine) {
    throw new ToolInputError(
      `Bu proje için QEMU makinesi seçilemedi (MCU: ${p.mcu ?? 'bilinmiyor'}, çekirdek: ${p.cpu ?? 'bilinmiyor'}). machine parametresi ya da YONGA.md "qemu-makine:" satırı verin. ` +
        `Bilinenler: ${Object.values(QEMU_MACHINES).map((m) => `${m.name} (${m.soc}, ${m.core})`).join('; ')}. ` +
        'ELF\'in yükleme adresleri makinenin belleğiyle uyuşmalı (STM32 kartları 0x08000000, MPS2 kartları 0x00000000).',
    );
  }
  const notes: string[] = [];
  if (auto) notes.push(`Makine: ${auto.why}.`);
  const info = QEMU_MACHINES[machine];
  if (info) {
    let parsed;
    try {
      parsed = parseElf(readFileSync(elf.abs));
    } catch (err) {
      throw new ToolInputError(`${elf.rel} okunamadı: ${(err as Error).message}`);
    }
    if (parsed.machine !== 'ARM') throw new ToolInputError(`${elf.rel} bir ${parsed.machine} ELF'i; qemu-system-arm yalnızca ARM çalıştırır.`);
    const problems = checkElfFits(parsed, info);
    if (problems.length) {
      throw new ToolInputError(`${elf.rel} ${machine} makinesinde çalışamaz:\n- ${problems.join('\n- ')}\nBellek haritası uyan bir makine seçin ya da testleri o kartın linker script'iyle derleyin.`);
    }
    if (info.note) notes.push(info.note);
  }
  const args = qemuArgs({ machine, elf: elf.abs });
  const watch = [
    ...Array.from({ length: UART_FILES }, (_, i) => ({ file: `uart${i}.txt`, label: uartLabel(machine, i) })),
    { file: 'semihosting.txt', label: 'semihosting' },
  ];
  return {
    emulator: 'qemu',
    file: exe,
    args,
    shown: `qemu-system-arm -M ${machine} -kernel ${q(elf.rel)} -semihosting (seri portlar ve semihosting ${ctx.guard.rel(simDir)}/ altına)`,
    label: 'qemu',
    watch,
    notes,
  };
}

function report(r: SimResult, head: string, notes: string[]): string {
  const lines = [head];
  if (r.tests) lines.push(`Testler: ${r.tests.passed} geçti, ${r.tests.failed} başarısız, ${r.tests.skipped} atlandı (toplam ${r.tests.total}, ${r.tests.framework})`);
  if (r.tests?.failures.length) lines.push(`Başarısız:\n${r.tests.failures.map((f) => `- ${f.name}${f.message ? `: ${f.message}` : ''}`).join('\n')}`);
  if (r.matched) lines.push(`Durma nedeni: ${STOP_TEXT[r.stoppedBy]} — ${r.matched}`);
  if (notes.length) lines.push(`[not: ${notes.join(' ')}]`);
  for (const c of r.channels) {
    const t = c.text.trimEnd();
    lines.push(`\n[${c.label}]\n${t.length > 8000 ? `…${t.slice(-8000)}` : t}`);
  }
  if (!r.channels.length) lines.push('\n[çıktı yok]');
  return lines.join('\n');
}

export const simTool: ToolDef = {
  readonly: false,
  requires: 'sim',
  spec: {
    type: 'function',
    function: {
      name: 'simulate',
      description:
        "Firmware'i donanım olmadan QEMU ya da Renode'da çalıştırır; UART ve semihosting çıktısını döndürür. Asıl kullanım hedef işlemcide birim testi: Unity/GoogleTest çıktısı ayrıştırılır, semihosting SYS_EXIT çıkış kodu sonuçtur. " +
        'Sürekli dönen firmware için expect ile beklenen çıktıyı ver (görülünce durur), yoksa süre dolunca durur. HardFault ve QEMU ölümcül hataları her zaman başarısızlıktır. ' +
        "QEMU'nun STM32 çevre birimi desteği sınırlıdır (USART ve zamanlayıcı var; GPIO, DMA, I2C ve saat kurulumu yok): çıktı yoksa HAL'in saat kurulumunda takılmış olabilir. Çevre birimi davranışı için Renode betiği (YONGA.md \"renode-betik:\") gerekir. Önce build ile derle.",
      parameters: {
        type: 'object',
        properties: {
          elf: { type: 'string', description: 'Varsayılan: YONGA.md "elf:" ya da en yeni .elf' },
          emulator: { type: 'string', enum: ['otomatik', 'qemu', 'renode'] },
          machine: { type: 'string', description: 'QEMU makinesi (netduinoplus2, stm32vldiscovery, b-l475e-iot01a, mps2-an386…)' },
          expect: { type: 'string', description: 'Görülünce başarıyla durulacak çıktı (düzenli ifade), ör. "SELFTEST OK"' },
          fail: { type: 'string', description: 'Görülünce başarısız sayılacak çıktı (düzenli ifade), ör. "ASSERT|PANIC"' },
          timeout_sec: { type: 'integer', description: 'Varsayılan 20 (Renode 60), en çok 600' },
        },
      },
    },
  },
  title: (a) => `Simülasyon${a.machine ? ` (${String(a.machine)})` : a.emulator && a.emulator !== 'otomatik' ? ` (${String(a.emulator)})` : ''}`,
  async run(a, ctx) {
    const p = detectProject(ctx.guard.root);
    const elf = elfOf(ctx, p, str(a, 'elf'));
    const expect = regex(a, 'expect');
    const fail = regex(a, 'fail');
    const simDir = simWorkDir(ctx.guard.root);
    const pl = await plan(ctx, p, a, elf, simDir);
    // Renode'un .NET açılışı ve platform yüklemesi birkaç saniye sürer.
    const timeout = Math.min(Math.max(1, num(a, 'timeout_sec') ?? (pl.emulator === 'renode' ? 60 : 20)), 600);

    const g = await gatedCommand(ctx, pl.shown, 'Simülasyon');
    if (!('ok' in g && g.ok === true)) return g as ToolOutcome;

    const r = await runEmulator({
      file: pl.file,
      args: pl.args,
      cwd: simDir,
      timeoutSec: timeout,
      signal: ctx.signal,
      expect,
      fail,
      watch: pl.watch,
      processLabel: pl.label,
      lineDemux: pl.emulator === 'renode' ? renodeUartLine : undefined,
      env: envWith(ctx.extraPath),
    });
    ctx.onCommand({ command: pl.shown, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.stoppedBy === 'zaman-asimi' });
    // Firmware çıktısı QEMU'da seri port / semihosting dosyalarından, Renode'da günlükten ayrılan UART satırlarından
    // gelir; emülatörün kendi günlüğü sayılmaz. Özel komutta ayrım yapılamaz.
    const silent = pl.emulator === 'ozel' ? !r.channels.length : !r.channels.some((c) => c.label !== pl.label);
    // Süre dolması sürekli dönen firmware'de olağandır, ama hiç çıktı yoksa çalıştığı söylenemez.
    const ok = simSucceeded(r, !!expect) && !(r.stoppedBy === 'zaman-asimi' && silent);
    const notes = [...pl.notes];
    if (r.stoppedBy === 'zaman-asimi' && expect) notes.push(`Beklenen çıktı ${timeout} sn içinde görülmedi.`);
    if (r.stoppedBy === 'zaman-asimi' && silent) {
      notes.push(
        pl.emulator === 'qemu'
          ? "Firmware hiçbir şey yazmadı: saat kurulumunda (RCC hazır bayrağı) ya da desteklenmeyen bir çevre biriminde bekliyor olabilir. Testleri semihosting ile yazdırın (ör. Unity'de putchar → semihosting) ya da Renode kullanın."
          : pl.emulator === 'renode'
            ? 'Firmware hiçbir UART çıktısı vermedi. Betikte UART çözümleyicisi açık mı (showAnalyzer sysbus.usart2)?'
            : 'Emülatör hiçbir çıktı vermedi.',
      );
    }
    if (pl.emulator === 'renode') {
      const dl = RENODE_DOWNLOAD_FAIL.exec(r.channels.find((c) => c.label === pl.label)?.text ?? '');
      if (dl) {
        notes.push(
          `Renode platform dosyasındaki ${dl[1]} adresini indiremedi (çevrimdışı makinede olağan); her çalıştırma bu yüzden yaklaşık 40 sn bekler. İnterneti olan bir makinede aynı betiği bir kez çalıştırıp %APPDATA%\\renode\\ altındaki cached_binaries klasörünü ve binaries_index dosyasını bu makinedeki aynı yere kopyalayın.`,
        );
      }
    }
    const how = `${STOP_TEXT[r.stoppedBy]}${r.stoppedBy === 'cikis' ? ` (çıkış ${r.exitCode ?? '—'})` : r.stoppedBy === 'zaman-asimi' ? ` (${timeout} sn)` : ''}`;
    const head = `Simülasyon ${ok ? 'BAŞARILI' : 'BAŞARISIZ'} · ${pl.emulator === 'ozel' ? pl.label : pl.emulator} · ${elf.rel} · ${secs(r.durationMs)} · ${how}`;
    const output = r.channels.map((c) => `[${c.label}]\n${c.text.trimEnd()}`).join('\n\n');
    const display: ToolDisplay = {
      kind: 'check',
      what: 'simulasyon',
      command: pl.shown,
      exitCode: r.exitCode,
      ok,
      timedOut: r.stoppedBy === 'zaman-asimi',
      durationMs: r.durationMs,
      errors: r.tests ? r.tests.failed : ok ? 0 : 1,
      warnings: 0,
      diagnostics: [],
      memory: null,
      tests: r.tests,
      output: clip(output, 20_000),
    };
    return { ok, output: clip(report(r, head, notes), 40_000), display };
  },
};
