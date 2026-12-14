// clangd ile kod gezinme: tanım, başvurular, tip/boyut bilgisi, dosya taslağı, sembol arama, çağrı hiyerarşisi,
// tek dosya tanılaması. Proje başına tek bir clangd süreci açılır ve oturumlar arasında paylaşılır; 10 dakika
// kullanılmazsa kapanır. Arka plan dizini (tüm proje başvuruları için) derleme veritabanının yanına,
// projenin .yonga/cdb/.cache/clangd klasörüne yazılır; proje dosyalarına dokunulmaz.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LspConnection, LspError } from './lsp.ts';

export { LspError } from './lsp.ts';

// ------------------------------------------------------------------ LSP tipleri (kullanılan kadarı)

interface Position {
  line: number;
  character: number;
}
interface Range {
  start: Position;
  end: Position;
}
interface Location {
  uri: string;
  range: Range;
}
interface LocationLink {
  targetUri: string;
  targetRange: Range;
  targetSelectionRange: Range;
}
interface DocumentSymbol {
  name: string;
  detail?: string;
  kind: number;
  range: Range;
  selectionRange: Range;
  children?: DocumentSymbol[];
}
interface SymbolInformation {
  name: string;
  kind: number;
  containerName?: string;
  location: Location;
  score?: number;
}
interface CallHierarchyItem {
  name: string;
  kind: number;
  detail?: string;
  uri: string;
  range: Range;
  selectionRange: Range;
}
interface LspDiagnostic {
  range: Range;
  severity?: number;
  code?: string | number;
  source?: string;
  message: string;
}

// ------------------------------------------------------------------ dışa açık tipler

/** Konum: mutlak dosya yolu, 1 tabanlı satır ve sütun. */
export interface CodeLoc {
  file: string;
  line: number;
  col: number;
}

export interface SymbolHit {
  name: string;
  kind: string;
  container: string | null;
  loc: CodeLoc;
}

export interface OutlineItem {
  name: string;
  kind: string;
  detail: string | null;
  /** Seçim (ad) satırı. */
  line: number;
  /** Tanımın kapsadığı aralık (dönüş tipi ve gövde dahil). */
  startLine: number;
  endLine: number;
  depth: number;
}

export interface CallHit {
  /** Çağıran (callers) ya da çağrılan (callees) fonksiyon. */
  name: string;
  kind: string;
  detail: string | null;
  loc: CodeLoc;
  /** Çağrı noktalarının satırları (callers: çağıranın dosyasında; callees: sorgulanan fonksiyonun dosyasında). */
  sites: number[];
  sitesFile: string;
}

export interface ClangdDiag {
  line: number;
  col: number;
  severity: 'hata' | 'uyari' | 'not';
  message: string;
  code: string | null;
  source: string;
}

const KINDS: Record<number, string> = {
  1: 'dosya',
  2: 'modül',
  3: 'ad alanı',
  4: 'paket',
  5: 'sınıf/yapı',
  6: 'metot',
  7: 'özellik',
  8: 'alan',
  9: 'yapıcı',
  10: 'enum',
  11: 'arayüz',
  12: 'fonksiyon',
  13: 'değişken',
  14: 'sabit',
  15: 'makro', // clangd makroları String türüyle bildirir
  16: 'sayı',
  17: 'bool',
  18: 'dizi',
  19: 'nesne',
  20: 'anahtar',
  21: 'null',
  22: 'enum değeri',
  23: 'yapı',
  24: 'olay',
  25: 'operatör',
  26: 'şablon parametresi',
};
export const symbolKind = (k: number) => KINDS[k] ?? `tür ${k}`;

const toUri = (abs: string) => pathToFileURL(abs).href;

export function fromUri(uri: string): string {
  try {
    return path.resolve(fileURLToPath(uri));
  } catch {
    return uri;
  }
}

const loc = (uri: string, p: Position): CodeLoc => ({ file: fromUri(uri), line: p.line + 1, col: p.character + 1 });

/** Bir olay (bildirim) ya da süre dolana kadar bekler. */
function waitFor(waiters: Set<() => void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      waiters.delete(done);
      resolve();
    };
    const t = setTimeout(done, Math.max(20, ms));
    waiters.add(done);
  });
}

function languageId(file: string): string {
  return /\.(c|h)$/i.test(file) ? 'c' : 'cpp';
}

/** clangd'nin hover Markdown'u: "---" ayraçları ve fazla boş satırlar atılır, başlıktaki ### kaldırılır. */
export function cleanHover(md: string): string {
  return md
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim() !== '---')
    .map((l) => l.replace(/^###\s+/, '').replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Dosya metni (UTF-8; geçersiz baytlarda latin1). Konumlar UTF-16 birimidir, JS dizgileriyle aynı. */
export function readSource(file: string): string {
  const b = readFileSync(file);
  const t = b.toString('utf8');
  return t.includes('�') ? b.toString('latin1') : t;
}

/**
 * Satırdaki sembolün sütunu (1 tabanlı). Nitelikli adlarda (ns::Sinif::f) son parça aranır; tam kelime eşleşmesi.
 * occurrence: satırda birden çok geçiyorsa kaçıncısı.
 */
export function findSymbolColumn(lineText: string, symbol: string, occurrence = 1): number | null {
  const name = symbol.split('::').pop()!.replace(/\(.*$/, '').trim();
  if (!name) return null;
  const re = new RegExp(`(?<![A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\~]/g, '\\$&')}(?![A-Za-z0-9_])`, 'g');
  let n = 0;
  for (let m = re.exec(lineText); m; m = re.exec(lineText)) if (++n === occurrence) return m.index + 1;
  return null;
}

// ------------------------------------------------------------------ clangd oturumu

export interface ClangdOptions {
  clangd: string;
  /** Proje kökü. */
  root: string;
  /** compile_commands.json'un bulunduğu klasör (uyarlanmış kopya: .yonga/cdb). Yoksa clangd varsayılan bayraklarla çalışır. */
  cdbDir: string | null;
  /** Dizini tetiklemek için ilk açılacak dosya (derleme veritabanından). */
  warmupFile?: string | null;
  /** Kaynak derleme veritabanının değişiklik zamanı (değişirse clangd yeniden başlatılır). */
  cdbStamp?: number;
}

interface OpenDoc {
  version: number;
  mtimeMs: number;
  at: number;
}

const MAX_OPEN = 40;

export class Clangd {
  readonly opts: ClangdOptions;
  readonly conn: LspConnection;
  version = '';
  capabilities: Record<string, unknown> = {};
  lastUsed = Date.now();
  private readonly docs = new Map<string, OpenDoc>();
  private readonly diags = new Map<string, { version: number | null; items: LspDiagnostic[] }>();
  private readonly diagWaiters = new Set<() => void>();
  private progress = new Map<string | number, { title: string; percentage: number | null; message: string }>();
  private indexSeen = false;
  private indexDone = false;
  private progressWaiters = new Set<() => void>();
  private warmedAt = 0;

  private constructor(opts: ClangdOptions) {
    this.opts = opts;
    const args = ['--background-index', '--log=error', '--pch-storage=memory', '--header-insertion=never', '--limit-references=2000', '--limit-results=500'];
    if (opts.cdbDir) args.push(`--compile-commands-dir=${opts.cdbDir}`);
    this.conn = new LspConnection(opts.clangd, args, { cwd: opts.root });
    this.conn.onRequest('window/workDoneProgress/create', () => null);
    this.conn.onRequest('workspace/configuration', (p) => ((p as { items?: unknown[] })?.items ?? []).map(() => null));
    this.conn.on('$/progress', (p) => this.onProgress(p as { token: string | number; value: Record<string, unknown> }));
    this.conn.on('textDocument/publishDiagnostics', (p) => {
      const d = p as { uri: string; version?: number; diagnostics: LspDiagnostic[] };
      this.diags.set(fromUri(d.uri).toLowerCase(), { version: d.version ?? null, items: d.diagnostics });
      for (const w of [...this.diagWaiters]) w();
    });
  }

  static async start(opts: ClangdOptions): Promise<Clangd> {
    const c = new Clangd(opts);
    const root = toUri(opts.root);
    try {
      const init = await c.conn.request<{ capabilities: Record<string, unknown>; serverInfo?: { version?: string } }>(
        'initialize',
        {
          processId: process.pid,
          clientInfo: { name: 'yonga' },
          rootUri: root,
          workspaceFolders: [{ uri: root, name: path.basename(opts.root) }],
          capabilities: {
            general: { positionEncodings: ['utf-16'] },
            window: { workDoneProgress: true },
            textDocument: {
              synchronization: { didSave: false, willSave: false },
              hover: { contentFormat: ['markdown', 'plaintext'] },
              definition: { linkSupport: true },
              declaration: { linkSupport: true },
              references: {},
              documentSymbol: { hierarchicalDocumentSymbolSupport: true },
              callHierarchy: {},
              publishDiagnostics: { versionSupport: true, relatedInformation: false },
            },
            workspace: { symbol: {}, workspaceFolders: true, configuration: false },
          },
          initializationOptions: {},
        },
        { timeoutMs: 30_000 },
      );
      c.capabilities = init.capabilities ?? {};
      c.version = init.serverInfo?.version ?? '';
      c.conn.notify('initialized', {});
    } catch (err) {
      c.conn.kill();
      throw new LspError(`clangd başlatılamadı: ${(err as Error).message}`);
    }
    if (opts.warmupFile) {
      try {
        c.sync(opts.warmupFile);
      } catch {
        /* dosya okunamadı: dizin ilk sorguda başlar */
      }
    }
    return c;
  }

  get alive(): boolean {
    return this.conn.alive;
  }

  // ---------------------------------------------------------------- dizin durumu

  private onProgress(p: { token: string | number; value: Record<string, unknown> }): void {
    const v = p.value ?? {};
    if (v.kind === 'begin') {
      const title = String(v.title ?? '');
      this.progress.set(p.token, { title, percentage: typeof v.percentage === 'number' ? v.percentage : null, message: String(v.message ?? '') });
      if (/index/i.test(title)) {
        this.indexSeen = true;
        this.indexDone = false;
      }
    } else if (v.kind === 'report') {
      const cur = this.progress.get(p.token);
      if (cur) {
        if (typeof v.percentage === 'number') cur.percentage = v.percentage;
        if (v.message !== undefined) cur.message = String(v.message);
      }
    } else if (v.kind === 'end') {
      const cur = this.progress.get(p.token);
      this.progress.delete(p.token);
      if (cur && /index/i.test(cur.title) && ![...this.progress.values()].some((x) => /index/i.test(x.title))) this.indexDone = true;
    }
    for (const w of [...this.progressWaiters]) w();
  }

  /** Arka plan dizini: sürüyorsa yüzde ve "3/10" gibi ileti. */
  indexState(): { active: boolean; percentage: number | null; message: string } {
    const cur = [...this.progress.values()].find((x) => /index/i.test(x.title));
    return cur ? { active: true, percentage: cur.percentage, message: cur.message } : { active: false, percentage: null, message: '' };
  }

  /**
   * Dizinin bitmesini en çok `ms` kadar bekler. clangd dizine ancak ilk dosya açıldığında başlar; dizin diskte
   * güncel ise hiç ilerleme bildirmeyebilir (kısa bir süre içinde başlamazsa hazır sayılır).
   */
  async waitIndex(ms: number, signal?: AbortSignal): Promise<boolean> {
    const deadline = Date.now() + ms;
    for (;;) {
      if (this.indexSeen) {
        if (this.indexDone && !this.indexState().active) return true;
      } else if (Date.now() > this.warmedAt + 2500) return true;
      if (signal?.aborted || Date.now() >= deadline || !this.alive) return false;
      await waitFor(this.progressWaiters, Math.min(500, deadline - Date.now()));
    }
  }

  // ---------------------------------------------------------------- belgeler

  /** Dosyayı clangd'ye açar ya da diskte değiştiyse içeriği yeniler. */
  sync(file: string): void {
    const abs = path.resolve(file);
    const st = statSync(abs);
    const key = abs.toLowerCase();
    const cur = this.docs.get(key);
    this.lastUsed = Date.now();
    if (cur && cur.mtimeMs === st.mtimeMs) {
      cur.at = Date.now();
      return;
    }
    const text = readSource(abs);
    if (!cur) {
      if (this.docs.size >= MAX_OPEN) this.closeOldest();
      // clangd derleme veritabanını (ve arka plan dizinini) ilk açılan dosyayla yükler.
      if (!this.warmedAt) this.warmedAt = Date.now();
      this.docs.set(key, { version: 1, mtimeMs: st.mtimeMs, at: Date.now() });
      this.conn.notify('textDocument/didOpen', { textDocument: { uri: toUri(abs), languageId: languageId(abs), version: 1, text } });
    } else {
      cur.version++;
      cur.mtimeMs = st.mtimeMs;
      cur.at = Date.now();
      this.conn.notify('textDocument/didChange', { textDocument: { uri: toUri(abs), version: cur.version }, contentChanges: [{ text }] });
    }
  }

  private closeOldest(): void {
    let oldest: [string, OpenDoc] | null = null;
    for (const e of this.docs) if (!oldest || e[1].at < oldest[1].at) oldest = e;
    if (!oldest) return;
    this.docs.delete(oldest[0]);
    this.diags.delete(oldest[0]);
    this.conn.notify('textDocument/didClose', { textDocument: { uri: toUri(oldest[0]) } });
  }

  private pos(file: string, line: number, col: number) {
    return { textDocument: { uri: toUri(path.resolve(file)) }, position: { line: line - 1, character: col - 1 } };
  }

  private req<T>(method: string, params: unknown, signal?: AbortSignal, timeoutMs = 60_000): Promise<T> {
    this.lastUsed = Date.now();
    return this.conn.request<T>(method, params, { signal, timeoutMs });
  }

  // ---------------------------------------------------------------- sorgular

  private static locs(r: Location | Location[] | LocationLink[] | null): CodeLoc[] {
    if (!r) return [];
    const list = Array.isArray(r) ? r : [r];
    return list.map((x) => ('targetUri' in x ? loc(x.targetUri, x.targetSelectionRange.start) : loc(x.uri, x.range.start)));
  }

  async definition(file: string, line: number, col: number, signal?: AbortSignal): Promise<CodeLoc[]> {
    this.sync(file);
    return Clangd.locs(await this.req('textDocument/definition', this.pos(file, line, col), signal));
  }

  async declaration(file: string, line: number, col: number, signal?: AbortSignal): Promise<CodeLoc[]> {
    this.sync(file);
    return Clangd.locs(await this.req('textDocument/declaration', this.pos(file, line, col), signal));
  }

  async references(file: string, line: number, col: number, signal?: AbortSignal): Promise<CodeLoc[]> {
    this.sync(file);
    const r = await this.req<Location[] | null>('textDocument/references', { ...this.pos(file, line, col), context: { includeDeclaration: true } }, signal, 120_000);
    return Clangd.locs(r);
  }

  async hover(file: string, line: number, col: number, signal?: AbortSignal): Promise<string | null> {
    this.sync(file);
    const r = await this.req<{ contents: { kind?: string; value: string } | string | ({ value: string } | string)[] } | null>(
      'textDocument/hover',
      this.pos(file, line, col),
      signal,
    );
    if (!r) return null;
    const c = r.contents;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map((x) => (typeof x === 'string' ? x : x.value)).join('\n\n');
    return c.value;
  }

  async outline(file: string, signal?: AbortSignal): Promise<OutlineItem[]> {
    this.sync(file);
    const r = await this.req<(DocumentSymbol | SymbolInformation)[] | null>('textDocument/documentSymbol', { textDocument: { uri: toUri(path.resolve(file)) } }, signal);
    const out: OutlineItem[] = [];
    const walk = (list: DocumentSymbol[], depth: number) => {
      for (const s of list) {
        out.push({ name: s.name, kind: symbolKind(s.kind), detail: s.detail || null, line: s.selectionRange.start.line + 1, startLine: s.range.start.line + 1, endLine: s.range.end.line + 1, depth });
        if (s.children?.length) walk(s.children, depth + 1);
      }
    };
    if (r?.length && 'location' in r[0]!) {
      for (const s of r as SymbolInformation[]) {
        const r0 = s.location.range;
        out.push({ name: s.name, kind: symbolKind(s.kind), detail: null, line: r0.start.line + 1, startLine: r0.start.line + 1, endLine: r0.end.line + 1, depth: 0 });
      }
    } else walk((r ?? []) as DocumentSymbol[], 0);
    return out;
  }

  async searchSymbols(query: string, signal?: AbortSignal): Promise<SymbolHit[]> {
    const r = await this.req<SymbolInformation[] | null>('workspace/symbol', { query }, signal);
    return (r ?? []).map((s) => ({ name: s.name, kind: symbolKind(s.kind), container: s.containerName || null, loc: loc(s.location.uri, s.location.range.start) }));
  }

  get supportsCallHierarchy(): boolean {
    return !!this.capabilities.callHierarchyProvider;
  }

  private async prepareCalls(file: string, line: number, col: number, signal?: AbortSignal): Promise<CallHierarchyItem | null> {
    this.sync(file);
    const r = await this.req<CallHierarchyItem[] | null>('textDocument/prepareCallHierarchy', this.pos(file, line, col), signal);
    return r?.[0] ?? null;
  }

  async callers(file: string, line: number, col: number, signal?: AbortSignal): Promise<{ target: string | null; calls: CallHit[] }> {
    const item = await this.prepareCalls(file, line, col, signal);
    if (!item) return { target: null, calls: [] };
    const r = await this.req<{ from: CallHierarchyItem; fromRanges: Range[] }[] | null>('callHierarchy/incomingCalls', { item }, signal, 120_000);
    return {
      target: item.name,
      calls: (r ?? []).map((c) => ({
        name: c.from.name,
        kind: symbolKind(c.from.kind),
        detail: c.from.detail ?? null,
        loc: loc(c.from.uri, c.from.selectionRange.start),
        sites: c.fromRanges.map((x) => x.start.line + 1),
        sitesFile: fromUri(c.from.uri),
      })),
    };
  }

  async callees(file: string, line: number, col: number, signal?: AbortSignal): Promise<{ target: string | null; calls: CallHit[] }> {
    const item = await this.prepareCalls(file, line, col, signal);
    if (!item) return { target: null, calls: [] };
    const r = await this.req<{ to: CallHierarchyItem; fromRanges: Range[] }[] | null>('callHierarchy/outgoingCalls', { item }, signal, 120_000);
    return {
      target: item.name,
      calls: (r ?? []).map((c) => ({
        name: c.to.name,
        kind: symbolKind(c.to.kind),
        detail: c.to.detail ?? null,
        loc: loc(c.to.uri, c.to.selectionRange.start),
        sites: c.fromRanges.map((x) => x.start.line + 1),
        sitesFile: fromUri(item.uri),
      })),
    };
  }

  /** Dosyanın clangd tanılaması (derlemeden; .clang-tidy varsa onun denetimleri de). */
  async diagnostics(file: string, timeoutMs: number, signal?: AbortSignal): Promise<ClangdDiag[] | null> {
    this.sync(file);
    const key = path.resolve(file).toLowerCase();
    const want = this.docs.get(key)?.version ?? 1;
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const d = this.diags.get(key);
      if (d && (d.version === null || d.version >= want)) {
        return d.items.map((x) => ({
          line: x.range.start.line + 1,
          col: x.range.start.character + 1,
          severity: x.severity === 1 ? 'hata' : x.severity === 2 ? 'uyari' : 'not',
          message: x.message,
          code: x.code !== undefined ? String(x.code) : null,
          source: x.source ?? 'clangd',
        }));
      }
      if (signal?.aborted || Date.now() >= deadline || !this.alive) return null;
      await waitFor(this.diagWaiters, Math.min(500, deadline - Date.now()));
    }
  }

  async close(): Promise<void> {
    await this.conn.close();
  }
}

// ------------------------------------------------------------------ havuz

const pool = new Map<string, { c: Clangd | null; starting: Promise<Clangd> | null }>();
let sweeper: NodeJS.Timeout | null = null;
const IDLE_MS = 10 * 60_000;

function ensureSweeper(): void {
  if (sweeper) return;
  sweeper = setInterval(() => {
    for (const [key, e] of pool) {
      if (e.c && Date.now() - e.c.lastUsed > IDLE_MS) {
        pool.delete(key);
        void e.c.close();
      }
    }
    if (!pool.size && sweeper) {
      clearInterval(sweeper);
      sweeper = null;
    }
  }, 60_000);
  sweeper.unref();
}

process.once('exit', () => {
  for (const e of pool.values()) e.c?.conn.kill();
});

/** Proje için çalışan clangd (yoksa başlatır). Ayarlar değiştiyse eskisi kapatılıp yenisi açılır. */
export async function clangdFor(opts: ClangdOptions): Promise<Clangd> {
  const key = path.resolve(opts.root).toLowerCase();
  const e = pool.get(key);
  if (e?.starting) return e.starting;
  if (e?.c) {
    const same = e.c.alive && e.c.opts.clangd === opts.clangd && e.c.opts.cdbDir === opts.cdbDir && (e.c.opts.cdbStamp ?? 0) === (opts.cdbStamp ?? 0);
    if (same) {
      e.c.lastUsed = Date.now();
      return e.c;
    }
    pool.delete(key);
    void e.c.close();
  }
  const starting = Clangd.start(opts);
  pool.set(key, { c: null, starting });
  try {
    const c = await starting;
    pool.set(key, { c, starting: null });
    ensureSweeper();
    void c.conn.exited.then(() => {
      if (pool.get(key)?.c === c) pool.delete(key);
    });
    return c;
  } catch (err) {
    pool.delete(key);
    throw err;
  }
}

export async function closeAllClangd(): Promise<void> {
  const all = [...pool.values()];
  pool.clear();
  await Promise.all(all.map((e) => e.c?.close()));
}
