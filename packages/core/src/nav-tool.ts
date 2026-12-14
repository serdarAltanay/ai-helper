// code_nav: clangd ile anlamsal kod gezinme. grep'ten farkı: makrolar, aşırı yüklemeler, ad alanları, şablonlar,
// typedef'ler ve başka çeviri birimlerindeki tanımlar derleyicinin gözüyle çözülür. Salt okunur.
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Diagnostic, NavAction, NavItem, ProjectSummary, ToolDisplay } from '@yonga/protocol';
import {
  cdbFiles,
  cleanHover,
  clangdFor,
  countDiagnostics,
  detectProject,
  findSymbolColumn,
  formatDiagnostics,
  LspError,
  prepareTidyDb,
  readSource,
  toolPath,
  type CallHit,
  type Clangd,
  type CodeLoc,
  type OutlineItem,
} from '@yonga/embedded';
import { clip } from './text.ts';
import { num, str, ToolInputError, type ToolContext, type ToolDef } from './tools.ts';

const ACTIONS: NavAction[] = ['definition', 'references', 'hover', 'outline', 'search', 'callers', 'callees', 'diagnostics'];
const LABEL: Record<NavAction, string> = {
  definition: 'Tanım',
  references: 'Başvurular',
  hover: 'Tip bilgisi',
  outline: 'Dosya taslağı',
  search: 'Sembol ara',
  callers: 'Çağıranlar',
  callees: 'Çağırdıkları',
  diagnostics: 'clangd tanılaması',
};
const VENDOR = /(^|\/)(Drivers|Middlewares|third[_-]?party|vendor|external|extern|CMSIS)\//i;
const MAX_ITEMS = 150;
const KEYWORDS = new Set(
  (
    'static inline extern const volatile constexpr consteval unsigned signed short long struct class enum union typedef using namespace ' +
    'void int char bool float double auto return if else for while do switch case default break continue goto sizeof template typename ' +
    'virtual override final public private protected friend explicit mutable register restrict noexcept nullptr true false new delete ' +
    'uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t size_t _Bool __attribute__ __weak __IO __I __O'
  ).split(' '),
);
/** Dizinin bitmesi için en çok bekleme (ilk açılışta büyük projelerde dizin dakikalar sürebilir). */
const INDEX_WAIT_MS = 45_000;

// ---------------------------------------------------------------- clangd hazırlığı

/** Uyarlanmış derleme veritabanı önbelleği (arm-none-eabi-gcc sorgusu pahalı): kök → kaynak mtime. */
const prepared = new Map<string, { stamp: number; dir: string }>();

async function session(ctx: ToolContext, p: ProjectSummary): Promise<{ c: Clangd; notes: string[] }> {
  const env = ctx.embedded!;
  const exe = toolPath(env.tools, 'clangd');
  if (!exe) {
    throw new ToolInputError(
      'clangd bulunamadı (LLVM ya da Visual Studio "C++ Clang araçları" ile gelir). Kurun ya da ~/.yonga/config.json "araclar": { "clangd": "<tam yol>" } ile yolunu verin. O zamana kadar grep ve read_file kullan.',
    );
  }
  const notes: string[] = [];
  const root = ctx.guard.root;
  const cdb = p.compileCommands ? path.join(root, p.compileCommands) : null;
  let cdbDir: string | null = null;
  let stamp = 0;
  let warm: string | null = null;
  if (cdb && existsSync(cdb)) {
    stamp = statSync(cdb).mtimeMs;
    const key = root.toLowerCase();
    const cached = prepared.get(key);
    if (cached && cached.stamp === stamp && existsSync(path.join(cached.dir, 'compile_commands.json'))) cdbDir = cached.dir;
    else {
      const r = await prepareTidyDb(cdb, path.join(root, '.yonga', 'cdb'), toolPath(env.tools, 'arm-none-eabi-gcc'));
      cdbDir = r.dir;
      prepared.set(key, { stamp, dir: r.dir });
      if (r.cross && !toolPath(env.tools, 'arm-none-eabi-gcc')) notes.push('arm-none-eabi-gcc bulunamadı: newlib başlıkları eklenemedi, bazı başlıklar çözülemeyebilir.');
    }
    const files = cdbFiles(cdb).filter((f) => ctx.guard.isInside(f) && existsSync(f));
    warm = files.find((f) => !VENDOR.test(ctx.guard.rel(f))) ?? files[0] ?? null;
  } else {
    notes.push(
      'compile_commands.json yok: clangd varsayılan bayraklarla çalışıyor; include yolları ve tanımlar bilinmediği için sonuçlar eksik olabilir ve proje geneli başvurular bulunamaz (CMake: -DCMAKE_EXPORT_COMPILE_COMMANDS=ON).',
    );
  }
  try {
    const c = await clangdFor({ clangd: exe, root, cdbDir, warmupFile: warm, cdbStamp: stamp });
    return { c, notes };
  } catch (err) {
    throw new ToolInputError((err as Error).message);
  }
}

// ---------------------------------------------------------------- yardımcılar

class SourceCache {
  private readonly files = new Map<string, string[] | null>();
  lines(file: string): string[] | null {
    const key = file.toLowerCase();
    if (!this.files.has(key)) {
      try {
        this.files.set(key, readSource(file).replace(/\r\n/g, '\n').split('\n'));
      } catch {
        this.files.set(key, null);
      }
    }
    return this.files.get(key)!;
  }
  line(file: string, n: number): string {
    return (this.lines(file)?.[n - 1] ?? '').trim();
  }
}

function relOf(ctx: ToolContext, abs: string): string {
  return ctx.guard.isInside(abs) ? ctx.guard.rel(abs) : abs.split(path.sep).join('/');
}

interface Target {
  file: string;
  line: number;
  col: number;
  /** Kullanıcıya gösterilecek ad. */
  name: string;
  /** Birden çok eşleşme vardı (ilki kullanıldı). */
  others: string[];
}

/** Sembolün konumu: file+line verildiyse satırda aranır; yalnız file ise dosya taslağında; hiçbiri yoksa projede. */
async function resolveTarget(ctx: ToolContext, c: Clangd, src: SourceCache, a: Record<string, unknown>, signal: AbortSignal): Promise<Target> {
  const symbol = str(a, 'symbol');
  const fileArg = str(a, 'file');
  const lineArg = num(a, 'line');
  if (!symbol && !(fileArg && lineArg)) throw new ToolInputError('symbol ver (ör. "uart_write" ya da "ns::Sinif::metot"); yerel değişkenler için file ve line da gerekli.');

  if (fileArg) {
    const abs = ctx.guard.resolve(fileArg);
    if (!existsSync(abs)) throw new ToolInputError(`Dosya yok: ${fileArg}`);
    const lines = src.lines(abs);
    if (!lines) throw new ToolInputError(`${fileArg} okunamadı.`);
    if (lineArg) {
      if (lineArg < 1 || lineArg > lines.length) throw new ToolInputError(`${fileArg} ${lines.length} satır; ${lineArg}. satır yok.`);
      if (!symbol) {
        // Sembol verilmediyse satırdaki ilk anahtar sözcük olmayan ad (ör. "static void uart_write(" → uart_write).
        const text = lines[lineArg - 1]!.replace(/\/\/.*$|\/\*.*?\*\//g, '');
        const re = /[A-Za-z_]\w*/g;
        for (let m = re.exec(text); m; m = re.exec(text)) {
          if (!KEYWORDS.has(m[0])) return { file: abs, line: lineArg, col: m.index + 1, name: m[0], others: [] };
        }
        throw new ToolInputError(`${fileArg}:${lineArg} satırında sembol yok; symbol ver.`);
      }
      // Model satır numarasını bir iki satır kaydırabilir: yakın satırlara da bak.
      for (const d of [0, -1, 1, -2, 2, -3, 3]) {
        const n = lineArg + d;
        if (n < 1 || n > lines.length) continue;
        const col = findSymbolColumn(lines[n - 1]!, symbol);
        if (col) return { file: abs, line: n, col, name: symbol, others: [] };
      }
      throw new ToolInputError(`${fileArg}:${lineArg} civarında "${symbol}" yok. Satır: ${lines[lineArg - 1]!.trim()}`);
    }
    // Yalnız dosya: önce taslaktaki tanım, yoksa ilk geçtiği yer.
    const short = symbol!.split('::').pop()!;
    const items = await c.outline(abs, signal).catch(() => [] as OutlineItem[]);
    const hit = items.find((i) => i.name === short || i.name === symbol || i.name.endsWith(`::${short}`));
    if (hit) {
      const col = findSymbolColumn(lines[hit.line - 1] ?? '', short);
      if (col) return { file: abs, line: hit.line, col, name: symbol!, others: [] };
    }
    for (let i = 0; i < lines.length; i++) {
      const col = findSymbolColumn(lines[i]!, short);
      if (col) return { file: abs, line: i + 1, col, name: symbol!, others: [] };
    }
    throw new ToolInputError(`${fileArg} içinde "${symbol}" geçmiyor.`);
  }

  // Projede ara (arka plan dizini gerekir).
  const parts = symbol!.split('::');
  const short = parts.pop()!;
  const scope = parts.join('::');
  const hits = await c.searchSymbols(symbol!, signal);
  const exact = hits.filter((h) => h.name === short && (!scope || (h.container ?? '').endsWith(scope)));
  if (!exact.length) {
    const near = hits.slice(0, 10).map((h) => `${h.container ? `${h.container}::` : ''}${h.name} (${h.kind}, ${relOf(ctx, h.loc.file)}:${h.loc.line})`);
    throw new ToolInputError(
      near.length
        ? `"${symbol}" adında sembol yok. Benzerleri: ${near.join('; ')}`
        : `"${symbol}" bulunamadı. Yerel değişken ya da parametreyse file ve line ver; dosya derleme veritabanında değilse clangd onu dizine almaz.`,
    );
  }
  // Proje içindekiler önce.
  exact.sort((x, y) => Number(ctx.guard.isInside(y.loc.file)) - Number(ctx.guard.isInside(x.loc.file)));
  const first = exact[0]!;
  return {
    file: first.loc.file,
    line: first.loc.line,
    col: first.loc.col,
    name: `${first.container ? `${first.container}::` : ''}${first.name}`,
    others: exact.slice(1, 8).map((h) => `${h.container ? `${h.container}::` : ''}${h.name} (${h.kind}, ${relOf(ctx, h.loc.file)}:${h.loc.line})`),
  };
}

function navItem(ctx: ToolContext, src: SourceCache, l: CodeLoc, label?: string): NavItem {
  return { file: relOf(ctx, l.file), line: l.line, text: clip(src.line(l.file, l.line), 200), ...(label ? { label } : {}) };
}

/** Konum listesini dosyaya göre gruplanmış metin olarak yazar. */
function listByFile(items: NavItem[]): string {
  const groups = new Map<string, NavItem[]>();
  for (const it of items) {
    const g = groups.get(it.file) ?? [];
    g.push(it);
    groups.set(it.file, g);
  }
  const out: string[] = [];
  for (const [file, list] of groups) {
    out.push(file);
    for (const it of list) out.push(`  ${String(it.line).padStart(5)}: ${it.text}`);
  }
  return out.join('\n');
}

/** Kısa tanımların gövdesi (en çok 40 satır), modelin dosyayı ayrıca açmasına gerek kalmasın. */
async function definitionBody(c: Clangd, src: SourceCache, l: CodeLoc, signal: AbortSignal): Promise<string | null> {
  const items = await c.outline(l.file, signal).catch(() => [] as OutlineItem[]);
  const it = items.find((i) => i.line === l.line);
  const lines = src.lines(l.file);
  if (!it || !lines || it.endLine - it.startLine > 40) return null;
  const out: string[] = [];
  for (let n = it.startLine; n <= it.endLine; n++) out.push(`${String(n).padStart(5)}\t${lines[n - 1] ?? ''}`);
  return out.join('\n');
}

const sameLoc = (x: CodeLoc, y: CodeLoc) => x.line === y.line && x.file.toLowerCase() === y.file.toLowerCase();

/**
 * Konumdaki bildirim bir tanım mı? (fonksiyon gövdesi, ilk değer atanmış ya da extern olmayan değişken, tip tanımı)
 * clangd hangisinin tanım olduğunu ayrıca söylemez; dosya taslağındaki aralığın metnine bakılır.
 */
async function isDefinitionSite(c: Clangd, src: SourceCache, l: CodeLoc, signal: AbortSignal): Promise<boolean> {
  const items = await c.outline(l.file, signal).catch(() => [] as OutlineItem[]);
  const it = items.find((i) => i.line === l.line);
  const lines = src.lines(l.file);
  const text = it && lines ? lines.slice(it.startLine - 1, it.endLine).join('\n') : src.line(l.file, l.line);
  if (/\bextern\b/.test(text)) return false;
  if (text.includes('{') || text.includes('=')) return true;
  return !text.includes('('); // gövdesiz fonksiyon prototipi bildirimdir; düz değişken tanımdır
}

/**
 * Tanım ve (ayrıysa) bildirim. clangd'nin "definition" isteği tanımın üzerindeyken bildirime, bildirimin
 * üzerindeyken tanıma, kullanım yerindeyken tanıma gider; iki istekle hangisinin hangisi olduğu çıkarılır.
 */
async function definitionAndDeclaration(c: Clangd, src: SourceCache, at: CodeLoc, signal: AbortSignal): Promise<{ def: CodeLoc; decl: CodeLoc | null } | null> {
  const d = (await c.definition(at.file, at.line, at.col, signal))[0];
  if (!d) return null;
  if (sameLoc(d, at)) return { def: d, decl: null };
  const back = (await c.definition(d.file, d.line, d.col, signal))[0] ?? null;
  if (back && sameLoc(back, at)) {
    // Sorgu konumu ile d bir tanım/bildirim çifti.
    return (await isDefinitionSite(c, src, at, signal)) ? { def: at, decl: d } : { def: d, decl: at };
  }
  // Sorgu bir kullanım yeri: d tanım, d'den geri gidilen yer bildirim.
  return { def: d, decl: back && !sameLoc(back, d) ? back : null };
}

function callsText(ctx: ToolContext, src: SourceCache, calls: CallHit[], dir: 'callers' | 'callees'): { text: string; items: NavItem[] } {
  const items: NavItem[] = [];
  const out: string[] = [];
  for (const cl of calls) {
    const where = `${relOf(ctx, cl.loc.file)}:${cl.loc.line}`;
    out.push(`${cl.name}  (${cl.kind}, ${where})${dir === 'callers' ? ` — ${cl.sites.length} çağrı` : ''}`);
    items.push({ file: relOf(ctx, cl.loc.file), line: cl.loc.line, text: clip(src.line(cl.loc.file, cl.loc.line), 200), label: cl.name });
    for (const s of cl.sites.slice(0, 6)) out.push(`  ${relOf(ctx, cl.sitesFile)}:${s}: ${clip(src.line(cl.sitesFile, s), 160)}`);
    if (cl.sites.length > 6) out.push(`  … ${cl.sites.length - 6} çağrı daha`);
  }
  return { text: out.join('\n'), items };
}

async function indexNote(c: Clangd, signal: AbortSignal): Promise<string | null> {
  const ready = await c.waitIndex(INDEX_WAIT_MS, signal);
  if (ready) return null;
  const s = c.indexState();
  return `clangd proje dizinini hâlâ oluşturuyor${s.percentage !== null ? ` (%${s.percentage}${s.message ? `, ${s.message}` : ''})` : ''}; proje geneli sonuçlar eksik olabilir. Biraz sonra tekrar dene (dizin diske yazılır, sonraki oturumlarda hızlı açılır).`;
}

// ---------------------------------------------------------------- araç

export const navTool: ToolDef = {
  readonly: true,
  requires: 'clangd',
  spec: {
    type: 'function',
    function: {
      name: 'code_nav',
      description:
        'clangd ile C/C++ kod gezinme (derleyicinin gözüyle; makro, typedef, aşırı yükleme, ad alanı ve başka .c/.cpp dosyalarındaki tanımlar doğru çözülür). Sembol aramak, tanımını ya da kullanımlarını bulmak için grep yerine bunu kullan. action:\n' +
        '- definition: tanımı ve bildirimi (kısa fonksiyonların gövdesiyle)\n' +
        '- references: projedeki tüm kullanımları\n' +
        '- hover: tip, yapı alanının ofseti/boyutu/hizalaması, sizeof, makro değeri ve açılımı, imza ve belge yorumu\n' +
        '- outline: dosyadaki fonksiyon, tip ve değişkenler (satır aralıklarıyla) — file gerekli\n' +
        '- search: ada göre proje geneli sembol arama (kısmi ad olur)\n' +
        '- callers: fonksiyonu çağıran fonksiyonlar ve çağrı satırları (ör. bir ISR\'den hangi yollar çağrılıyor)\n' +
        '- callees: fonksiyonun çağırdığı fonksiyonlar\n' +
        '- diagnostics: dosyanın derleyici hata/uyarıları (derlemeden, hızlı) — file gerekli\n' +
        'symbol ile sembolü ver ("uart_write", "ns::Sinif::metot"). Aynı adlı birden çok sembol ya da yerel değişken için file ve line ile konumu belirt.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ACTIONS },
          symbol: { type: 'string', description: 'Sembol adı; search için arama metni' },
          file: { type: 'string', description: 'Dosya (outline ve diagnostics için gerekli; diğerlerinde sembolün geçtiği dosya)' },
          line: { type: 'integer', description: 'Sembolün geçtiği satır (1 tabanlı)' },
        },
        required: ['action'],
      },
    },
  },
  title: (a) => {
    const act = ACTIONS.includes(a.action as NavAction) ? LABEL[a.action as NavAction] : 'Kod gezinme';
    const what = typeof a.symbol === 'string' && a.symbol ? a.symbol : typeof a.file === 'string' ? a.file : '';
    return `${act}${what ? `: ${what}` : ''}`;
  },
  async run(a, ctx) {
    const action = str(a, 'action', true) as NavAction;
    if (!ACTIONS.includes(action)) throw new ToolInputError(`action şunlardan biri olmalı: ${ACTIONS.join(', ')}`);
    const p = detectProject(ctx.guard.root);
    const { c, notes } = await session(ctx, p);
    const src = new SourceCache();
    const signal = ctx.signal;
    const display = (items: NavItem[], total: number, target: string | null, text: string | null = null): ToolDisplay => ({
      kind: 'nav',
      action,
      target,
      items: items.slice(0, MAX_ITEMS),
      total,
      text,
      note: notes.length ? notes.join(' ') : null,
    });
    const withNotes = (s: string) => clip(`${s}${notes.length ? `\n\n[not: ${notes.join(' ')}]` : ''}`, 40_000);

    try {
      // ------------------------------------------------ dosya düzeyinde
      if (action === 'outline' || action === 'diagnostics') {
        const f = str(a, 'file');
        if (!f) throw new ToolInputError(`${action} için file ver.`);
        const abs = ctx.guard.resolve(f);
        if (!existsSync(abs)) throw new ToolInputError(`Dosya yok: ${f}`);
        const rel = relOf(ctx, abs);
        if (action === 'outline') {
          const items = await c.outline(abs, signal);
          if (!items.length) return { ok: true, output: withNotes(`${rel}: sembol yok.`), display: display([], 0, rel) };
          const lines = items.map((i) => `${'  '.repeat(i.depth)}${i.startLine === i.endLine ? `${i.line}` : `${i.startLine}-${i.endLine}`}  ${i.kind} ${i.name}${i.detail ? `  ${i.detail}` : ''}`);
          const nav = items.map((i) => ({ file: rel, line: i.line, text: i.detail ?? '', label: `${i.kind} ${i.name}`, depth: i.depth }));
          return { ok: true, output: withNotes(`${rel} — ${items.length} sembol:\n${lines.join('\n')}`), display: display(nav, items.length, rel) };
        }
        const ds = await c.diagnostics(abs, 60_000, signal);
        if (!ds) throw new ToolInputError('clangd 60 sn içinde tanılama üretmedi (dosya derleme veritabanında değil ya da çok büyük olabilir).');
        const diags: Diagnostic[] = ds.map((d) => ({ file: rel, line: d.line, col: d.col, severity: d.severity, message: d.message, code: d.code, tool: d.source }));
        const cnt = countDiagnostics(diags);
        const check: ToolDisplay = {
          kind: 'check',
          what: 'analiz',
          command: `clangd ${rel}`,
          exitCode: null,
          ok: cnt.errors === 0,
          timedOut: false,
          durationMs: 0,
          errors: cnt.errors,
          warnings: cnt.warnings,
          diagnostics: diags,
          memory: null,
          tests: null,
          output: '',
        };
        return {
          ok: true,
          output: withNotes(`clangd tanılaması ${rel}: ${cnt.errors} hata, ${cnt.warnings} uyarı${diags.length ? `\n\n${formatDiagnostics(diags, 80)}` : '\nBulgu yok.'}`),
          display: check,
        };
      }

      // ------------------------------------------------ proje geneli: dizin gerekir
      const idx = action === 'hover' ? null : await indexNote(c, signal);
      if (idx) notes.push(idx);

      if (action === 'search') {
        const q = str(a, 'symbol', true);
        const hits = await c.searchSymbols(q, signal);
        hits.sort((x, y) => Number(ctx.guard.isInside(y.loc.file)) - Number(ctx.guard.isInside(x.loc.file)));
        const items = hits.map((h) => navItem(ctx, src, h.loc, `${h.kind} ${h.container ? `${h.container}::` : ''}${h.name}`));
        const text = items.slice(0, 80).map((i) => `${i.label}  ${i.file}:${i.line}`);
        return {
          ok: true,
          output: withNotes(hits.length ? `"${q}" için ${hits.length} sembol${hits.length > 80 ? ' (ilk 80)' : ''}:\n${text.join('\n')}` : `"${q}" için sembol bulunamadı.`),
          display: display(items, hits.length, q),
        };
      }

      const t = await resolveTarget(ctx, c, src, a, signal);
      if (t.others.length) notes.push(`Aynı adlı başka semboller de var (ilki kullanıldı): ${t.others.join('; ')}. Farklıysa file ve line ile seç.`);
      const at = `${relOf(ctx, t.file)}:${t.line}`;

      if (action === 'hover') {
        const h = await c.hover(t.file, t.line, t.col, signal);
        const text = h ? cleanHover(h) : null;
        return {
          ok: !!text,
          output: withNotes(text ? `${t.name} (${at}):\n${text}` : `${at} konumunda "${t.name}" için bilgi yok.`),
          display: display([navItem(ctx, src, { file: t.file, line: t.line, col: t.col })], 1, t.name, text),
        };
      }

      if (action === 'definition') {
        const r = await definitionAndDeclaration(c, src, { file: t.file, line: t.line, col: t.col }, signal);
        if (!r) return { ok: false, output: withNotes(`"${t.name}" için tanım bulunamadı (${at}).`), display: display([], 0, t.name) };
        const all: { l: CodeLoc; kind: string }[] = [{ l: r.def, kind: r.decl ? 'tanım' : 'tanım (ayrı bildirim yok)' }];
        if (r.decl) all.push({ l: r.decl, kind: 'bildirim' });
        const parts = all.map((x) => `${x.kind}: ${relOf(ctx, x.l.file)}:${x.l.line}  ${src.line(x.l.file, x.l.line)}`);
        const body = await definitionBody(c, src, r.def, signal);
        const items = all.map((x) => navItem(ctx, src, x.l, x.kind));
        return { ok: true, output: withNotes(`${t.name}\n${parts.join('\n')}${body ? `\n\n${body}` : ''}`), display: display(items, items.length, t.name) };
      }

      if (action === 'references') {
        const refs = await c.references(t.file, t.line, t.col, signal);
        refs.sort((x, y) => Number(ctx.guard.isInside(y.file)) - Number(ctx.guard.isInside(x.file)) || x.file.localeCompare(y.file) || x.line - y.line);
        const items = refs.map((l) => navItem(ctx, src, l));
        const files = new Set(items.map((i) => i.file)).size;
        const shown = items.slice(0, MAX_ITEMS);
        return {
          ok: true,
          output: withNotes(
            refs.length
              ? `${t.name}: ${refs.length} başvuru, ${files} dosyada${refs.length > MAX_ITEMS ? ` (ilk ${MAX_ITEMS})` : ''}:\n${listByFile(shown)}`
              : `${t.name} için başvuru bulunamadı (${at}).`,
          ),
          display: display(items, refs.length, t.name),
        };
      }

      // callers / callees
      if (!c.supportsCallHierarchy) throw new ToolInputError('Bu clangd sürümü çağrı hiyerarşisini desteklemiyor; references kullan.');
      const r = action === 'callers' ? await c.callers(t.file, t.line, t.col, signal) : await c.callees(t.file, t.line, t.col, signal);
      if (!r.target) return { ok: false, output: withNotes(`${at} konumunda fonksiyon yok ("${t.name}").`), display: display([], 0, t.name) };
      const { text, items } = callsText(ctx, src, r.calls, action);
      const head = action === 'callers' ? `${r.target} fonksiyonunu çağıranlar (${r.calls.length}):` : `${r.target} fonksiyonunun çağırdıkları (${r.calls.length}):`;
      return { ok: true, output: withNotes(r.calls.length ? `${head}\n${text}` : `${head} yok.`), display: display(items, items.length, r.target) };
    } catch (err) {
      if (err instanceof LspError) throw new ToolInputError(`clangd: ${err.message}`);
      throw err;
    }
  },
};
