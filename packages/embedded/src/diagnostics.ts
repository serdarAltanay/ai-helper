// Derleyici, bağlayıcı ve statik analiz çıktılarını tek biçime çevirir.
// Desteklenen: GCC / Clang / arm-none-eabi-gcc / clang-tidy / cppcheck (gcc şablonu) / MSVC (cl, link) /
// GNU ld ve lld bağlayıcı hataları (tanımsız sembol, bölge taşması) / CMake / make / ninja.
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Diagnostic, DiagSeverity } from '@yonga/protocol';

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

// dosya:satır[:sütun]: önem: mesaj [kod]
const GCC = /^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note|remark|style|performance|portability|information|debug):\s*(.*?)(?:\s+\[([^\]\s]+)\])?\s*$/;
// dosya(satır[,sütun]): error C1234: mesaj
const MSVC = /^(.+?)\((\d+)(?:,(\d+))?\)\s*:\s*(fatal error|error|warning)\s+([A-Z]+\d+)\s*:\s*(.*)$/;
// dosya.obj : error LNK2019: mesaj   /   LINK : fatal error LNK1120: mesaj
const MSVC_LINK = /^(.+?)\s*:\s*(fatal error|error|warning)\s+(LNK\d+)\s*:\s*(.*)$/;
// main.c:(.text.main+0xa): undefined reference to `x'   /   src/main.c:12: undefined reference to `x'
const LD_REF = /^(.+?):(?:\(([^)]*)\)|(\d+)):\s*((?:undefined reference to|multiple definition of|relocation truncated to fit).*)$/;
// lld: "ld.lld: error: ..."  ·  GNU ld: ".../ld: region `RAM' overflowed by 12 bytes"
const LINKER_LINE = /^(?:.*?[\\/])?(ld(?:\.lld|\.bfd|\.gold)?|lld-link|ld64\.lld|collect2)(?:\.exe)?:\s*(?:(error|warning):\s*)?(.*)$/;
const LLD_REF = /^>>> referenced by (?:\S+ )?\(([^)]+?):(\d+)\)|^>>> referenced by ([^\s:]+):(\d+)/;
// "arm-none-eabi-gcc: error: unrecognized command-line option" · "clang: error: unknown argument"
const DRIVER = /^([\w.+-]+?)(?:\.exe)?:\s+(fatal error|error|warning):\s+(.*)$/;
const CMAKE = /^CMake (Error|Warning)(?: \(dev\))?(?: at (.+?):(\d+)(?: \(([^)]+)\))?)?:\s*(.*)$/;
const MAKE = /^(?:g?make|mingw32-make)(?:\[\d+\])?: \*\*\* (.*?)(?:\s+Stop\.)?$/;
const NINJA = /^ninja: error: (.*)$/;

const TIDY_PREFIX = /^(clang-analyzer|clang-diagnostic|bugprone|cert|misc|performance|portability|readability|modernize|cppcoreguidelines|google|hicpp|llvm|concurrency|altera|android|abseil|boost|darwin|fuchsia|linuxkernel|mpi|objc|openmp|zircon)-/;

function severityOf(s: string): DiagSeverity {
  if (s === 'error' || s === 'fatal error') return 'hata';
  if (s === 'note' || s === 'remark' || s === 'information' || s === 'debug') return 'not';
  return 'uyari';
}

export interface ParseOptions {
  /** Proje kökü: yollar buna göre göreli yazılır. */
  root: string;
  /** Göreli yolların çözülebileceği derleme klasörleri (Ninja "../src/x.c" gibi yollar üretir). */
  buildDirs?: string[];
  /** Kaynak belirsizse yazılacak araç adı. */
  tool?: string;
}

export function makePathNormalizer(root: string, buildDirs: string[] = []) {
  const rootAbs = path.resolve(root);
  const inside = (abs: string) => {
    const rel = path.relative(rootAbs, abs);
    return !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : null;
  };
  return (raw: string): string | null => {
    const p = raw.trim().replace(/^"|"$/g, '');
    if (!p || p === 'nofile' || p === '<stdin>' || p === '<command line>' || p === '<built-in>') return null;
    if (path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p)) {
      const abs = path.resolve(p);
      return inside(abs) ?? abs.split(path.sep).join('/');
    }
    if (existsSync(path.join(rootAbs, p))) return inside(path.join(rootAbs, p)) ?? p.replace(/\\/g, '/');
    for (const bd of buildDirs) {
      const abs = path.resolve(rootAbs, bd, p);
      if (existsSync(abs)) return inside(abs) ?? abs.split(path.sep).join('/');
    }
    return p.replace(/\\/g, '/');
  };
}

/** Çıktıdaki bulguları sırayla çıkarır; aynı bulgu (başlık birden çok kez derlenince) bir kez yazılır. */
export function parseDiagnostics(output: string, opts: ParseOptions): Diagnostic[] {
  const norm = makePathNormalizer(opts.root, opts.buildDirs);
  const tool = opts.tool ?? 'derleyici';
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  let last: Diagnostic | null = null;
  let cmake: Diagnostic | null = null;

  const push = (d: Diagnostic) => {
    const key = `${d.file}|${d.line}|${d.col}|${d.severity}|${d.message}`;
    if (seen.has(key)) {
      last = null;
      return;
    }
    seen.add(key);
    out.push(d);
    last = d;
  };

  const lines = output.replace(ANSI, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trimEnd();

    // CMake mesajı girintili devam satırlarından oluşur.
    if (cmake) {
      if (/^\s+\S/.test(raw) || (!line && /^\s+\S/.test(lines[i + 1] ?? ''))) {
        if (line.trim()) cmake.message += (cmake.message ? ' ' : '') + line.trim();
        continue;
      }
      cmake = null;
    }
    if (!line.trim()) continue;

    let m: RegExpExecArray | null;
    if ((m = CMAKE.exec(line))) {
      const d: Diagnostic = {
        file: m[2] ? norm(m[2]) : null,
        line: m[3] ? Number(m[3]) : null,
        col: null,
        severity: m[1] === 'Error' ? 'hata' : 'uyari',
        message: m[5]!.trim(),
        code: m[4] ? `cmake:${m[4]}` : 'cmake',
        tool: 'cmake',
      };
      out.push(d);
      cmake = d;
      last = null;
      continue;
    }
    if ((m = GCC.exec(line)) && !/^\s/.test(raw)) {
      const sev = severityOf(m[4]!);
      const code = m[6] ?? null;
      if (sev === 'not') {
        if (last && (last as Diagnostic).notes!.length < 3) (last as Diagnostic).notes!.push(`${m[1] ? `${norm(m[1]) ?? m[1]}:${m[2]}: ` : ''}${m[5]}`);
        continue;
      }
      push({
        file: norm(m[1]!),
        line: Number(m[2]),
        col: m[3] ? Number(m[3]) : null,
        severity: sev,
        message: m[5]!.trim(),
        code,
        tool: code && TIDY_PREFIX.test(code) ? 'clang-tidy' : tool,
        notes: [],
      });
      continue;
    }
    if ((m = MSVC.exec(line))) {
      push({ file: norm(m[1]!), line: Number(m[2]), col: m[3] ? Number(m[3]) : null, severity: severityOf(m[4]!), message: m[6]!.trim(), code: m[5]!, tool: 'msvc', notes: [] });
      continue;
    }
    if ((m = MSVC_LINK.exec(line))) {
      const f = m[1]!.trim();
      push({ file: f === 'LINK' ? null : norm(f), line: null, col: null, severity: severityOf(m[2]!), message: m[4]!.trim(), code: m[3]!, tool: 'link', notes: [] });
      continue;
    }
    if ((m = LD_REF.exec(line))) {
      push({
        file: norm(m[1]!),
        line: m[3] ? Number(m[3]) : null,
        col: null,
        severity: 'hata',
        message: m[4]!.replace(/[`']/g, "'").trim(),
        code: /undefined reference/.test(m[4]!) ? 'tanimsiz-sembol' : /multiple definition/.test(m[4]!) ? 'coklu-tanim' : 'baglayici',
        tool: 'ld',
        notes: [],
      });
      continue;
    }
    if ((m = LINKER_LINE.exec(line))) {
      const msg = m[3]!.trim();
      if (m[1] === 'collect2' || /ld returned \d+ exit status/.test(msg)) continue;
      if (/^[^:]+: in function [`'].*[`']:$/.test(msg) || /^in function/.test(msg)) continue;
      const overflow = /region [`']?(\w+)[`']? overflowed by (\d+) bytes|will not fit in region [`']?(\w+)/.exec(msg);
      const sev = m[2] === 'warning' ? 'uyari' : 'hata';
      if (!m[2] && !overflow && !/undefined|cannot find|cannot open|multiple definition|duplicate symbol|no such file/i.test(msg)) continue;
      push({
        file: null,
        line: null,
        col: null,
        severity: sev,
        message: msg.replace(/[`']/g, "'"),
        code: overflow ? 'bolge-tasmasi' : /undefined/.test(msg) ? 'tanimsiz-sembol' : /duplicate symbol|multiple definition/.test(msg) ? 'coklu-tanim' : 'baglayici',
        tool: m[1]!.includes('lld') ? 'lld' : 'ld',
        notes: [],
      });
      continue;
    }
    if (last && (m = LLD_REF.exec(line.trim()))) {
      const d = last as Diagnostic;
      if (!d.file && (d.tool === 'lld' || d.tool === 'ld')) {
        d.file = norm(m[1] ?? m[3]!);
        d.line = Number(m[2] ?? m[4]);
      }
      continue;
    }
    if ((m = MAKE.exec(line))) {
      if (/^\[.*\] Error \d+$/.test(m[1]!.trim())) continue; // bir alt komut başarısız oldu (asıl hata yukarıda)
      push({ file: null, line: null, col: null, severity: 'hata', message: m[1]!.trim(), code: 'make', tool: 'make', notes: [] });
      continue;
    }
    if ((m = NINJA.exec(line))) {
      push({ file: null, line: null, col: null, severity: 'hata', message: m[1]!.trim(), code: 'ninja', tool: 'ninja', notes: [] });
      continue;
    }
    if ((m = DRIVER.exec(line)) && !/[\\/]/.test(m[1]!) && m[1] !== 'In') {
      push({ file: null, line: null, col: null, severity: severityOf(m[2]!), message: m[3]!.trim(), code: null, tool: m[1]!, notes: [] });
      continue;
    }
  }
  for (const d of out) if (d.notes && !d.notes.length) delete d.notes;
  return out;
}

export function countDiagnostics(ds: Diagnostic[]): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const d of ds) {
    if (d.severity === 'hata') errors++;
    else if (d.severity === 'uyari') warnings++;
  }
  return { errors, warnings };
}

/** Modele gösterilecek kısa liste: önce hatalar, sonra uyarılar; kural kimliğine göre gruplanmış özet. */
export function formatDiagnostics(ds: Diagnostic[], limit = 40): string {
  const sorted = [...ds].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'hata' ? -1 : b.severity === 'hata' ? 1 : 0));
  const lines = sorted.slice(0, limit).map((d) => {
    const loc = d.file ? `${d.file}${d.line ? `:${d.line}${d.col ? `:${d.col}` : ''}` : ''}` : `[${d.tool}]`;
    const tag = d.severity === 'hata' ? 'HATA' : d.severity === 'uyari' ? 'uyarı' : 'not';
    const notes = d.notes?.length ? `\n    ${d.notes.join('\n    ')}` : '';
    return `${loc}: ${tag}: ${d.message}${d.code ? ` [${d.code}]` : ''}${notes}`;
  });
  if (ds.length > limit) {
    const rest = new Map<string, number>();
    for (const d of sorted.slice(limit)) rest.set(d.code ?? d.severity, (rest.get(d.code ?? d.severity) ?? 0) + 1);
    lines.push(`… ve ${ds.length - limit} bulgu daha: ${[...rest].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k}×${n}`).join(', ')}`);
  }
  return lines.join('\n');
}
