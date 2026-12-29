// Terminal oturumu: `yonga` (etkileşimli) ve `yonga "görev"` (tek seferlik).
import { createInterface, type Interface } from 'node:readline/promises';
import { homedir } from 'node:os';
import type { AgentEffort, AgentEvent, AgentMode, PermissionRequest, ToolDisplay, TurnSummary } from '@yonga/protocol';
import {
  AgentSession,
  EFFORT_LABEL,
  isEffort,
  listSessionIds,
  oturumEkKlasoru,
  cliModelleri,
  selectableModels,
  sessionInfoFromDisk,
  type AgentConfig,
  type AgentHost,
  type PermissionAnswer,
} from '@yonga/core';
import { jsonEventLine, summaryLine } from './json-out.ts';
import { docsHooks } from './docs.ts';
import { anmaTamamla, DosyaArama, yoldanEkler } from './ekler.ts';
import { Home, isMode, newerVersion, projectFolderProblem, VERSION } from './home.ts';

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const sgr = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const c = {
  accent: sgr('38;5;173'),
  dim: sgr('2'),
  bold: sgr('1'),
  red: sgr('31'),
  green: sgr('32'),
  yellow: sgr('33'),
  cyan: sgr('36'),
};

const MODE_LABEL: Record<AgentMode, string> = { sor: 'sor', otomatik: 'otomatik', plan: 'plan (salt okunur)' };

function fmtDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 100) / 10;
  return s < 60 ? `${s} sn` : `${Math.floor(s / 60)} dk ${Math.round(s % 60)} sn`;
}

function fmtTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function printDiff(diff: string, maxLines = 60): void {
  const lines = diff.split('\n');
  for (const line of lines.slice(0, maxLines)) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('@@')) console.log(c.cyan(`    ${line}`));
    else if (line.startsWith('+')) console.log(c.green(`    ${line}`));
    else if (line.startsWith('-')) console.log(c.red(`    ${line}`));
    else console.log(c.dim(`    ${line}`));
  }
  if (lines.length > maxLines) console.log(c.dim(`    … ${lines.length - maxLines} satır daha`));
}

const kb = (n: number) => (Math.abs(n) >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);

function bar(frac: number, width = 24): string {
  const f = Math.max(0, Math.min(1, frac));
  const full = Math.round(f * width);
  const s = '█'.repeat(full) + '░'.repeat(width - full);
  return f >= 0.9 ? c.red(s) : f >= 0.75 ? c.yellow(s) : c.green(s);
}

/** Derleme / analiz / test / bellek / simülasyon sonucu. */
function printCheck(d: Extract<ToolDisplay, { kind: 'check' }>): void {
  const label = { derleme: 'derleme', analiz: 'analiz', test: 'test', bellek: 'bellek', simulasyon: 'simülasyon' }[d.what];
  if (d.what === 'simulasyon') {
    // Simülasyonda çıktının kendisi sonuçtur (UART / semihosting).
    const state = d.ok ? c.green('başarılı') : c.red('başarısız');
    console.log(`  ⎿ ${label} ${state}${c.dim(` · ${fmtDuration(d.durationMs)}${d.timedOut ? ' · süre doldu' : ''}`)}`);
  } else if (d.what !== 'bellek') {
    const state = d.timedOut ? c.red('zaman aşımı') : d.ok ? c.green('başarılı') : c.red('başarısız');
    const counts = `${d.errors ? c.red(`${d.errors} hata`) : '0 hata'}, ${d.warnings ? c.yellow(`${d.warnings} uyarı`) : '0 uyarı'}`;
    console.log(`  ⎿ ${label} ${state} · ${counts}${d.durationMs ? c.dim(` · ${fmtDuration(d.durationMs)}`) : ''}`);
  }
  const shown = [...d.diagnostics].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'hata' ? -1 : 1)).slice(0, 10);
  for (const x of shown) {
    const loc = x.file ? `${x.file}${x.line ? `:${x.line}` : ''}` : `[${x.tool}]`;
    const sev = x.severity === 'hata' ? c.red('hata ') : x.severity === 'uyari' ? c.yellow('uyarı') : c.dim('not  ');
    console.log(`    ${sev} ${loc}  ${x.message.slice(0, 160)}${x.code ? c.dim(` [${x.code}]`) : ''}`);
  }
  if (d.diagnostics.length > shown.length) console.log(c.dim(`    … ${d.diagnostics.length - shown.length} bulgu daha`));
  if (d.tests) {
    const t = d.tests;
    console.log(`    testler: ${c.green(`${t.passed} geçti`)}${t.failed ? `, ${c.red(`${t.failed} başarısız`)}` : ''}${t.skipped ? c.dim(`, ${t.skipped} atlandı`) : ''} ${c.dim(`(${t.framework})`)}`);
    for (const f of t.failures.slice(0, 8)) console.log(`    ${c.red('✗')} ${f.name}${f.message ? c.dim(`  ${f.message.slice(0, 140)}`) : ''}`);
  }
  if (d.memory) {
    const m = d.memory;
    if (m.regions.length) {
      for (const g of m.regions) {
        const frac = g.size ? g.used / g.size : 0;
        const delta = g.delta ? (g.delta > 0 ? c.yellow(` +${kb(g.delta)}`) : c.green(` −${kb(-g.delta)}`)) : '';
        console.log(`    ${g.name.padEnd(9)} ${bar(frac)} ${kb(g.used).padStart(9)} / ${kb(g.size).padEnd(9)} ${(frac * 100).toFixed(1).padStart(5)}%${delta}`);
      }
    } else {
      console.log(`    görüntü ${kb(m.totals.image)} · RAM ${kb(m.totals.ram)} ${c.dim('(linker script bulunamadı)')}`);
    }
  }
  if (d.what === 'simulasyon' && d.output) {
    for (const l of d.output.split('\n').filter((x) => x.trim()).slice(-12)) console.log(c.dim(`    ${l.slice(0, 200)}`));
  } else if (!d.diagnostics.length && !d.ok && !d.tests && d.output) {
    for (const l of d.output.split('\n').filter((x) => x.trim()).slice(-6)) console.log(c.dim(`    ${l.slice(0, 200)}`));
  }
}

/** clangd kod gezinme sonucu: kısa liste. */
function printNav(d: Extract<ToolDisplay, { kind: 'nav' }>): void {
  if (d.action === 'hover') {
    const lines = (d.text ?? '').split('\n').filter((l) => l.trim());
    const at = d.items[0];
    console.log(`  ⎿ ${at ? c.dim(`${at.file}:${at.line}`) : ''}`);
    for (const l of lines.slice(0, 10)) console.log(c.dim(`    ${l.slice(0, 200)}`));
    if (lines.length > 10) console.log(c.dim(`    … ${lines.length - 10} satır daha`));
  } else {
    console.log(`  ⎿ ${d.total} sonuç${d.target ? c.dim(` · ${d.target}`) : ''}`);
    const shown = d.items.slice(0, 10);
    for (const x of shown) {
      const pad = d.action === 'outline' ? '  '.repeat(x.depth ?? 0) : '';
      console.log(`    ${c.dim(`${x.file}:${x.line}`)}  ${pad}${(x.label ?? x.text).slice(0, 160)}`);
    }
    if (d.total > shown.length) console.log(c.dim(`    … ${d.total - shown.length} sonuç daha`));
  }
  if (d.note) console.log(c.dim(`    ${d.note}`));
}

function printDisplay(d: ToolDisplay | undefined, ok: boolean, denied: boolean, output: string): void {
  if (denied) {
    console.log(c.yellow(`  ⎿ reddedildi`));
    return;
  }
  if (d?.kind === 'diff') {
    console.log(c.dim(`  ⎿ ${d.created ? 'oluşturuldu' : 'güncellendi'} `) + c.green(`+${d.added}`) + ' ' + c.red(`−${d.removed}`));
    printDiff(d.diff, 40);
    return;
  }
  if (d?.kind === 'command') {
    const code = d.exitCode === 0 ? c.green('çıkış 0') : c.red(`çıkış ${d.exitCode ?? '—'}${d.timedOut ? ' (zaman aşımı)' : ''}`);
    console.log(`  ⎿ ${code}`);
    const lines = d.output.split('\n').filter((l) => l.trim());
    for (const l of lines.slice(-8)) console.log(c.dim(`    ${l.slice(0, 200)}`));
    return;
  }
  if (d?.kind === 'check') {
    printCheck(d);
    return;
  }
  if (d?.kind === 'nav') {
    printNav(d);
    return;
  }
  const first = output.split('\n').find((l) => l.trim()) ?? '';
  const msg = first.length > 140 ? `${first.slice(0, 139)}…` : first;
  console.log(ok ? c.dim(`  ⎿ ${msg}`) : c.red(`  ⎿ ${msg}`));
}

function printSummary(s: TurnSummary, canUndo: boolean): void {
  const head =
    `── Tur ${s.turn} · ${fmtDuration(s.durationMs)} · ${s.toolCalls} araç çağrısı${s.denied ? ` · ${s.denied} reddedildi` : ''}` +
    `${s.stopped ? ' · durduruldu' : ''}${s.retries ? ` · ${s.retries} yeniden deneme` : ''}`;
  console.log('\n' + c.accent(head));
  if (s.files.length) {
    const files = s.files
      .map((f) => `${f.path} ${f.kind === 'olusturuldu' ? '(yeni) ' : f.kind === 'silindi' ? '(silindi) ' : ''}${c.green(`+${f.added}`)} ${c.red(`−${f.removed}`)}`)
      .join(c.dim(' · '));
    console.log(`   Değişen dosyalar  ${files}`);
  }
  if (s.commands.length) {
    for (const cmd of s.commands) {
      const code = cmd.exitCode === 0 ? c.green('0') : c.red(String(cmd.exitCode ?? '—'));
      console.log(`   Komut             ${cmd.command.length > 70 ? `${cmd.command.slice(0, 69)}…` : cmd.command} → ${code}`);
    }
  }
  if (s.dogrulama) console.log(`   Doğrulama         ${verifyText(s.dogrulama, c)}`);
  if (s.context) {
    const pct = Math.round((s.context.used / s.context.limit) * 100);
    console.log(c.dim(`   Bağlam            %${pct} (${fmtTokens(s.context.used)} / ${fmtTokens(s.context.limit)} token)`));
  }
  if (s.tokens && (s.tokens.prompt || s.tokens.completion)) {
    console.log(c.dim(`   Token             istem ${fmtTokens(s.tokens.prompt)} · üretim ${fmtTokens(s.tokens.completion)} · ${s.steps ?? 0} adım · efor ${s.effort ? EFFORT_LABEL[s.effort] : '—'}`));
  }
  if (s.files.length && canUndo) console.log(c.dim('   Geri almak için   /geri-al'));
}

function verifyText(v: NonNullable<TurnSummary['dogrulama']>, col: { green: (x: string) => string; red: (x: string) => string }): string {
  if (v.durum === 'derlendi') return col.green('derlendi');
  if (v.durum === 'hatali') return col.red(`derleyici hataları var: ${Object.entries(v.hatalar ?? {}).map(([f, n]) => `${f} (${n})`).join(', ')}`);
  return col.red('derlenmedi: kod doğrulanmadı');
}

export interface CliOptions {
  home: Home;
  cfg: AgentConfig;
  root: string;
  mode: AgentMode;
  resume: string | null | true;
  once: string | null;
  /** `--ek` ile verilen dosyalar: ilk mesajla gider. */
  ekler?: string[];
  showReasoning: boolean;
  /** Başsız makine çıktısı: stdout'a satır başına bir JSON olay, son satır özet (yonga-olcum sözleşmesi). */
  json?: boolean;
  /** --efor ile verilen efor (yoksa config / sürdürülen oturumun eforu). */
  effort?: AgentEffort | null;
}

export async function runCli(o: CliOptions): Promise<number> {
  if (o.json) return runJson(o);
  const problem = projectFolderProblem(o.root);
  if (problem) {
    console.error(c.red(`Bu klasörde ajan açılamaz: ${problem}`));
    return 2;
  }
  const interactive = process.stdin.isTTY === true;
  const dosyalar = new DosyaArama();
  const rl: Interface = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: interactive,
    // Tab: @ ile anılan proje dosyasını tamamlar
    completer: async (satir: string): Promise<[string[], string]> => (satir.includes('@') ? anmaTamamla(satir, await dosyalar.liste(o.root)) : [[], satir]),
  });

  let atLineStart = true;
  let inReasoning = false;
  let streaming = false;
  const out = (s: string) => {
    process.stdout.write(s);
    if (s.length) atLineStart = s.endsWith('\n');
  };
  const nl = () => {
    if (!atLineStart) out('\n');
  };

  let session: AgentSession;
  const host: AgentHost = {
    docs: docsHooks(o.cfg.server),
    emit(ev: AgentEvent) {
      switch (ev.t) {
        case 'user':
          for (const e of ev.ekler ?? []) {
            const ayrinti = [e.kapsam, e.uyari].filter(Boolean).join('; ');
            console.log((e.uyari ? c.yellow : c.dim)(`  + ${e.yol}${ayrinti ? ` (${ayrinti})` : ''}`));
          }
          break;
        case 'assistant_start':
          streaming = true;
          inReasoning = false;
          break;
        case 'reasoning':
          if (o.showReasoning) {
            if (!inReasoning) {
              nl();
              inReasoning = true;
            }
            out(c.dim(ev.text));
          } else if (!inReasoning) {
            nl();
            out(c.dim('· düşünüyor…\n'));
            inReasoning = true;
          }
          break;
        case 'delta':
          if (inReasoning && o.showReasoning) out('\n');
          inReasoning = false;
          if (atLineStart && streaming) out('\n');
          streaming = false;
          out(ev.text);
          break;
        case 'assistant':
          nl();
          break;
        case 'tool_start':
          nl();
          out(`${c.accent('●')} ${c.bold(ev.title)}\n`);
          break;
        case 'tool_result':
          printDisplay(ev.display, ev.ok, ev.denied, ev.output);
          break;
        case 'todo':
          for (const t of ev.items) {
            const mark = t.status === 'tamam' ? c.green('[x]') : t.status === 'suruyor' ? c.accent('[~]') : c.dim('[ ]');
            console.log(`    ${mark} ${t.status === 'tamam' ? c.dim(t.text) : t.text}`);
          }
          break;
        case 'mode':
          nl();
          console.log(c.yellow(`Mod: ${MODE_LABEL[ev.mode]}`));
          break;
        case 'effort':
          nl();
          console.log(c.yellow(`Efor: ${EFFORT_LABEL[ev.effort]}`));
          break;
        case 'model_retry':
          nl();
          console.log(
            c.yellow(`· Model çağrısı başarısız: ${ev.reason}`) +
              c.dim(` — ${Math.round(ev.waitMs / 1000)} sn sonra yeniden deneniyor (deneme ${ev.attempt + 1})${ev.discarded ? '; yarım yanıt atıldı' : ''}`),
          );
          break;
        case 'compact':
          nl();
          console.log(c.dim(`· Bağlam özetlendi (${ev.upToTurn}. turdan önceki konuşma; ~${fmtTokens(ev.tokensBefore)} token idi). Tam döküm diskte, ajan gerektiğinde arar.`));
          break;
        case 'notice':
          nl();
          console.log(c.yellow(ev.text));
          break;
        case 'error':
          nl();
          console.log(c.red(`Hata: ${ev.message}`));
          break;
        case 'turn_end':
          nl();
          printSummary(ev.summary, session.undoableTurns().includes(ev.summary.turn));
          break;
        default:
          break;
      }
    },
    async askPermission(req: PermissionRequest, signal: AbortSignal): Promise<PermissionAnswer> {
      nl();
      console.log(c.accent(`┌ İzin gerekiyor: ${req.title}`));
      if (req.warning) console.log(c.yellow(`│ ${req.warning}`));
      if (req.command) console.log(`│ ${c.bold(req.command)}`);
      if (req.path && req.kind === 'okuma') console.log(`│ ${req.path}`);
      if (req.diff) printDiff(req.diff, 80);
      if (!interactive) {
        console.log(c.yellow('└ Etkileşimsiz oturum: soru sorulamıyor, reddedildi. (--mod otomatik veya plan kullanın)'));
        return { decision: 'hayir', note: 'Etkileşimsiz oturum; kullanıcıya sorulamadı.' };
      }
      const opts = [`[e] evet`, req.allowSession ? `[o] ${req.kind === 'komut' ? 'bu komuta' : 'bu dosyaya'} oturum boyunca` : null, req.kind !== 'okuma' ? '[t] tümüne evet (otomatik mod)' : null, '[h] hayır']
        .filter(Boolean)
        .join('  ');
      console.log(c.accent('└ ') + opts);
      for (;;) {
        let a: string;
        try {
          a = (await rl.question(c.accent('  › '), { signal })).trim().toLocaleLowerCase('tr');
        } catch {
          return { decision: 'hayir', note: 'Kullanıcı ajanı durdurdu.' };
        }
        if (a === 'e' || a === 'evet' || a === 'y') return { decision: 'evet' };
        if ((a === 'o' || a === 'oturum') && req.allowSession) return { decision: 'oturum' };
        if ((a === 't' || a === 'tümü' || a === 'tumu') && req.kind !== 'okuma') return { decision: 'hepsi' };
        if (a === 'h' || a === 'hayır' || a === 'hayir' || a === 'n') {
          let note = '';
          try {
            note = (await rl.question(c.dim('  Not (isteğe bağlı, ajana iletilir): '), { signal })).trim();
          } catch {
            /* durduruldu */
          }
          return { decision: 'hayir', note: note || undefined };
        }
        console.log(c.dim('  e / o / t / h yazın.'));
      }
    },
  };

  function openSession(resume: string | null | true): AgentSession {
    if (resume) {
      const id = resume === true ? listSessionIds(o.root)[0] : resume;
      if (!id) throw new Error('Bu klasörde devam edilecek oturum yok.');
      const s = AgentSession.load(o.root, id, o.cfg, host);
      console.log(c.dim(`Oturum sürdürülüyor: ${s.id} · "${s.title}" · ${s.turn} tur`));
      return s;
    }
    const s = AgentSession.create(o.root, o.mode, o.cfg, host, o.effort ?? o.cfg.effort);
    return s;
  }

  try {
    session = openSession(o.resume);
  } catch (err) {
    console.error(c.red((err as Error).message));
    rl.close();
    return 2;
  }
  if (o.effort) session.setEffort(o.effort);
  o.home.indexSession(session.id, session.root);
  o.home.touchFolder(session.root);

  // Ctrl+C: çalışırken durdurur; boştayken iki kez basılırsa çıkar.
  let lastInt = 0;
  rl.on('SIGINT', () => {
    if (session.busy) {
      session.stop();
      nl();
      console.log(c.yellow('Durduruluyor…'));
      return;
    }
    const now = Date.now();
    if (now - lastInt < 1500) {
      rl.close();
      process.exit(0);
    }
    lastInt = now;
    nl();
    console.log(c.dim('Çıkmak için tekrar Ctrl+C (veya /cikis).'));
    rl.write('\n');
  });

  const header = () => {
    console.log(`${c.accent('■')} ${c.bold(`${o.cfg.appName} ${VERSION}`)}  ${c.dim(session.root)}`);
    console.log(c.dim(`  mod: ${MODE_LABEL[session.mode]} · efor: ${EFFORT_LABEL[session.effort]} · sunucu: ${o.cfg.server} · oturum: ${session.id}`));
  };

  // Gateway erişilebilir mi? (uyarı amaçlı; engellemez)
  async function checkGateway(): Promise<void> {
    try {
      const r = await fetch(`${o.cfg.server}/api/health`, { signal: AbortSignal.timeout(2500) });
      if (r.status === 403) console.log(c.red('  Gateway bu bilgisayarın IP adresine izin vermiyor; yöneticinize başvurun.'));
      else if (!r.ok) console.log(c.yellow(`  Gateway yanıtı: HTTP ${r.status}`));
      else {
        const v = newerVersion(((await r.json().catch(() => ({}))) as { version?: string }).version);
        if (v) console.log(c.yellow(`  Yeni sürüm var: ${v} (kurulu: ${VERSION}). Güncellemek için: yonga guncelle`));
      }
    } catch {
      console.log(c.yellow(`  Gateway'e ulaşılamadı (${o.cfg.server}). Adresi ${o.home.dir}\\config.json içindeki "sunucu" ile ayarlayın.`));
    }
  }

  let ilkEkler = o.ekler ?? [];
  async function turn(text: string): Promise<void> {
    let ekler: string[];
    try {
      ekler = yoldanEkler(session.root, oturumEkKlasoru(session.id), ilkEkler);
    } catch (err) {
      nl();
      console.error(c.red(`  ${(err as Error).message}`));
      if (o.once) process.exitCode = 2;
      ilkEkler = [];
      return;
    }
    ilkEkler = [];
    await session.send(text, ekler);
  }

  if (o.once) {
    header();
    await checkGateway();
    console.log(`\n${c.accent('›')} ${o.once}`);
    await turn(o.once);
    rl.close();
    if (process.exitCode === 2) return 2;
    const last = [...session.events].reverse().find((e) => e.t === 'turn_end');
    return last && last.t === 'turn_end' && last.summary.error ? 1 : 0;
  }

  header();
  await checkGateway();
  if (o.root.toLowerCase() === homedir().toLowerCase()) console.log(c.yellow('  Uyarı: kullanıcı klasöründesiniz.'));
  console.log(c.dim('  /yardim komutları gösterir. Shift yerine satır sonuna \\ koyarak çok satırlı yazabilirsiniz.'));

  const help = () =>
    console.log(
      [
        '',
        `  ${c.bold('/mod sor|otomatik|plan')}   izin modunu değiştir`,
        `  ${c.bold('/efor hizli|normal|yuksek|derin')} efor seviyesini değiştir (sonraki istekten itibaren)`,
        `  ${c.bold('/model [ad|otomatik]')} modeli elle seç ya da listele (otomatik: efora göre)`,
        `  ${c.bold('/geri-al [tur] [--zorla]')} son turun (veya verilen turdan itibaren) dosya değişikliklerini geri al`,
        `  ${c.bold('/baglam')}                  bağlam kullanımını göster`,
        `  ${c.bold('/oturumlar')}               bu klasördeki oturumları listele`,
        `  ${c.bold('/devam <kimlik>')}          başka bir oturuma geç`,
        `  ${c.bold('/yeni')}                    yeni oturum başlat`,
        `  ${c.bold('/cikis')}                   çık`,
        '',
        c.dim('  Dosyayı mesaja katmak: @src/uart.c, yalnız bazı satırları: @src/uart.c#10-40, klasör listesi: @src/ (Tab tamamlar).'),
        c.dim('  Ctrl+C çalışan ajanı durdurur.'),
      ].join('\n'),
    );

  for (;;) {
    let line: string;
    try {
      line = await rl.question(`\n${c.accent('›')} `);
    } catch {
      break;
    }
    while (line.endsWith('\\')) {
      try {
        line = `${line.slice(0, -1)}\n${await rl.question(c.dim('… '))}`;
      } catch {
        break;
      }
    }
    const text = komutYazimi(line.trim());
    if (!text) continue;

    if (text.startsWith('/')) {
      const [cmd, ...args] = text.split(/\s+/);
      switch (cmd) {
        case '/cikis':
        case '/çıkış':
        case '/exit':
          rl.close();
          return 0;
        case '/yardim':
        case '/yardım':
        case '/help':
          help();
          break;
        case '/mod':
          if (isMode(args[0])) session.setMode(args[0]);
          else console.log(c.dim(`  Şu anki mod: ${MODE_LABEL[session.mode]}. Kullanım: /mod sor|otomatik|plan`));
          break;
        case '/efor':
          if (isEffort(args[0])) session.setEffort(args[0]);
          else console.log(c.dim(`  Şu anki efor: ${EFFORT_LABEL[session.effort]}. Kullanım: /efor hizli|normal|yuksek|derin`));
          break;
        case '/model': {
          const cli = o.cfg.cliDir ? cliModelleri(o.cfg.cliDir) : [];
          const list = await selectableModels(o.cfg.server).catch(() => null);
          if (!args[0]) {
            for (const m of cli) console.log(`  ${m.ad === session.model ? '●' : ' '} ${m.ad}  ${c.dim(`${m.etiket} (bu bilgisayar)`)}`);
            if (!list) console.log(c.dim('  Model listesi alınamadı (Gateway eski ya da erişilemiyor).'));
            else
              for (const m of list) {
                const v = m.eforlar.length ? c.dim(`  varsayılan: ${m.eforlar.map((e) => EFFORT_LABEL[e as keyof typeof EFFORT_LABEL] ?? e).join(', ')}`) : '';
                console.log(`  ${m.ad === session.model ? '●' : ' '} ${m.ad}  ${c.dim(m.etiket)}${v}`);
              }
            console.log(c.dim(`  Şu an: ${session.model ?? 'otomatik (efora göre)'}. Kullanım: /model <ad> | /model otomatik`));
            break;
          }
          const ad = args[0];
          const adlar = [...(list ?? []), ...cli].map((m) => m.ad);
          if (ad.toLowerCase() !== 'otomatik' && (list || ad.startsWith('cli:')) && !adlar.includes(ad)) {
            console.log(c.dim(`  "${ad}" seçilebilen modeller arasında yok: ${adlar.join(', ')}`));
            break;
          }
          session.setModel(ad);
          console.log(c.dim(`  Model: ${session.model ?? 'otomatik (efora göre)'}`));
          break;
        }
        case '/geri-al': {
          const force = args.includes('--zorla');
          const t = args.find((a) => /^\d+$/.test(a));
          try {
            const r = session.undo(t ? Number(t) : undefined, force);
            if (r.restored.length) console.log(c.green(`  Geri alındı: ${r.restored.join(', ')}`));
            if (r.conflicts.length) {
              console.log(c.yellow(`  Elle değiştirildiği için dokunulmadı: ${r.conflicts.join(', ')}`));
              console.log(c.dim('  Yine de geri almak için: /geri-al --zorla'));
            }
          } catch (err) {
            console.log(c.yellow(`  ${(err as Error).message}`));
          }
          break;
        }
        case '/baglam':
        case '/bağlam': {
          const ctx = session.lastContext;
          console.log(ctx ? c.dim(`  Bağlam: %${Math.round((ctx.used / ctx.limit) * 100)} (${fmtTokens(ctx.used)} / ${fmtTokens(ctx.limit)} token)`) : c.dim('  Henüz istek yapılmadı.'));
          break;
        }
        case '/oturumlar':
          for (const id of listSessionIds(session.root).slice(0, 20)) {
            const info = sessionInfoFromDisk(session.root, id);
            console.log(`  ${id === session.id ? c.accent('●') : ' '} ${id}  ${c.dim(info?.title ?? '')}`);
          }
          break;
        case '/devam':
          if (!args[0]) {
            console.log(c.dim('  Kullanım: /devam <kimlik>  (kimlikler: /oturumlar)'));
            break;
          }
          try {
            session = openSession(args[0]);
            o.home.indexSession(session.id, session.root);
          } catch (err) {
            console.log(c.red(`  ${(err as Error).message}`));
          }
          break;
        case '/yeni':
          session = AgentSession.create(o.root, session.mode, o.cfg, host, session.effort);
          o.home.indexSession(session.id, session.root);
          console.log(c.dim(`  Yeni oturum: ${session.id}`));
          break;
        default:
          console.log(c.dim('  Bilinmeyen komut. /yardim'));
      }
      continue;
    }
    await turn(text);
  }
  rl.close();
  return 0;
}

/**
 * Başsız JSON kipi (`yonga "görev" --json`): stdout'a satır başına bir JSON olay (delta/reasoning hariç), son satır
 * özet. İnsan için uyarılar stderr'e gider. İzin soruları sorulamaz: reddedilir ve nedeni modele iletilir.
 * Çıkış kodları normal kiple aynıdır: 0 tur hatasız bitti, 1 tur hatayla bitti, 2 kullanım/klasör hatası.
 */
async function runJson(o: CliOptions): Promise<number> {
  const started = Date.now();
  const out = (line: string) => process.stdout.write(line + '\n');
  const fail = (msg: string, code: number) => {
    out(summaryLine({ ok: false, steps: 0, tokens: { prompt: 0, completion: 0 }, durationMs: Date.now() - started, files: [], session: '', error: msg }));
    return code;
  };
  const problem = projectFolderProblem(o.root);
  if (problem) return fail(`Bu klasörde ajan açılamaz: ${problem}`, 2);
  if (!o.once) return fail('--json yalnızca bir görevle kullanılır: yonga "görev" --json', 2);

  const host: AgentHost = {
    docs: docsHooks(o.cfg.server),
    emit(ev: AgentEvent) {
      const line = jsonEventLine(ev);
      if (line) out(line);
    },
    async askPermission(): Promise<PermissionAnswer> {
      return { decision: 'hayir', note: 'Başsız (--json) çalıştırma; kullanıcıya sorulamadı. --mod otomatik kullanın.' };
    },
  };
  let session: AgentSession;
  try {
    if (o.resume) {
      const id = o.resume === true ? listSessionIds(o.root)[0] : o.resume;
      if (!id) return fail('Bu klasörde devam edilecek oturum yok.', 2);
      session = AgentSession.load(o.root, id, o.cfg, host);
      if (o.mode !== session.mode) session.setMode(o.mode);
    } else {
      session = AgentSession.create(o.root, o.mode, o.cfg, host, o.effort ?? o.cfg.effort);
    }
  } catch (err) {
    return fail((err as Error).message, 2);
  }
  if (o.effort) session.setEffort(o.effort);
  o.home.indexSession(session.id, session.root);
  process.once('SIGINT', () => session.stop());
  let ekler: string[];
  try {
    ekler = yoldanEkler(session.root, oturumEkKlasoru(session.id), o.ekler ?? []);
  } catch (err) {
    return fail((err as Error).message, 2);
  }
  await session.send(o.once, ekler);
  const last = [...session.events].reverse().find((e) => e.t === 'turn_end');
  const s = last && last.t === 'turn_end' ? last.summary : null;
  const error = s?.error ?? (s?.stopped ? 'Kullanıcı durdurdu.' : s?.stepLimit ? `Adım sınırına ulaşıldı (${s.steps ?? 0} adım); görev tamamlanmamış olabilir.` : undefined);
  out(
    summaryLine({
      ok: !!s && !error,
      steps: s?.steps ?? 0,
      tokens: s?.tokens ?? { prompt: 0, completion: 0 },
      durationMs: s?.durationMs ?? Date.now() - started,
      files: s?.files.map((f) => f.path) ?? [],
      session: session.id,
      error,
    }),
  );
  return s?.error ? 1 : 0;
}

/** Oturum komutlarının adları (cli içindeki switch ile aynı). */
const KOMUTLAR = new Set(['cikis', 'çıkış', 'exit', 'yardim', 'yardım', 'help', 'mod', 'efor', 'model', 'geri-al', 'baglam', 'bağlam', 'oturumlar', 'devam', 'yeni']);

/**
 * Türkçe klavyede "/" yerine sık sık "\" basılır: "\efor yuksek" de komut sayılır. Yalnızca bilinen komut adlarında;
 * "\n" gibi başka metinler olduğu gibi modele gider.
 */
export function komutYazimi(text: string): string {
  const m = /^\\([^\s\\/]+)(\s|$)/.exec(text);
  return m && KOMUTLAR.has(m[1]!.toLocaleLowerCase('tr')) ? `/${text.slice(1)}` : text;
}
