// Gömülü C/C++ araçları: derleme (yapılandırılmış hata listesi + flash/RAM), statik analiz (cppcheck, clang-tidy),
// birim testleri ve ELF bellek raporu. Harici araçlar oturum başında keşfedilir (EmbeddedEnv); PATH'te olmasalar da çalışır.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Diagnostic, MemoryReport, ProjectSummary, TestReport, ToolDisplay } from '@yonga/protocol';
import {
  annotateMisra,
  buildMemoryReport,
  cdbFiles,
  describeRuleSet,
  loadMisraRuleTexts,
  misraSummary,
  type MisraRuleSet,
  countDiagnostics,
  detectProject,
  formatDiagnostics,
  formatMemoryReport,
  inferCommands,
  parseDiagnostics,
  parseElf,
  parseLinkerMemory,
  parseTestOutput,
  pickLinkerScript,
  prepareTidyDb,
  toolPath,
  usageSnapshot,
  type PreviousUsage,
} from '@yonga/embedded';
import { navTool } from './nav-tool.ts';
import { simTool } from './sim-tool.ts';
import { clip, decodeText } from './text.ts';
import { bool, gatedCommand, num, runProcess, runShell, short, str, ToolInputError, type ShellResult, type ToolContext, type ToolDef, type ToolOutcome } from './tools.ts';

const C_EXT = /\.(c|cc|cpp|cxx|c\+\+)$/i;
const SRC_EXT = /\.(c|cc|cpp|cxx|h|hh|hpp|hxx)$/i;
const VENDOR = /(^|\/)(Drivers|Middlewares|third[_-]?party|vendor|external|extern|lib|libs|sdk|CMSIS)\//i;

function project(ctx: ToolContext): ProjectSummary {
  return detectProject(ctx.guard.root);
}

// ---------------------------------------------------------------- bellek tabanı (.yonga/bellek.json)

interface Baseline {
  mtime: number;
  snap: PreviousUsage;
  prev: PreviousUsage | null;
}

function baselineFile(root: string): string {
  return path.join(root, '.yonga', 'bellek.json');
}

/** ELF değiştiyse önceki ölçüm "önceki" olur; fark hep son iki farklı ELF arasındadır. */
function rotateBaseline(root: string, elfRel: string, mtime: number, report: MemoryReport): MemoryReport {
  const file = baselineFile(root);
  let all: Record<string, Baseline> = {};
  try {
    all = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Baseline>;
  } catch {
    /* ilk ölçüm */
  }
  const cur = all[elfRel];
  const prev = cur ? (cur.mtime === mtime ? cur.prev : cur.snap) : null;
  all[elfRel] = { mtime, snap: usageSnapshot(report), prev };
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(all, null, 1));
  } catch {
    /* yazılamazsa fark gösterilmez */
  }
  return prev ? withDelta(report, prev) : report;
}

function withDelta(r: MemoryReport, prev: PreviousUsage): MemoryReport {
  return {
    ...r,
    regions: r.regions.map((g) => ({ ...g, delta: prev.regions?.[g.name] !== undefined ? g.used - prev.regions[g.name]! : null })),
    totals: {
      ...r.totals,
      imageDelta: prev.image !== undefined ? r.totals.image - prev.image : null,
      ramDelta: prev.ram !== undefined ? r.totals.ram - prev.ram : null,
    },
  };
}

function memoryReport(ctx: ToolContext, p: ProjectSummary, elfArg?: string, linkerArg?: string): { report: MemoryReport } | { error: string } {
  const elfRel = elfArg ?? p.commands.elf ?? p.elf;
  if (!elfRel) return { error: 'ELF dosyası bulunamadı. YONGA.md "Komutlar" bölümüne "elf: build/firmware.elf" ekleyin ya da elf parametresi verin.' };
  const elfAbs = ctx.guard.resolve(elfRel);
  if (!existsSync(elfAbs)) return { error: `ELF dosyası yok: ${ctx.guard.rel(elfAbs)} (önce derleyin)` };
  let elf;
  try {
    elf = parseElf(readFileSync(elfAbs));
  } catch (err) {
    return { error: `${ctx.guard.rel(elfAbs)} okunamadı: ${(err as Error).message}` };
  }
  const ldRel = linkerArg ?? pickLinkerScript(p);
  let regions: ReturnType<typeof parseLinkerMemory> = [];
  if (ldRel) {
    const ldAbs = ctx.guard.resolve(ldRel);
    if (existsSync(ldAbs)) regions = parseLinkerMemory(readFileSync(ldAbs, 'utf8'));
  }
  const rel = ctx.guard.rel(elfAbs);
  const raw = buildMemoryReport(elf, rel, regions, regions.length && ldRel ? ldRel : null, null);
  return { report: rotateBaseline(ctx.guard.root, rel, statSync(elfAbs).mtimeMs, raw) };
}

// ---------------------------------------------------------------- yardımcılar

/** İlk birkaç hatanın kaynak satırı (modelin dosyayı açmadan durumu görmesi için). */
function withContext(ctx: ToolContext, ds: Diagnostic[], max = 4): string {
  const out: string[] = [];
  for (const d of ds.filter((x) => x.severity === 'hata' && x.file && x.line).slice(0, max)) {
    try {
      const abs = ctx.guard.resolve(d.file!);
      if (!ctx.guard.isInside(abs) || !existsSync(abs) || statSync(abs).size > 2_000_000) continue;
      const tf = decodeText(readFileSync(abs));
      if (!tf) continue;
      const lines = tf.text.split('\n');
      const from = Math.max(1, d.line! - 1);
      const to = Math.min(lines.length, d.line! + 1);
      const snippet = [];
      for (let n = from; n <= to; n++) snippet.push(`${n === d.line ? '>' : ' '}${String(n).padStart(5)}\t${lines[n - 1]}`);
      out.push(`${d.file}:${d.line}\n${snippet.join('\n')}`);
    } catch {
      /* okunamadı */
    }
  }
  return out.length ? `\n\nHata satırları:\n${out.join('\n\n')}` : '';
}

const gated = gatedCommand;

function display(
  what: 'derleme' | 'analiz' | 'test' | 'bellek',
  command: string | null,
  r: ShellResult | null,
  ok: boolean,
  ds: Diagnostic[],
  memory: MemoryReport | null,
  tests: TestReport | null,
): ToolDisplay {
  const c = countDiagnostics(ds);
  return {
    kind: 'check',
    what,
    command,
    exitCode: r?.exitCode ?? null,
    ok,
    timedOut: r?.timedOut ?? false,
    durationMs: r?.durationMs ?? 0,
    errors: c.errors,
    warnings: c.warnings,
    diagnostics: ds.slice(0, 300),
    memory,
    tests,
    output: r ? clip(r.output.trimEnd(), 20_000) : '',
  };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} sn`;
const tail = (s: string, n: number) => (s.length > n ? `…${s.slice(-n)}` : s);

// ---------------------------------------------------------------- derleme

const buildTool: ToolDef = {
  readonly: false,
  requires: 'cpp',
  spec: {
    type: 'function',
    function: {
      name: 'build',
      description:
        'Projeyi derler (YONGA.md "derleme:" komutu; yoksa CMakePresets / derleme klasörü / CMakeLists / Makefile\'dan tahmin). ' +
        'Derleyici ve bağlayıcı hatalarını dosya:satır ile yapılandırılmış döndürür; başarılı derlemede ELF\'ten flash/RAM kullanımını ve önceki derlemeye göre farkı raporlar. ' +
        'Kod değiştirdikten sonra run_command yerine bunu kullan.',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'Yalnızca bu hedef (cmake --target / make hedefi)' },
          clean: { type: 'boolean', description: 'Temiz derleme (cmake --clean-first)' },
          command: { type: 'string', description: 'Derleme komutunu açıkça ver (YONGA.md\'yi geçersiz kılar)' },
          timeout_sec: { type: 'integer', description: 'Varsayılan: ayardaki komut zaman aşımı' },
        },
      },
    },
  },
  title: (a) => `Derle${a.target ? ` ${String(a.target)}` : ''}${a.clean ? ' (temiz)' : ''}`,
  async run(a, ctx) {
    const env = ctx.embedded!;
    const p = project(ctx);
    const inferred = inferCommands(p, env.tools);
    let cmd = str(a, 'command') ?? p.commands.derleme ?? inferred.derleme;
    if (!cmd) {
      throw new ToolInputError(
        'Derleme komutu bulunamadı (CMakeLists.txt, CMakePresets.json veya Makefile yok). YONGA.md "## Komutlar" bölümüne "- derleme: <komut>" ekleyin ya da command parametresi verin.',
      );
    }
    const target = str(a, 'target');
    const isCmake = /\bcmake --build\b/.test(cmd);
    if (isCmake) {
      if (target) cmd = cmd.replace(/(cmake --build [^;}&]*?)(\s*\}?)$/, `$1 --target ${target}$2`);
      if (bool(a, 'clean')) cmd = cmd.replace(/(cmake --build [^;}&]*?)(\s*\}?)$/, '$1 --clean-first$2');
    } else if (target && /^\s*(g?make|mingw32-make)\b/.test(cmd)) cmd = `${cmd} ${target}`;
    const g = await gated(ctx, cmd, 'Derle');
    if (!('ok' in g && g.ok === true)) return g as ToolOutcome;

    const timeout = Math.min(Math.max(1, num(a, 'timeout_sec') ?? ctx.commandTimeoutSec), 7200);
    const r = await runShell(cmd, ctx.guard.root, timeout, ctx.signal, ctx.extraPath);
    ctx.onCommand({ command: cmd, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.timedOut });
    const after = project(ctx);
    const ds = parseDiagnostics(r.output, { root: ctx.guard.root, buildDirs: after.buildDirs, tool: after.compiler ?? 'derleyici' });
    const { errors, warnings } = countDiagnostics(ds);
    const ok = r.exitCode === 0 && !r.timedOut;

    let mem: MemoryReport | null = null;
    let memText = '';
    if (ok) {
      const m = memoryReport(ctx, after);
      if ('report' in m) {
        mem = m.report;
        memText = `\n\nBellek:\n${formatMemoryReport(m.report)}`;
        const full = m.report.regions.filter((x) => x.size && x.used / x.size >= 0.9);
        if (full.length) memText += `\nDİKKAT: ${full.map((x) => `${x.name} %${((x.used / x.size) * 100).toFixed(1)}`).join(', ')} dolu.`;
      } else if (after.elf || after.commands.elf) memText = `\n\n[bellek raporu yok: ${m.error}]`;
    }
    const status = r.timedOut ? `ZAMAN AŞIMI (${timeout} sn)` : ok ? 'BAŞARILI' : `BAŞARISIZ (çıkış ${r.exitCode ?? '—'})`;
    const head = `Derleme ${status} · ${secs(r.durationMs)} · ${errors} hata, ${warnings} uyarı\nKomut: ${cmd}${!p.commands.derleme && !str(a, 'command') ? ` (tahmin: ${inferred.why}; kalıcı yapmak için YONGA.md "derleme:" satırına yazın)` : ''}`;
    let body = ds.length ? `\n\n${formatDiagnostics(ds)}` : '';
    if (!ok && !errors) body += `\n\nÇıktının sonu (hata biçimi tanınmadı):\n${tail(r.output.trimEnd(), 4000)}`;
    return {
      ok,
      output: clip(`${head}${body}${withContext(ctx, ds)}${memText}`, 40_000),
      display: display('derleme', cmd, r, ok, ds, mem, null),
    };
  },
};

// ---------------------------------------------------------------- statik analiz

function resolveFiles(ctx: ToolContext, p: ProjectSummary, a: Record<string, unknown>): string[] {
  const list = Array.isArray(a.files) ? a.files.filter((x): x is string => typeof x === 'string') : [];
  if (list.length) {
    return list.map((f) => {
      const abs = ctx.guard.resolve(f);
      if (!existsSync(abs)) throw new ToolInputError(`Dosya yok: ${f}`);
      return abs;
    });
  }
  if (bool(a, 'all')) {
    const cdb = p.compileCommands ? cdbFiles(path.join(ctx.guard.root, p.compileCommands)) : [];
    const files = cdb.length ? cdb : [];
    return files.filter((f) => ctx.guard.isInside(f) && C_EXT.test(f) && !VENDOR.test(ctx.guard.rel(f))).slice(0, 400);
  }
  const changed = ctx.embedded!.changedFiles().filter((f) => SRC_EXT.test(f));
  if (!changed.length) throw new ToolInputError('Hangi dosyalar? files parametresi ver (ör. ["src/uart.c"]) ya da tüm proje için all=true.');
  return changed.map((f) => ctx.guard.resolve(f)).filter((f) => existsSync(f));
}

/** YONGA.md "misra-kurallari:" dosyası ayrıştırılmış hâliyle (lisanslı belgeden hazırlanır; proje dışında olabilir). */
function misraRules(ctx: ToolContext, p: ProjectSummary, required: boolean): { rel: string; set: MisraRuleSet } | null {
  const rel = p.commands['misra-kurallari'];
  if (!rel) return null;
  const abs = ctx.guard.resolve(rel);
  let mtime: number;
  try {
    mtime = statSync(abs).mtimeMs;
  } catch {
    if (required) throw new ToolInputError(`YONGA.md "misra-kurallari:" dosyası yok: ${rel}`);
    return null;
  }
  return { rel: ctx.guard.rel(abs), set: loadMisraRuleTexts(abs, mtime) };
}

const analyzeTool: ToolDef = {
  readonly: true,
  requires: 'cpp',
  spec: {
    type: 'function',
    function: {
      name: 'analyze',
      description:
        'Statik analiz: cppcheck ve/veya clang-tidy (bulunanlar). Varsayılan olarak bu oturumda değiştirdiğin dosyaları inceler; files ile dosya, all=true ile tüm proje (üretici kodu hariç). ' +
        'misra=true cppcheck MISRA C:2012 eklentisini açar; YONGA.md "misra-kurallari:" dosyası varsa bulgular kural metni ve kategorisiyle (Mandatory → hata, Required → uyarı, Advisory → not) döner, "misra-sapmalar:" dosyasındaki onaylı sapmalar bastırılır. ' +
        'YONGA.md "analiz:" komutu tanımlıysa o çalışır. Bulgular dosya:satır ve kural kimliğiyle döner.',
      parameters: {
        type: 'object',
        properties: {
          files: { type: 'array', items: { type: 'string' } },
          all: { type: 'boolean' },
          tool: { type: 'string', enum: ['otomatik', 'cppcheck', 'clang-tidy'] },
          misra: { type: 'boolean' },
          checks: { type: 'string', description: 'clang-tidy --checks (ör. "-*,bugprone-*,cert-*")' },
        },
      },
    },
  },
  title: (a) => `Statik analiz${a.misra ? ' (MISRA)' : ''}${Array.isArray(a.files) && a.files.length ? ` ${short(a.files.join(', '), 60)}` : a.all ? ' (tüm proje)' : ''}`,
  async run(a, ctx) {
    const env = ctx.embedded!;
    const p = project(ctx);
    const which = str(a, 'tool') ?? 'otomatik';

    const misra = bool(a, 'misra');
    const ruleTexts = misraRules(ctx, p, misra);

    // Kullanıcının kendi analiz komutu (YONGA.md) — her komut gibi izin motorundan geçer. MISRA istenirse cppcheck çalışır.
    if (p.commands.analiz && which === 'otomatik' && !misra) {
      const cmd = p.commands.analiz;
      const g = await gated(ctx, cmd, 'Statik analiz (YONGA.md)');
      if (!('ok' in g && g.ok === true)) return g as ToolOutcome;
      const r = await runShell(cmd, ctx.guard.root, ctx.commandTimeoutSec, ctx.signal, ctx.extraPath);
      ctx.onCommand({ command: cmd, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.timedOut });
      const ds = annotateMisra(parseDiagnostics(r.output, { root: ctx.guard.root, buildDirs: p.buildDirs, tool: 'analiz' }), ruleTexts?.set ?? null);
      const c = countDiagnostics(ds);
      const ms = misraSummary(ds, ruleTexts?.set ?? null);
      return {
        ok: !r.timedOut,
        output: clip(
          `Statik analiz (${cmd}) · ${secs(r.durationMs)} · ${c.errors} hata, ${c.warnings} uyarı${ms ? `\n${ms}` : ''}\n\n${ds.length ? formatDiagnostics(ds, 60) : tail(r.output, 3000) || '[bulgu yok]'}`,
          40_000,
        ),
        display: display('analiz', cmd, r, !r.timedOut, ds, null, null),
      };
    }

    const cppcheck = toolPath(env.tools, 'cppcheck');
    const tidy = toolPath(env.tools, 'clang-tidy');
    const cdb = p.compileCommands ? path.join(ctx.guard.root, p.compileCommands) : null;
    const useCppcheck = !!cppcheck && (which === 'otomatik' || which === 'cppcheck');
    const useTidy = !!tidy && !!cdb && (which === 'otomatik' || which === 'clang-tidy') && !misra;
    const notes: string[] = [];
    if (which === 'cppcheck' && !cppcheck) throw new ToolInputError('cppcheck bulunamadı. Kurun ya da ~/.yonga/config.json "araclar" ile yolunu verin.');
    if (which === 'clang-tidy' && !tidy) throw new ToolInputError('clang-tidy bulunamadı (LLVM ya da Visual Studio C++ araçlarıyla gelir).');
    if (which === 'clang-tidy' && !cdb) throw new ToolInputError('clang-tidy için compile_commands.json gerekli (CMake: -DCMAKE_EXPORT_COMPILE_COMMANDS=ON).');
    if (misra && !cppcheck) throw new ToolInputError('MISRA denetimi cppcheck ile yapılır; cppcheck bulunamadı.');
    if (!useCppcheck && !useTidy) {
      throw new ToolInputError(
        `Kullanılabilir analiz aracı yok (cppcheck: ${cppcheck ? 'var' : 'yok'}, clang-tidy: ${tidy ? 'var' : 'yok'}, compile_commands.json: ${cdb ? 'var' : 'yok'}).`,
      );
    }
    if (tidy && !cdb && which === 'otomatik') notes.push('clang-tidy atlandı: compile_commands.json yok.');

    const files = resolveFiles(ctx, p, a);
    if (!files.length) throw new ToolInputError('Analiz edilecek C/C++ dosyası yok.');
    const rels = files.map((f) => ctx.guard.rel(f));
    const ds: Diagnostic[] = [];
    let addonFailed = false;
    let last: ShellResult | null = null;
    const commands: string[] = [];
    const outputs: string[] = [];

    if (useCppcheck) {
      const args = [
        '--enable=warning,style,performance,portability',
        '--inline-suppr',
        '--quiet',
        '--template={file}:{line}:{column}: {severity}: {message} [{id}]',
        '--suppress=missingIncludeSystem',
        '--suppress=unmatchedSuppression',
      ];
      // Onaylı sapmalar / bastırmalar (cppcheck biçimi: "misra-c2012-11.4:src/hal/*.c" satırları).
      const supp = p.commands['misra-sapmalar'];
      if (supp) {
        const abs = ctx.guard.resolve(supp);
        if (!existsSync(abs)) throw new ToolInputError(`YONGA.md "misra-sapmalar:" dosyası yok: ${supp}`);
        args.push(`--suppressions-list=${abs}`);
        notes.push(`Sapmalar ${supp} dosyasından bastırıldı.`);
      }
      // Kural metinleri misra.py'ye verilmez: bulgular kendi ayrıştırıcımızla zenginleştirilir (bkz. misra.ts).
      const python = toolPath(env.tools, 'python');
      if (misra) {
        args.push('--addon=misra');
        if (python) args.push(`--addon-python=${python}`);
        if (ruleTexts) {
          notes.push(`Kural metinleri: ${ruleTexts.rel} — ${describeRuleSet(ruleTexts.set)}.`);
          if (ruleTexts.set.warnings.length) notes.push(`Kural metni dosyası: ${ruleTexts.set.warnings.join(' ')}`);
        } else {
          notes.push('Kural metinleri yok: bulgular yalnızca kural numarasıyla gelir. Lisanslı MISRA belgesinden hazırlanan metin dosyasını YONGA.md "misra-kurallari:" satırıyla verin.');
        }
      }
      // compile_commands.json varsa doğru include/define'lar için onu kullan; dosyalar --file-filter ile süzülür.
      const sourceFiles = files.filter((f) => C_EXT.test(f));
      if (cdb && sourceFiles.length) args.push(`--project=${cdb}`, ...sourceFiles.map((f) => `--file-filter=${f}`));
      else args.push(...files);
      const r = await runProcess(cppcheck!, args, ctx.guard.root, ctx.commandTimeoutSec, ctx.signal, ctx.extraPath);
      last = r;
      const cmd = `cppcheck${misra ? ' --addon=misra' : ''} ${short(rels.join(' '), 120)}`;
      commands.push(cmd);
      outputs.push(r.output);
      ctx.onCommand({ command: cmd, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.timedOut });
      const found = parseDiagnostics(r.output, { root: ctx.guard.root, buildDirs: p.buildDirs, tool: 'cppcheck' }).map((d) => ({ ...d, tool: d.tool === 'clang-tidy' ? d.tool : 'cppcheck' }));
      ds.push(...annotateMisra(found, ruleTexts?.set ?? null));
      if (misra && !found.some((d) => d.code?.startsWith('misra')) && /misra\.py|Failed to execute addon|Failed to auto detect python|python/i.test(r.output)) {
        addonFailed = true;
        const line = r.output.split('\n').find((l) => /addon|python/i.test(l))?.trim();
        notes.push(
          python
            ? `MISRA eklentisi çalışmadı${line ? `: ${short(line, 200)}` : ''}.`
            : 'MISRA eklentisi çalışmadı: cppcheck eklentileri Python 3 ister ve Python bulunamadı. Python\'u kurun ya da ~/.yonga/config.json "araclar": { "python": "<tam yol>" } ile yolunu verin.',
        );
      }
    }

    if (useTidy) {
      const sources = files.filter((f) => C_EXT.test(f));
      if (sources.length) {
        const prepared = await prepareTidyDb(cdb!, path.join(ctx.guard.root, '.yonga', 'cdb'), toolPath(env.tools, 'arm-none-eabi-gcc'));
        if (prepared.cross && !toolPath(env.tools, 'arm-none-eabi-gcc')) notes.push('arm-none-eabi-gcc bulunamadı: newlib başlıkları eklenemedi; clang-tidy bazı başlıkları bulamayabilir.');
        const args = ['-p', prepared.dir, '--quiet'];
        const own = existsSync(path.join(ctx.guard.root, '.clang-tidy'));
        const checks =
          str(a, 'checks') ??
          (own ? undefined : '-*,clang-diagnostic-*,clang-analyzer-*,bugprone-*,cert-*,misc-*,performance-*,portability-*,-misc-include-cleaner,-misc-unused-parameters,-bugprone-easily-swappable-parameters,-cert-err33-c,-bugprone-reserved-identifier,-cert-dcl37-c,-cert-dcl51-cpp');
        if (checks) args.push(`--checks=${checks}`);
        args.push(...sources);
        const r = await runProcess(tidy!, args, ctx.guard.root, ctx.commandTimeoutSec, ctx.signal, ctx.extraPath);
        last = r;
        const cmd = `clang-tidy ${short(sources.map((f) => ctx.guard.rel(f)).join(' '), 120)}`;
        commands.push(cmd);
        outputs.push(r.output);
        ctx.onCommand({ command: cmd, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.timedOut });
        ds.push(...parseDiagnostics(r.output, { root: ctx.guard.root, buildDirs: p.buildDirs, tool: 'clang-tidy' }));
        if (own) notes.push('Projedeki .clang-tidy yapılandırması kullanıldı.');
      }
    }

    // Üretici kodundan gelen bulgular gürültüdür (dosyalar açıkça istenmediyse).
    const explicit = Array.isArray(a.files) && a.files.length > 0;
    const shown = explicit ? ds : ds.filter((d) => !d.file || !VENDOR.test(d.file));
    const c = countDiagnostics(shown);
    const byCode = new Map<string, number>();
    for (const d of shown) if (d.code) byCode.set(d.code, (byCode.get(d.code) ?? 0) + 1);
    const summary = [...byCode].sort((x, y) => y[1] - x[1]).slice(0, 10).map(([k, n]) => `${k}×${n}`).join(', ');
    const ms = misra ? misraSummary(shown, ruleTexts?.set ?? null) : null;
    const out =
      `Statik analiz (${commands.map((x) => x.split(' ')[0]).join(' + ')}) · ${rels.length} dosya · ${c.errors} hata, ${c.warnings} uyarı` +
      (ms ? `\n${ms}` : summary ? `\nEn sık: ${summary}` : '') +
      (notes.length ? `\n[not: ${notes.join(' ')}]` : '') +
      `\n\n${shown.length ? formatDiagnostics(shown, 60) : addonFailed ? 'MISRA denetimi yapılamadı.' : 'Bulgu yok.'}`;
    const merged: ShellResult | null = last ? { ...last, output: outputs.join('\n') } : null;
    return { ok: !addonFailed, output: clip(out, 40_000), display: display('analiz', commands.join(' · '), merged, c.errors === 0 && !addonFailed, shown, null, null) };
  },
};

// ---------------------------------------------------------------- testler

const testTool: ToolDef = {
  readonly: false,
  requires: 'cpp',
  spec: {
    type: 'function',
    function: {
      name: 'run_tests',
      description:
        'Birim testlerini çalıştırır (YONGA.md "test:" komutu; yoksa CTest). Sonucu geçen/başarısız/atlanan sayılarıyla ve başarısız testlerin ayrıntısıyla döndürür (CTest, Unity, GoogleTest, CppUTest).',
      parameters: {
        type: 'object',
        properties: {
          filter: { type: 'string', description: 'Yalnızca adı bu düzenli ifadeye uyan testler (ctest -R)' },
          command: { type: 'string', description: 'Test komutunu açıkça ver' },
          timeout_sec: { type: 'integer' },
        },
      },
    },
  },
  title: (a) => `Testler${a.filter ? ` (${String(a.filter)})` : ''}`,
  async run(a, ctx) {
    const p = project(ctx);
    let cmd = str(a, 'command') ?? p.commands.test ?? inferCommands(p, ctx.embedded!.tools).test;
    if (!cmd) {
      throw new ToolInputError(
        'Test komutu bulunamadı (CTest kaydı olan derleme klasörü yok). Host testleri için ayrı bir derleme klasörü kurup YONGA.md "## Komutlar" bölümüne "- test: <komut>" ekleyin.',
      );
    }
    const filter = str(a, 'filter');
    if (filter && /\bctest\b/.test(cmd)) cmd += ` -R "${filter.replace(/"/g, '')}"`;
    const g = await gated(ctx, cmd, 'Testleri çalıştır');
    if (!('ok' in g && g.ok === true)) return g as ToolOutcome;
    const timeout = Math.min(Math.max(1, num(a, 'timeout_sec') ?? ctx.commandTimeoutSec), 7200);
    const r = await runShell(cmd, ctx.guard.root, timeout, ctx.signal, ctx.extraPath);
    ctx.onCommand({ command: cmd, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.timedOut });
    const tests = parseTestOutput(r.output);
    if (tests) {
      // Test çerçeveleri __FILE__ ile mutlak yol yazar; proje içindekileri göreli göster.
      const roots = [ctx.guard.root, ctx.guard.root.split(path.sep).join('/')].map((x) => x.replace(/[\\/]+$/, ''));
      for (const f of tests.failures) for (const root of roots) f.message = f.message.split(`${root}/`).join('').split(`${root}\\`).join('');
    }
    const ds = parseDiagnostics(r.output, { root: ctx.guard.root, buildDirs: p.buildDirs, tool: p.compiler ?? 'derleyici' }).filter((d) => d.severity === 'hata');
    const ok = r.exitCode === 0 && !r.timedOut && (!tests || tests.failed === 0);
    let out = `Testler ${r.timedOut ? 'ZAMAN AŞIMI' : ok ? 'BAŞARILI' : 'BAŞARISIZ'} · ${secs(r.durationMs)}\nKomut: ${cmd}`;
    if (tests) {
      out += `\n${tests.passed} geçti, ${tests.failed} başarısız, ${tests.skipped} atlandı (toplam ${tests.total}, ${tests.framework})`;
      if (tests.failures.length) out += `\n\nBaşarısız:\n${tests.failures.map((f) => `- ${f.name}${f.message ? `: ${f.message}` : ''}`).join('\n')}`;
      if (!tests.total) out += '\nHiç test bulunamadı.';
    } else out += '\n[test çıktı biçimi tanınmadı]';
    if (ds.length) out += `\n\n${formatDiagnostics(ds, 20)}`;
    if (!ok && (!tests || !tests.failures.length)) out += `\n\nÇıktının sonu:\n${tail(r.output.trimEnd(), 4000)}`;
    return { ok, output: clip(out, 40_000), display: display('test', cmd, r, ok, ds, null, tests) };
  },
};

// ---------------------------------------------------------------- bellek

const memoryTool: ToolDef = {
  readonly: true,
  requires: 'cpp',
  spec: {
    type: 'function',
    function: {
      name: 'memory_report',
      description:
        'ELF dosyasından flash/RAM kullanımı: linker script MEMORY bölgelerinin doluluğu, bölümler (.text/.data/.bss), en büyük fonksiyon ve değişkenler ve önceki derlemeye göre fark. Harici araç gerektirmez.',
      parameters: {
        type: 'object',
        properties: {
          elf: { type: 'string', description: 'Varsayılan: YONGA.md "elf:" ya da en yeni .elf' },
          linker: { type: 'string', description: 'Varsayılan: YONGA.md "linker:" ya da projedeki linker script' },
        },
      },
    },
  },
  title: (a) => `Bellek raporu${a.elf ? ` ${String(a.elf)}` : ''}`,
  async run(a, ctx) {
    const p = project(ctx);
    const m = memoryReport(ctx, p, str(a, 'elf'), str(a, 'linker'));
    if ('error' in m) return { ok: false, output: m.error };
    return { ok: true, output: formatMemoryReport(m.report), display: display('bellek', null, null, true, [], m.report, null) };
  },
};

export const EMBEDDED_TOOLS: ToolDef[] = [buildTool, analyzeTool, testTool, memoryTool, navTool, simTool];
