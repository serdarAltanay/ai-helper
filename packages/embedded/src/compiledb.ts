// clang-tidy için derleme veritabanı uyarlaması. arm-none-eabi-gcc projelerinde compile_commands.json'da clang'ın
// tanımadığı GCC bayrakları (-specs=nano.specs gibi) olur ve clang-tidy dosyayı hiç analiz edemez. Burada:
//   - bilinen GCC'ye özgü bayraklar atılır,
//   - --target=arm-none-eabi eklenir (int/pointer boyları ve önceden tanımlı makrolar doğru olsun),
//   - GCC'nin newlib başlık klasörleri -isystem olarak eklenir (GCC'nin kendi iç başlıkları hariç; clang'ınkiler kullanılır).
// Sonuç projenin .yonga/cdb/ klasörüne yazılır; özgün dosyaya dokunulmaz.
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

interface CdbEntry {
  directory: string;
  file: string;
  command?: string;
  arguments?: string[];
  output?: string;
}

const DROP = [/^--?specs=/, /^-fcyclomatic-complexity$/, /^-fcallgraph-info/, /^-fanalyzer/, /^-fdump-/, /^-fstack-usage$/, /^-flto=auto$/, /^-fno-lto$/, /^-mthumb-interwork$/];

/** Kabuk benzeri bölme: tırnaklar ve kaçışlı tırnaklar. */
export function splitCommand(cmd: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  let any = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]!;
    if (c === '\\' && (cmd[i + 1] === '"' || cmd[i + 1] === '\\') && q !== "'") {
      cur += cmd[++i];
      any = true;
    } else if (q) {
      if (c === q) q = null;
      else cur += c;
    } else if (c === '"' || c === "'") {
      q = c;
      any = true;
    } else if (/\s/.test(c)) {
      if (any || cur) out.push(cur);
      cur = '';
      any = false;
    } else cur += c;
  }
  if (any || cur) out.push(cur);
  return out;
}

function gccIncludeDirs(gcc: string): Promise<string[]> {
  return new Promise((resolve) => {
    const child = execFile(gcc, ['-xc', '-E', '-v', '-'], { timeout: 10_000, windowsHide: true, encoding: 'utf8' }, (_e, _o, stderr) => {
      const m = /#include <\.\.\.> search starts here:\r?\n([\s\S]*?)\r?\nEnd of search list/.exec(stderr ?? '');
      const dirs = (m?.[1] ?? '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/[\\/]lib[\\/]gcc[\\/]/i.test(l)) // GCC'nin kendi iç başlıkları clang'ınkilerle çakışır
        .map((l) => path.normalize(l));
      resolve(dirs);
    });
    child.stdin?.end();
  });
}

export async function prepareTidyDb(cdbPath: string, outDir: string, gccPath: string | null): Promise<{ dir: string; changed: number; cross: boolean }> {
  const entries = JSON.parse(readFileSync(cdbPath, 'utf8')) as CdbEntry[];
  const first = entries[0];
  const argv0 = first ? (first.arguments?.[0] ?? splitCommand(first.command ?? '')[0] ?? '') : '';
  const cross = /arm-none-eabi-(gcc|g\+\+|c\+\+)/i.test(argv0);
  const sys = cross && gccPath ? await gccIncludeDirs(gccPath) : [];
  let changed = 0;
  const out = entries.map((e) => {
    const args = e.arguments ?? splitCommand(e.command ?? '');
    const kept = args.filter((a, i) => i === 0 || !DROP.some((re) => re.test(a)));
    const extra = ['-Wno-unknown-warning-option', '-Wno-unused-command-line-argument'];
    if (cross && !kept.some((a) => a.startsWith('--target='))) extra.unshift('--target=arm-none-eabi');
    for (const d of sys) extra.push('-isystem', d);
    if (kept.length !== args.length || extra.length) changed++;
    return { directory: e.directory, file: e.file, arguments: [kept[0]!, ...extra, ...kept.slice(1)], ...(e.output ? { output: e.output } : {}) };
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'compile_commands.json'), JSON.stringify(out, null, 1));
  return { dir: outDir, changed, cross };
}

/** Veritabanındaki kaynak dosyalar (mutlak). */
export function cdbFiles(cdbPath: string): string[] {
  try {
    const entries = JSON.parse(readFileSync(cdbPath, 'utf8')) as CdbEntry[];
    return entries.map((e) => path.resolve(e.directory, e.file));
  } catch {
    return [];
  }
}
