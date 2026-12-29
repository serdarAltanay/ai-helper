// Ajanın araçları. Hepsi kodun bulunduğu geliştirici makinesinde çalışır; sunucu yalnızca çıkarım yapar.
// Araç adları ve şemaları OpenAI "function calling" biçimindedir.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { glob, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { CommandRecord, PermissionKind, RagSearchResult, TodoItem, ToolchainEntry, ToolDisplay } from '@yonga/protocol';
import type { ToolSpec } from './model.ts';
import type { ActionKind } from './permissions.ts';
import { classifyCommand } from './permissions.ts';
import type { PathGuard } from './paths.ts';
import type { Checkpoints } from './checkpoint.ts';
import { clip, decodeText, encodeText, type TextFile } from './text.ts';
import { unifiedDiff } from './diff.ts';
import { adaptPowerShell, ClixmlFilter } from './pwsh.ts';

export interface GateRequest {
  kind: PermissionKind;
  title: string;
  path?: string;
  command?: string;
  diff?: string;
  warning?: string;
  allowSession?: boolean;
}

export type GateResult = { ok: true } | { ok: false; message: string; denied: boolean };

export interface ToolContext {
  guard: PathGuard;
  turn: number;
  signal: AbortSignal;
  checkpoints: Checkpoints;
  /** Mutlak yol → okunduğu andaki mtime. Okunmamış dosya düzenlenemez. */
  readState: Map<string, number>;
  gate(action: ActionKind, req: GateRequest): Promise<GateResult>;
  onCommand(rec: CommandRecord): void;
  onTodo(items: TodoItem[]): void;
  /** Oturumun tam dökümünde (özetlenmiş kısımlar dahil) arama. */
  searchSession(query: string, limit: number): string;
  /** Bir turda yapılan dosya değişikliklerinin diff'i. */
  turnDiff(turn: number | null): string;
  commandTimeoutSec: number;
  newFileEol: '\n' | '\r\n';
  /** Doküman yetenekleri; yoksa doküman araçları sunulmaz. */
  docs?: DocsHooks;
  /** C/C++ projesi ortamı (araç zinciri); yoksa gömülü araçlar sunulmaz. */
  embedded?: EmbeddedEnv;
  /** Komutlar çalışırken PATH'in SONUNA eklenen araç klasörleri (PATH'te olmayan cmake, ninja, arm-none-eabi-gcc…). */
  extraPath: string[];
}

/** Araç sunumu için yetenekler: doküman kancaları, C/C++ projesi, clangd (kod gezinme), emülatör (simülasyon). */
export type Capability = 'docs' | 'cpp' | 'clangd' | 'sim' | 'review';

/** Gömülü araçların ortamı: oturum başında bir kez keşfedilir. */
export interface EmbeddedEnv {
  tools: ToolchainEntry[];
  /** Ajanın bu oturumda değiştirdiği dosyalar (göreli). */
  changedFiles(): string[];
}

/**
 * Doküman yetenekleri. Uygulama (apps/agent) sağlar; çekirdek bağımlılıksız kalır.
 * PDF/DOCX/XLSX ayrıştırma @yonga/documents paketinde, arama Gateway'dedir.
 */
export interface DocsHooks {
  read(abs: string, opts: { from?: number; to?: number }): Promise<{ text: string; kind: string; pages: number | null; warnings: string[] }>;
  writeDocx(markdown: string, title: string | undefined): Buffer;
  search(query: string, collections: string[] | undefined, k: number, signal: AbortSignal): Promise<RagSearchResult>;
}

export interface ToolOutcome {
  ok: boolean;
  denied?: boolean;
  output: string;
  display?: ToolDisplay;
}

export interface ToolDef {
  spec: ToolSpec;
  /** Plan modunda da sunulur. */
  readonly: boolean;
  /** Yalnızca doküman yetenekleri varsa sunulur. */
  requires?: Capability;
  title(args: Record<string, unknown>): string;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome>;
}

/** Arama ve listelemede atlanan klasörler. */
export const IGNORE_DIRS = new Set(['.git', '.svn', '.hg', '.yonga', '.ajan', 'node_modules', '.vs', '__pycache__']);

const MAX_READ_BYTES = 10 * 1024 * 1024;

export class ToolInputError extends Error {}

export function str(a: Record<string, unknown>, key: string, required: true): string;
export function str(a: Record<string, unknown>, key: string, required?: false): string | undefined;
export function str(a: Record<string, unknown>, key: string, required = false): string | undefined {
  const v = a[key];
  if (v === undefined || v === null || v === '') {
    if (required) throw new ToolInputError(`"${key}" parametresi gerekli`);
    return undefined;
  }
  if (typeof v !== 'string') throw new ToolInputError(`"${key}" metin olmalı`);
  return v;
}

export function num(a: Record<string, unknown>, key: string): number | undefined {
  const v = a[key];
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) throw new ToolInputError(`"${key}" sayı olmalı`);
  return Math.floor(n);
}

export const bool = (a: Record<string, unknown>, key: string) => a[key] === true || a[key] === 'true';

export const short = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Basit glob → RegExp: `*`, `**`, `?`, `{a,b}`. Yol ayracı `/`. */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  let inBrace = false;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      inBrace = true;
      re += '(?:';
    } else if (c === '}' && inBrace) {
      inBrace = false;
      re += ')';
    } else if (c === ',' && inBrace) re += '|';
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, process.platform === 'win32' ? 'i' : '');
}

async function readGate(ctx: ToolContext, abs: string): Promise<GateResult> {
  const inside = ctx.guard.isInside(abs);
  return ctx.gate(
    { kind: 'okuma', inside },
    { kind: 'okuma', title: `Proje dışını oku: ${abs}`, path: abs, warning: 'Bu yol proje klasörünün dışında.' },
  );
}

export function denied(g: Exclude<GateResult, { ok: true }>): ToolOutcome {
  return { ok: false, denied: g.denied, output: g.message };
}

/** Komut izni (izin motoru + tehlikeli komut uyarısı). İzin yoksa ret sonucu döner. */
export async function gatedCommand(ctx: ToolContext, command: string, title: string): Promise<{ ok: true } | ToolOutcome> {
  const cls = classifyCommand(command);
  const g = await ctx.gate(
    { kind: 'komut', command, cls },
    { kind: 'komut', title, command, warning: cls.dangerous ? `Tehlikeli komut: ${cls.dangerous}` : undefined, allowSession: !cls.dangerous },
  );
  return g.ok ? { ok: true } : denied(g);
}

export function loadText(abs: string): TextFile {
  const st = statSync(abs);
  if (st.isDirectory()) throw new ToolInputError('Bu bir klasör; list_dir kullan.');
  if (st.size > MAX_READ_BYTES) throw new ToolInputError(`Dosya çok büyük (${st.size} bayt).`);
  const tf = decodeText(readFileSync(abs));
  if (!tf) {
    if (/\.(pdf|docx|docm|xlsx|xlsm)$/i.test(abs)) throw new ToolInputError('Bu bir doküman dosyası; read_document ile oku.');
    throw new ToolInputError(`İkili dosya (${st.size} bayt); metin olarak işlenemez.`);
  }
  return tf;
}

/** Düzenlemeden önce: dosya bu oturumda okunmuş ve o zamandan beri değişmemiş olmalı. */
function checkFresh(ctx: ToolContext, abs: string): void {
  const seen = ctx.readState.get(abs);
  if (seen === undefined) throw new ToolInputError('Bu dosyayı değiştirmeden önce read_file ile oku.');
  if (statSync(abs).mtimeMs !== seen) throw new ToolInputError('Dosya okunduktan sonra değişmiş (sen veya kullanıcı). Önce yeniden oku.');
}

async function applyWrite(
  ctx: ToolContext,
  abs: string,
  oldFile: TextFile | null,
  newFile: TextFile,
  verb: string,
): Promise<ToolOutcome> {
  const rel = ctx.guard.rel(abs);
  const d = unifiedDiff(rel, oldFile?.text ?? null, newFile.text);
  if (oldFile && !d.diff) return { ok: true, output: 'Değişiklik yok: yeni içerik mevcut içerikle aynı.' };
  const bytes = encodeText(newFile); // kodlama hatası varsa izin sormadan önce ortaya çıksın
  const g = await ctx.gate(
    { kind: 'dosya', path: rel },
    { kind: 'dosya', title: oldFile ? `${rel} dosyasını değiştir` : `${rel} dosyasını oluştur`, path: rel, diff: d.diff },
  );
  if (!g.ok) return denied(g);
  ctx.checkpoints.before(ctx.turn, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, bytes);
  ctx.checkpoints.after(ctx.turn, rel);
  ctx.readState.set(abs, statSync(abs).mtimeMs);
  return {
    ok: true,
    output: `${rel} ${verb} (+${d.added} −${d.removed} satır).`,
    display: { kind: 'diff', path: rel, diff: d.diff, added: d.added, removed: d.removed, created: !oldFile },
  };
}

// ---------------------------------------------------------------- dosya araçları

const readFileTool: ToolDef = {
  readonly: true,
  spec: {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Bir metin dosyasını satır numaralarıyla okur. Büyük dosyalarda offset/limit ile parça parça oku. Bir dosyayı düzenlemeden önce mutlaka oku.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Proje köküne göre veya mutlak yol' },
          offset: { type: 'integer', description: 'Başlangıç satırı (1 tabanlı)' },
          limit: { type: 'integer', description: 'Okunacak satır sayısı (varsayılan 2000)' },
        },
        required: ['path'],
      },
    },
  },
  title: (a) => `Oku ${String(a.path ?? '')}`,
  async run(a, ctx) {
    const abs = ctx.guard.resolve(str(a, 'path', true));
    const g = await readGate(ctx, abs);
    if (!g.ok) return denied(g);
    if (!existsSync(abs)) return { ok: false, output: `Dosya bulunamadı: ${ctx.guard.rel(abs)}` };
    const tf = loadText(abs);
    const lines = tf.text.split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    const from = Math.max(1, num(a, 'offset') ?? 1);
    const count = Math.min(Math.max(1, num(a, 'limit') ?? 2000), 5000);
    const slice = lines.slice(from - 1, from - 1 + count);
    const body = slice
      .map((l, i) => `${String(from + i).padStart(6)}\t${l.length > 2000 ? `${l.slice(0, 2000)}…` : l}`)
      .join('\n');
    ctx.readState.set(abs, statSync(abs).mtimeMs);
    const notes: string[] = [];
    if (from > 1 || from - 1 + count < lines.length) notes.push(`satır ${from}-${Math.min(lines.length, from - 1 + count)} / ${lines.length}`);
    if (tf.encoding !== 'utf8') notes.push(`kodlama ${tf.encoding}`);
    if (tf.eol === '\r\n') notes.push('satır sonu CRLF (yazarken korunur)');
    if (lines.length === 0) return { ok: true, output: '[dosya boş]' };
    return { ok: true, output: (notes.length ? `[${notes.join(', ')}]\n` : '') + clip(body, 120_000) };
  },
};

const listDirTool: ToolDef = {
  readonly: true,
  spec: {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'Bir klasörün içeriğini listeler (klasörler önce, sonunda "/").',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Varsayılan: proje kökü' } },
      },
    },
  },
  title: (a) => `Listele ${String(a.path ?? '.')}`,
  async run(a, ctx) {
    const abs = ctx.guard.resolve(str(a, 'path') ?? '.');
    const g = await readGate(ctx, abs);
    if (!g.ok) return denied(g);
    if (!existsSync(abs)) return { ok: false, output: `Klasör bulunamadı: ${ctx.guard.rel(abs)}` };
    const entries = await readdir(abs, { withFileTypes: true });
    entries.sort((x, y) => Number(y.isDirectory()) - Number(x.isDirectory()) || x.name.localeCompare(y.name));
    const lines: string[] = [];
    for (const e of entries.slice(0, 500)) {
      if (e.isDirectory()) lines.push(`${e.name}/${IGNORE_DIRS.has(e.name) ? '  (aramalarda atlanır)' : ''}`);
      else {
        let size = '';
        try {
          size = `  ${(await stat(path.join(abs, e.name))).size} B`;
        } catch {
          /* erişilemiyor */
        }
        lines.push(e.name + size);
      }
    }
    if (entries.length > 500) lines.push(`… ve ${entries.length - 500} öğe daha`);
    return { ok: true, output: lines.join('\n') || '[boş klasör]' };
  },
};

const globTool: ToolDef = {
  readonly: true,
  spec: {
    type: 'function',
    function: {
      name: 'glob',
      description: 'Dosya adı deseniyle dosya bulur, ör. "**/*.c", "src/**/uart*.{c,h}". En son değişenler önce.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          path: { type: 'string', description: 'Aramanın başlayacağı klasör (varsayılan: kök)' },
        },
        required: ['pattern'],
      },
    },
  },
  title: (a) => `Dosya ara ${String(a.pattern ?? '')}`,
  async run(a, ctx) {
    const pattern = str(a, 'pattern', true);
    const base = ctx.guard.resolve(str(a, 'path') ?? '.');
    const g = await readGate(ctx, base);
    if (!g.ok) return denied(g);
    const found: { rel: string; mtime: number }[] = [];
    const exclude = (x: unknown) => IGNORE_DIRS.has(typeof x === 'string' ? path.basename(x) : (x as { name: string }).name);
    for await (const f of glob(pattern, { cwd: base, exclude: exclude as (p: string) => boolean })) {
      if (ctx.signal.aborted) break;
      const abs = path.resolve(base, f);
      try {
        const st = statSync(abs);
        if (st.isFile()) found.push({ rel: ctx.guard.rel(abs), mtime: st.mtimeMs });
      } catch {
        /* atla */
      }
      if (found.length >= 5000) break;
    }
    found.sort((x, y) => y.mtime - x.mtime);
    const shown = found.slice(0, 300).map((f) => f.rel);
    if (found.length > 300) shown.push(`… toplam ${found.length} dosya; deseni daralt.`);
    return { ok: true, output: shown.join('\n') || 'Eşleşen dosya yok.' };
  },
};

const grepTool: ToolDef = {
  readonly: true,
  spec: {
    type: 'function',
    function: {
      name: 'grep',
      description:
        'Dosya içeriklerinde düzenli ifade (JavaScript regex) arar. Sembol, register, makro veya hata metni bulmak için kullan.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Düzenli ifade' },
          path: { type: 'string', description: 'Dosya veya klasör (varsayılan: kök)' },
          glob: { type: 'string', description: 'Dosya filtresi, ör. "**/*.{c,h,cpp,hpp}"' },
          ignore_case: { type: 'boolean' },
          files_only: { type: 'boolean', description: 'Yalnızca dosya adlarını döndür' },
        },
        required: ['pattern'],
      },
    },
  },
  title: (a) => `Metin ara /${short(String(a.pattern ?? ''), 50)}/`,
  async run(a, ctx) {
    const pattern = str(a, 'pattern', true);
    let re: RegExp;
    try {
      re = new RegExp(pattern, bool(a, 'ignore_case') ? 'i' : '');
    } catch (err) {
      return { ok: false, output: `Geçersiz düzenli ifade: ${(err as Error).message}` };
    }
    const start = ctx.guard.resolve(str(a, 'path') ?? '.');
    const g = await readGate(ctx, start);
    if (!g.ok) return denied(g);
    if (!existsSync(start)) return { ok: false, output: `Yol bulunamadı: ${ctx.guard.rel(start)}` };
    const globRaw = str(a, 'glob');
    const filter = globRaw ? globToRegExp(globRaw.includes('/') ? globRaw : `**/${globRaw}`) : null;
    const filesOnly = bool(a, 'files_only');
    const deadline = Date.now() + 30_000;
    const out: string[] = [];
    const files: string[] = [];
    let scanned = 0;
    let truncated = false;

    const stack: string[] = [start];
    while (stack.length && !truncated) {
      if (ctx.signal.aborted || Date.now() > deadline) {
        truncated = true;
        break;
      }
      const cur = stack.pop()!;
      let st;
      try {
        st = await stat(cur);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        let names;
        try {
          names = await readdir(cur, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const e of names.sort((x, y) => y.name.localeCompare(x.name))) {
          if (e.isDirectory() && IGNORE_DIRS.has(e.name)) continue;
          if (e.isDirectory() || e.isFile()) stack.push(path.join(cur, e.name));
        }
        continue;
      }
      if (st.size > 2 * 1024 * 1024) continue;
      const rel = ctx.guard.rel(cur);
      if (filter && !filter.test(rel)) continue;
      let tf: TextFile | null;
      try {
        tf = decodeText(await readFile(cur));
      } catch {
        continue;
      }
      if (!tf) continue;
      scanned++;
      const lines = tf.text.split('\n');
      let hit = false;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.length > 4000 || !re.test(line)) continue;
        hit = true;
        if (filesOnly) break;
        out.push(`${rel}:${i + 1}: ${line.trim().slice(0, 300)}`);
        if (out.length >= 250) {
          truncated = true;
          break;
        }
      }
      if (hit) files.push(rel);
      if (filesOnly && files.length >= 500) truncated = true;
    }
    const body = filesOnly ? files.join('\n') : out.join('\n');
    const tail = truncated ? '\n[sonuçlar kısaltıldı; aramayı path/glob ile daralt]' : '';
    return { ok: true, output: (body || `Eşleşme yok (${scanned} dosya tarandı).`) + tail };
  },
};

const editFileTool: ToolDef = {
  readonly: false,
  spec: {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        'Dosyada birebir metin değiştirir. old_string dosyada tam olarak (girinti dahil) ve tek bir kez geçmeli; değilse daha fazla çevre satır ekle veya replace_all kullan. Önce read_file ile oku. Satır numarası önekini old_string\'e katma.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          old_string: { type: 'string', description: 'Değiştirilecek mevcut metin' },
          new_string: { type: 'string', description: 'Yeni metin' },
          replace_all: { type: 'boolean', description: 'Tüm eşleşmeleri değiştir' },
        },
        required: ['path', 'old_string', 'new_string'],
      },
    },
  },
  title: (a) => `Düzenle ${String(a.path ?? '')}`,
  async run(a, ctx) {
    const abs = ctx.guard.resolve(str(a, 'path', true));
    const problem = ctx.guard.writeProblem(abs);
    if (problem) return { ok: false, output: problem };
    if (!existsSync(abs)) return { ok: false, output: 'Dosya yok. Yeni dosya için write_file kullan.' };
    checkFresh(ctx, abs);
    const file = loadText(abs);
    const oldS = String(a.old_string ?? '').replace(/\r\n/g, '\n');
    const newS = String(a.new_string ?? '').replace(/\r\n/g, '\n');
    if (!oldS) return { ok: false, output: 'old_string boş olamaz.' };
    if (oldS === newS) return { ok: false, output: 'old_string ile new_string aynı.' };
    const count = file.text.split(oldS).length - 1;
    if (count === 0) {
      return {
        ok: false,
        output: 'old_string dosyada bulunamadı. Boşluk ve girinti dahil birebir olmalı; dosyayı yeniden okuyup tekrar dene.',
      };
    }
    if (count > 1 && !bool(a, 'replace_all')) {
      return { ok: false, output: `old_string ${count} yerde geçiyor. Benzersiz olması için çevre satır ekle veya replace_all: true kullan.` };
    }
    let text: string;
    if (bool(a, 'replace_all')) text = file.text.split(oldS).join(newS);
    else {
      const i = file.text.indexOf(oldS);
      text = file.text.slice(0, i) + newS + file.text.slice(i + oldS.length);
    }
    return applyWrite(ctx, abs, file, { ...file, text }, 'güncellendi');
  },
};

const writeFileTool: ToolDef = {
  readonly: false,
  spec: {
    type: 'function',
    function: {
      name: 'write_file',
      description:
        'Yeni dosya oluşturur veya bir dosyanın tamamını yazar. Var olan dosyada küçük değişiklikler için edit_file tercih et; var olan dosyanın üzerine yazmadan önce read_file ile oku.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
    },
  },
  title: (a) => `Yaz ${String(a.path ?? '')}`,
  async run(a, ctx) {
    const abs = ctx.guard.resolve(str(a, 'path', true));
    const problem = ctx.guard.writeProblem(abs);
    if (problem) return { ok: false, output: problem };
    const content = typeof a.content === 'string' ? a.content.replace(/\r\n/g, '\n') : '';
    let old: TextFile | null = null;
    if (existsSync(abs)) {
      checkFresh(ctx, abs);
      old = loadText(abs);
    }
    const next: TextFile = { text: content, encoding: old?.encoding ?? 'utf8', eol: old?.eol ?? ctx.newFileEol };
    return applyWrite(ctx, abs, old, next, old ? 'yeniden yazıldı' : 'oluşturuldu');
  },
};

// ---------------------------------------------------------------- komut

function killTree(pid: number): void {
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    /* zaten bitti */
  }
}

export interface ShellResult {
  exitCode: number | null;
  output: string;
  timedOut: boolean;
  durationMs: number;
  /** Windows'ta komuta yapılan PowerShell 5.1 uyarlamaları (`&&` çevirisi vb.). */
  adapted?: string[];
}

/** PATH'in sonuna ek klasörler (kullanıcının kendi PATH'i önceliklidir). */
export function envWith(extraPath: string[]): NodeJS.ProcessEnv | undefined {
  if (!extraPath.length) return undefined;
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...process.env, [key]: [process.env[key] ?? '', ...extraPath].filter(Boolean).join(path.delimiter) };
}

/** Kabuksuz süreç: argümanlar tırnaklama sorunu olmadan geçer (yerleşik analiz araçları için). */
export function runProcess(file: string, args: string[], cwd: string, timeoutSec: number, signal: AbortSignal, extraPath: string[] = []): Promise<ShellResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(file, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: envWith(extraPath), detached: process.platform !== 'win32' });
    collect(child, started, timeoutSec, signal, resolve);
  });
}

function collect(
  child: import('node:child_process').ChildProcessWithoutNullStreams | import('node:child_process').ChildProcessByStdio<null, import('node:stream').Readable, import('node:stream').Readable>,
  started: number,
  timeoutSec: number,
  signal: AbortSignal,
  resolve: (r: ShellResult) => void,
  clixml = false,
): void {
  let out = '';
  const errFilter = clixml ? new ClixmlFilter() : null;
  const LIMIT = 4 * 1024 * 1024;
  const decOut = new TextDecoder('utf-8');
  const decErr = new TextDecoder('utf-8');
  const take = (s: string) => {
    out += s;
    if (out.length > LIMIT) out = `[baş kısım atıldı]\n${out.slice(-LIMIT / 2)}`;
  };
  child.stdout.on('data', (b: Buffer) => take(decOut.decode(b, { stream: true })));
  child.stderr.on('data', (b: Buffer) => {
    const s = decErr.decode(b, { stream: true });
    take(errFilter ? errFilter.push(s) : s);
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    if (child.pid) killTree(child.pid);
  }, timeoutSec * 1000);
  const onAbort = () => child.pid && killTree(child.pid);
  signal.addEventListener('abort', onAbort, { once: true });
  let done = false;
  const finish = (code: number | null) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
    if (errFilter) take(errFilter.flush());
    resolve({ exitCode: code, output: out.replace(/\r\n/g, '\n'), timedOut, durationMs: Date.now() - started });
  };
  child.on('error', (err) => {
    take(`\n[başlatılamadı: ${err.message}]`);
    finish(null);
  });
  child.on('close', (code) => finish(code));
}

export function runShell(command: string, cwd: string, timeoutSec: number, signal: AbortSignal, extraPath: string[] = []): Promise<ShellResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const env = envWith(extraPath);
    let child;
    let adapted: string[] = [];
    if (process.platform === 'win32') {
      const a = adaptPowerShell(command);
      adapted = a.notes;
      // -EncodedCommand: tırnak/kaçış sorunları olmadan; çıktı UTF-8 (Türkçe karakterler bozulmasın).
      const script = [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        '$OutputEncoding = [System.Text.Encoding]::UTF8',
        "$ProgressPreference = 'SilentlyContinue'",
        a.command,
        '$__ok = $?; $__code = $LASTEXITCODE',
        'if ($__code -ne $null) { exit $__code } elseif (-not $__ok) { exit 1 } else { exit 0 }',
      ].join('\n');
      const encoded = Buffer.from(script, 'utf16le').toString('base64');
      child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        cwd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
      });
    } else {
      child = spawn('/bin/sh', ['-c', command], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env });
    }
    collect(child, started, timeoutSec, signal, (r) => resolve(adapted.length ? { ...r, adapted } : r), process.platform === 'win32');
  });
}

const runCommandTool: ToolDef = {
  readonly: true, // plan modunda yalnızca salt okunur komutlara izin verilir (izin motoru karar verir)
  spec: {
    type: 'function',
    function: {
      name: 'run_command',
      description:
        'Proje kökünde bir kabuk komutu çalıştırır (Windows\'ta PowerShell). Derleme, test, statik analiz, git sorguları için. Etkileşimli komutlar çalışmaz (stdin kapalı). Uzun süren işler için timeout_sec ver.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string' },
          timeout_sec: { type: 'integer', description: 'Varsayılan 300, en fazla 3600' },
        },
        required: ['command'],
      },
    },
  },
  title: (a) => `Komut ${short(String(a.command ?? ''), 90)}`,
  async run(a, ctx) {
    const command = str(a, 'command', true);
    const cls = classifyCommand(command);
    const g = await ctx.gate(
      { kind: 'komut', command, cls },
      {
        kind: 'komut',
        title: 'Komut çalıştır',
        command,
        warning: cls.dangerous ? `Tehlikeli komut: ${cls.dangerous}` : undefined,
        allowSession: !cls.dangerous,
      },
    );
    if (!g.ok) return denied(g);
    const timeout = Math.min(Math.max(1, num(a, 'timeout_sec') ?? ctx.commandTimeoutSec), 3600);
    const r = await runShell(command, ctx.guard.root, timeout, ctx.signal, ctx.extraPath);
    ctx.onCommand({ command, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.timedOut });
    const head =
      `Çıkış kodu: ${r.exitCode ?? 'yok'}${r.timedOut ? ` (zaman aşımı: ${timeout} sn)` : ''}${ctx.signal.aborted ? ' (kullanıcı durdurdu)' : ''}` +
      (r.adapted?.length ? `\n[Not: ${r.adapted.join('; ')}.]` : '');
    return {
      ok: r.exitCode === 0,
      output: `${head}\n${clip(r.output.trimEnd(), 30_000) || '[çıktı yok]'}`,
      display: { kind: 'command', command, exitCode: r.exitCode, output: clip(r.output.trimEnd(), 20_000), timedOut: r.timedOut },
    };
  },
};

// ---------------------------------------------------------------- görev listesi ve oturum belleği

const todoTool: ToolDef = {
  readonly: true,
  spec: {
    type: 'function',
    function: {
      name: 'todo_write',
      description:
        'Çok adımlı işlerde görev listesini yazar/günceller (tüm listeyi gönder). Kullanıcı ilerlemeyi buradan izler. Aynı anda tek görev "suruyor" olmalı.',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                status: { type: 'string', enum: ['bekliyor', 'suruyor', 'tamam'] },
              },
              required: ['text', 'status'],
            },
          },
        },
        required: ['items'],
      },
    },
  },
  title: () => 'Görev listesi',
  async run(a, ctx) {
    if (!Array.isArray(a.items)) throw new ToolInputError('"items" dizi olmalı');
    const items: TodoItem[] = a.items.slice(0, 50).map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const status = o.status === 'suruyor' || o.status === 'tamam' ? o.status : 'bekliyor';
      return { text: String(o.text ?? '').slice(0, 300), status };
    });
    ctx.onTodo(items);
    const done = items.filter((i) => i.status === 'tamam').length;
    return { ok: true, output: `Görev listesi güncellendi (${done}/${items.length} tamam).` };
  },
};

const sessionSearchTool: ToolDef = {
  readonly: true,
  spec: {
    type: 'function',
    function: {
      name: 'session_search',
      description:
        'Bu oturumun TAM dökümünde (bağlamdan özetlenerek çıkarılmış eski turlar dahil) arar: kullanıcının istekleri, senin yanıtların/önerilerin ve araç çağrıların. Kullanıcı "daha önce önerdiğin…", "geçen sefer yazdığın…" gibi bir şeye atıf yaptığında ve bağlamda göremediğinde kullan.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Aranacak kelimeler (hepsi geçmeli, büyük/küçük harf duyarsız)' },
          limit: { type: 'integer', description: 'En fazla sonuç (varsayılan 8)' },
        },
        required: ['query'],
      },
    },
  },
  title: (a) => `Oturumda ara "${short(String(a.query ?? ''), 40)}"`,
  async run(a, ctx) {
    return { ok: true, output: ctx.searchSession(str(a, 'query', true), Math.min(num(a, 'limit') ?? 8, 30)) };
  },
};

const sessionDiffTool: ToolDef = {
  readonly: true,
  spec: {
    type: 'function',
    function: {
      name: 'session_diff',
      description:
        'Bu oturumda senin yaptığın dosya değişikliklerini birebir gösterir (değişiklik öncesi → şimdiki hâl). turn verilmezse tüm turlar. Daha önce ne yazdığını kesin bilmen gerektiğinde kullan.',
      parameters: {
        type: 'object',
        properties: { turn: { type: 'integer', description: 'Tur numarası (isteğe bağlı)' } },
      },
    },
  },
  title: (a) => (a.turn ? `Değişiklikler (tur ${String(a.turn)})` : 'Oturum değişiklikleri'),
  async run(a, ctx) {
    return { ok: true, output: ctx.turnDiff(num(a, 'turn') ?? null) };
  },
};

// ---------------------------------------------------------------- dokümanlar

const DOC_EXT = /\.(pdf|docx|docm|xlsx|xlsm|md|markdown|txt|csv)$/i;
const MAX_DOC_BYTES = 300 * 1024 * 1024;

function parsePages(v: unknown): { from?: number; to?: number } {
  if (typeof v === 'number' && Number.isFinite(v)) return { from: v, to: v };
  if (typeof v !== 'string' || !v.trim()) return {};
  const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(v);
  if (!m) throw new ToolInputError('pages "12" ya da "12-20" biçiminde olmalı.');
  const from = Number(m[1]);
  const to = m[2] ? Number(m[2]) : from;
  if (to < from) throw new ToolInputError('pages aralığı ters.');
  return { from, to };
}

const readDocumentTool: ToolDef = {
  readonly: true,
  requires: 'docs',
  spec: {
    type: 'function',
    function: {
      name: 'read_document',
      description:
        'Yerel bir PDF, DOCX, XLSX veya Markdown dokümanını metne çevirerek okur (datasheet, başvuru kılavuzu, register haritası, şartname). ' +
        'PDF\'lerde sayfa işaretleri ve yer imlerinden bölüm yolu verilir; uzun PDF\'lerde pages ile aralık iste (önce ilk sayfalardaki içindekiler tablosuna bak). ' +
        'Tablolar Markdown tablosu olarak gelir. Kurumun ortak koleksiyonlarındaki dokümanlar için search_docs daha hızlıdır.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Proje köküne göre veya mutlak yol' },
          pages: { type: 'string', description: 'Yalnızca PDF: "12" veya "12-40". Verilmezse ilk 30 sayfa.' },
        },
        required: ['path'],
      },
    },
  },
  title: (a) => `Doküman oku ${String(a.path ?? '')}${a.pages ? ` (s. ${String(a.pages)})` : ''}`,
  async run(a, ctx) {
    const docs = ctx.docs!;
    const abs = ctx.guard.resolve(str(a, 'path', true));
    const g = await readGate(ctx, abs);
    if (!g.ok) return denied(g);
    if (!existsSync(abs)) return { ok: false, output: `Dosya bulunamadı: ${ctx.guard.rel(abs)}` };
    const st = statSync(abs);
    if (st.isDirectory()) throw new ToolInputError('Bu bir klasör; list_dir kullan.');
    if (st.size > MAX_DOC_BYTES) throw new ToolInputError(`Dosya çok büyük (${st.size} bayt).`);
    if (!DOC_EXT.test(abs)) throw new ToolInputError('Desteklenen türler: PDF, DOCX, XLSX, Markdown, TXT, CSV. Kaynak kod için read_file kullan.');
    let range = parsePages(a.pages);
    if (range.from === undefined && /\.pdf$/i.test(abs)) range = { from: 1, to: 30 };
    if (range.to !== undefined && range.from !== undefined && range.to - range.from >= 120) range.to = range.from + 119;
    const doc = await docs.read(abs, range);
    const head: string[] = [`${ctx.guard.rel(abs)} · ${doc.kind.toUpperCase()}`];
    if (doc.pages) {
      const to = Math.min(doc.pages, range.to ?? doc.pages);
      head.push(`${doc.pages} sayfa · gösterilen ${range.from ?? 1}-${to}`);
      if (to < doc.pages) head.push(`devamı için pages="${to + 1}-${Math.min(doc.pages, to + 30)}"`);
    }
    const notes = doc.warnings.length ? `\n[uyarı: ${doc.warnings.join('; ')}]` : '';
    return { ok: true, output: `[${head.join(' · ')}]${notes}\n\n${clip(doc.text || '[metin yok]', 120_000)}` };
  },
};

/**
 * Yeniden sıralama (reranker) puanı bu eşiğin altındaki parçalar ilgisiz sayılır. Qwen3-Reranker puanı 0–1 olasılıktır:
 * ölçümde ilgili parçalar 0,45–0,999, ilgisiz olanlar 0,001–0,004 aldı.
 */
export const RERANK_RELEVANCE_MIN = 0.05;

export const NO_RELEVANT_DOCS =
  'Bu soruyla ilgili belge bulunamadı: kurumun doküman koleksiyonlarında bu konu yok (en yakın parçalar bile ilgisiz). ' +
  'Bilgiyi belgeden aldığını söyleme; API, komut, register ya da değer uydurma. Kullanıcıya bu konuda belge olmadığını söyle ' +
  've gerekiyorsa ilgili kılavuzu/datasheet\'i Yönetim → Belgeler\'e eklemesini öner.';

/**
 * İlgisiz sonuçları ayırır (yeniden sıralama puanı eşiğin altında). Yeniden sıralama yoksa hiçbir parça elenmez;
 * hepsi yalnızca vektör benzerliğiyle bulunduysa (anahtar kelime eşleşmesi yok) "caution" döner: farklı dilde
 * yazılmış ilgili bir belge de olabilir, ilgisiz bir parça da.
 */
export function splitWeakHits(res: RagSearchResult): { hits: RagSearchResult['hits']; weak: RagSearchResult['hits']; caution: boolean } {
  if (res.modes.rerank) {
    return { hits: res.hits.filter((h) => h.score >= RERANK_RELEVANCE_MIN), weak: res.hits.filter((h) => h.score < RERANK_RELEVANCE_MIN), caution: false };
  }
  return { hits: res.hits, weak: [], caution: res.hits.every((h) => !h.via.includes('kelime')) };
}

const VECTOR_ONLY_NOTE =
  '[Dikkat: bu parçaların hiçbiri aranan kelimeleri içermiyor, yalnızca anlam benzerliğiyle bulundu. Soruyla gerçekten ' +
  'ilgili olup olmadığını kontrol et; ilgisizse kullanıcıya bu konuda belge bulunamadığını söyle ve bilgi uydurma.]\n\n';

const searchDocsTool: ToolDef = {
  readonly: true,
  requires: 'docs',
  spec: {
    type: 'function',
    function: {
      name: 'search_docs',
      description:
        'Kurumun ortak doküman koleksiyonlarında (Gateway: datasheet, başvuru kılavuzu, errata, kodlama standardı) arar ve ilgili parçaları kaynak bilgisiyle döndürür. ' +
        'Register adı, bit alanı, adres, zamanlama değeri veya kurum kuralı gerektiğinde TAHMİN ETMEDEN önce burada ara. Tam adlar (USART_CR1, RCC_APB1ENR) en iyi sonucu verir.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Aranacak terimler veya soru' },
          collections: { type: 'array', items: { type: 'string' }, description: 'Koleksiyon kimlikleri (boş: tümü)' },
          k: { type: 'integer', description: 'Sonuç sayısı (varsayılan 6, en fazla 12)' },
        },
        required: ['query'],
      },
    },
  },
  title: (a) => `Dokümanlarda ara "${short(String(a.query ?? ''), 50)}"`,
  async run(a, ctx) {
    const cols = Array.isArray(a.collections) ? a.collections.filter((x): x is string => typeof x === 'string') : undefined;
    const k = Math.min(12, Math.max(1, num(a, 'k') ?? 6));
    let res: RagSearchResult;
    try {
      res = await ctx.docs!.search(str(a, 'query', true), cols?.length ? cols : undefined, k, ctx.signal);
    } catch (err) {
      return { ok: false, output: `Doküman araması yapılamadı: ${(err as Error).message}` };
    }
    const notes = res.notes.length ? `[not: ${res.notes.join(' ')}]\n\n` : '';
    if (!res.hits.length) return { ok: true, output: `${notes}Sonuç yok. Farklı terimlerle (register/alan adı, İngilizce karşılık) yeniden dene.` };
    const { hits, weak, caution } = splitWeakHits(res);
    const weakList = weak.map((h) => `${h.documentName}${h.heading ? ` — ${short(h.heading, 60)}` : ''}`).join('; ');
    if (!hits.length) return { ok: true, output: `${notes}${NO_RELEVANT_DOCS}\n(En yakın ama ilgisiz parçalar: ${weakList})` };
    const weakNote = weak.length ? `\n\n(${weak.length} parça daha bulundu ama ilgisiz görünüyor, gösterilmedi: ${weakList})` : '';
    const body = hits
      .map((h, i) => {
        const pages = h.pageFrom ? `, s. ${h.pageFrom}${h.pageTo && h.pageTo !== h.pageFrom ? `–${h.pageTo}` : ''}` : '';
        return `[${i + 1}] ${h.documentName}${pages} (${h.collectionId})${h.heading ? ` — ${h.heading}` : ''}\n${h.text}`;
      })
      .join('\n\n---\n\n');
    return { ok: true, output: clip(`${notes}${caution ? VECTOR_ONLY_NOTE : ''}${body}${weakNote}\n\n(Kullanıcıya aktarırken doküman adı ve sayfa ile kaynak göster.)`, 60_000) };
  },
};

const writeDocxTool: ToolDef = {
  readonly: false,
  requires: 'docs',
  spec: {
    type: 'function',
    function: {
      name: 'write_docx',
      description:
        'Markdown içerikten Word belgesi (.docx) oluşturur: tasarım dokümanı, test raporu, inceleme notu, kullanıcı kılavuzu. ' +
        'Başlıklar (#, ##), listeler, tablolar, kod blokları, **kalın**, *italik*, `kod` ve bağlantılar desteklenir; görseller eklenmez. Var olan .docx dosyasının üzerine yazar.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '.docx ile biten yol (proje içinde)' },
          markdown: { type: 'string', description: 'Belgenin Markdown içeriği' },
          title: { type: 'string', description: 'Belge başlığı (ilk sayfada ve belge özelliklerinde)' },
        },
        required: ['path', 'markdown'],
      },
    },
  },
  title: (a) => `Word belgesi yaz ${String(a.path ?? '')}`,
  async run(a, ctx) {
    const abs = ctx.guard.resolve(str(a, 'path', true));
    if (!/\.docx$/i.test(abs)) throw new ToolInputError('Yol .docx ile bitmeli.');
    const problem = ctx.guard.writeProblem(abs);
    if (problem) return { ok: false, output: problem };
    const markdown = str(a, 'markdown', true).replace(/\r\n/g, '\n');
    const title = str(a, 'title');
    const bytes = ctx.docs!.writeDocx(markdown, title);
    const rel = ctx.guard.rel(abs);
    const exists = existsSync(abs);
    // İkili dosyanın diff'i yok: onay için Markdown kaynağı gösterilir.
    const d = unifiedDiff(`${rel} (Markdown kaynağı)`, null, (title ? `# ${title}\n\n` : '') + markdown);
    const g = await ctx.gate(
      { kind: 'dosya', path: rel },
      { kind: 'dosya', title: exists ? `${rel} belgesinin üzerine yaz` : `${rel} belgesini oluştur`, path: rel, diff: d.diff },
    );
    if (!g.ok) return denied(g);
    ctx.checkpoints.before(ctx.turn, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
    ctx.checkpoints.after(ctx.turn, rel);
    return {
      ok: true,
      output: `${rel} ${exists ? 'yeniden yazıldı' : 'oluşturuldu'} (${bytes.length} bayt, ${d.added} satır Markdown). Kullanıcı Word ile açıp kontrol etmeli.`,
      display: { kind: 'diff', path: rel, diff: d.diff, added: d.added, removed: 0, created: !exists },
    };
  },
};

/** Çekirdek araçlar. Gömülü araçlar embedded-tools.ts'de; ikisi registry.ts'de birleşir. */
export const CORE_TOOLS: ToolDef[] = [
  readFileTool,
  listDirTool,
  globTool,
  grepTool,
  editFileTool,
  writeFileTool,
  runCommandTool,
  todoTool,
  sessionSearchTool,
  sessionDiffTool,
  readDocumentTool,
  searchDocsTool,
  writeDocxTool,
];

export function isInputError(err: unknown): boolean {
  return err instanceof ToolInputError;
}
