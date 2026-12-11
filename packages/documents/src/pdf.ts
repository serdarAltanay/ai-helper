// PDF → sayfa sayfa metin (pdfjs-dist, Apache-2.0; saf JavaScript, ağ erişimi yok).
// - Metin öğeleri konumlarına göre satırlara dizilir; büyük boşluklar sütun ayracı (sekme) olur.
// - Her sayfada tekrar eden üst/alt bilgiler ("RM0090 Rev 19", sayfa numarası) atılır.
// - Yer imleri (outline) varsa bölüm başlıkları Markdown başlığına çevrilir; yoksa yazı boyutundan tahmin edilir.
// - Metin katmanı olmayan (taranmış) sayfalar uyarı olarak bildirilir; OCR bu pakette yoktur.
import { createRequire } from 'node:module';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DocError, type DocPart, type Extracted } from './types.ts';

type PdfDoc = Awaited<ReturnType<typeof getDocument>['promise']>;

// pdfjs fabrika adreslerinin '/' ile bitmesini ister; Windows'ta da ileri eğik çizgi kullanılır.
const pdfjsDir = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')).split(path.sep).join('/');

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Line {
  y: number;
  h: number;
  text: string;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

function buildLines(items: Item[]): Line[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: Item[][] = [];
  for (const it of sorted) {
    const g = groups[groups.length - 1];
    const tol = Math.max(2, (g?.[0]?.h ?? it.h) * 0.45);
    if (g && Math.abs(g[0]!.y - it.y) <= tol) g.push(it);
    else groups.push([it]);
  }
  return groups.map((g) => {
    g.sort((a, b) => a.x - b.x);
    const h = Math.max(...g.map((i) => i.h));
    let text = '';
    let end = -Infinity;
    for (const it of g) {
      const gap = it.x - end;
      if (text) {
        if (gap > h * 2) text += '\t';
        else if (gap > h * 0.15 && !text.endsWith(' ') && !it.str.startsWith(' ')) text += ' ';
      }
      text += it.str;
      end = Math.max(end, it.x + it.w);
    }
    return { y: g[0]!.y, h, text: text.replace(/[  ]+/g, ' ').trim() };
  });
}

function linesToText(lines: Line[], bodyH: number, headingAt: Map<number, number>): string {
  let out = '';
  let prev: Line | null = null;
  lines.forEach((l, i) => {
    const lvl = headingAt.get(i);
    const gap = prev ? prev.y - l.y : 0;
    if (prev) out += lvl || gap > Math.max(prev.h, l.h) * 1.9 ? '\n\n' : '\n';
    if (lvl) out += `${'#'.repeat(lvl)} ${l.text.replace(/\t/g, ' ')}\n`;
    else if (bodyH && l.h >= bodyH * 1.3 && l.text.length <= 90 && !/[.:;,]$/.test(l.text) && /\p{L}/u.test(l.text)) out += `## ${l.text.replace(/\t/g, ' ')}\n`;
    else out += l.text;
    prev = l;
  });
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

const normKey = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();

const normTitle = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/[\s ]+/g, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim();

interface OutlineEntry {
  title: string;
  depth: number;
  page: number;
  order: number;
}

async function flattenOutline(doc: PdfDoc): Promise<OutlineEntry[]> {
  const out: OutlineEntry[] = [];
  let order = 0;
  type Node = { title: string; dest: unknown; items: Node[] };
  const walk = async (nodes: Node[] | null, depth: number) => {
    for (const n of nodes ?? []) {
      let page = -1;
      try {
        const dest = typeof n.dest === 'string' ? await doc.getDestination(n.dest) : n.dest;
        if (Array.isArray(dest) && dest[0] !== undefined) {
          const ref = dest[0] as unknown;
          page = typeof ref === 'number' ? ref : await doc.getPageIndex(ref as Parameters<PdfDoc['getPageIndex']>[0]);
        }
      } catch {
        /* çözülemeyen hedef */
      }
      if (page >= 0 && n.title?.trim()) out.push({ title: n.title.trim(), depth, page: page + 1, order: order++ });
      if (depth < 8) await walk(n.items, depth + 1);
    }
  };
  try {
    await walk((await doc.getOutline()) as Node[] | null, 0);
  } catch {
    /* yer imi yok ya da bozuk */
  }
  return out.sort((a, b) => a.page - b.page || a.order - b.order);
}

export interface PdfOptions {
  /** Yalnızca bu aralık (1'den başlar, iki uç dahil). */
  from?: number;
  to?: number;
  onProgress?: (page: number, total: number) => void;
}

export async function pdfPageCount(buf: Buffer): Promise<number> {
  const task = getDocument({ data: new Uint8Array(buf), verbosity: 0 });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy();
  }
}

export async function readPdf(buf: Buffer, opts: PdfOptions = {}): Promise<Extracted> {
  const task = getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
    stopAtErrors: false,
    cMapUrl: `${pdfjsDir}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${pdfjsDir}/standard_fonts/`,
  });
  let doc: PdfDoc;
  try {
    doc = await task.promise;
  } catch (err) {
    await task.destroy();
    const name = (err as Error).name;
    if (name === 'PasswordException') throw new DocError('PDF parola korumalı; parolasız bir kopyası gerekir.');
    throw new DocError(`PDF okunamadı: ${(err as Error).message}`);
  }
  try {
    const total = doc.numPages;
    const from = Math.max(1, Math.min(total, opts.from ?? 1));
    const to = Math.max(from, Math.min(total, opts.to ?? total));
    const outline = await flattenOutline(doc);

    let title: string | null = null;
    try {
      const meta = (await doc.getMetadata()).info as { Title?: unknown } | undefined;
      if (typeof meta?.Title === 'string' && meta.Title.trim()) title = meta.Title.trim();
    } catch {
      /* üst veri yok */
    }

    const pages: { page: number; lines: Line[]; bodyH: number }[] = [];
    const empty: number[] = [];
    for (let p = from; p <= to; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const items: Item[] = [];
      for (const raw of tc.items) {
        if (!('str' in raw)) continue;
        const t = raw.transform as number[];
        items.push({ str: raw.str, x: t[4]!, y: t[5]!, w: raw.width, h: Math.abs(raw.height) || Math.hypot(t[2]!, t[3]!) || 10 });
      }
      page.cleanup();
      const lines = buildLines(items);
      const chars = lines.reduce((n, l) => n + l.text.length, 0);
      if (chars < 20) empty.push(p);
      const weights: number[] = [];
      for (const l of lines) for (let i = 0; i < Math.min(l.text.length, 200); i += 10) weights.push(l.h);
      pages.push({ page: p, lines, bodyH: median(weights) });
      opts.onProgress?.(p - from + 1, to - from + 1);
    }

    // Tekrarlayan üst/alt bilgi: sayfaların en az yarısında ilk/son iki satırda görünen (rakamlar yok sayılarak) satırlar.
    if (pages.length >= 4) {
      const freq = new Map<string, number>();
      for (const pg of pages) {
        const edge = new Set([...pg.lines.slice(0, 2), ...pg.lines.slice(-2)].map((l) => normKey(l.text)));
        for (const k of edge) freq.set(k, (freq.get(k) ?? 0) + 1);
      }
      const limit = Math.max(3, pages.length * 0.5);
      for (const pg of pages) {
        const n = pg.lines.length;
        pg.lines = pg.lines.filter((l, i) => !((i < 2 || i >= n - 2) && (freq.get(normKey(l.text)) ?? 0) >= limit));
      }
    }

    // Yer imlerinden başlık yolu.
    const parts: DocPart[] = [];
    const stack: string[] = [];
    let oi = 0;
    for (const pg of pages) {
      // Bu sayfadan önce başlayan bölümleri yığına uygula.
      while (oi < outline.length && outline[oi]!.page < pg.page) {
        const e = outline[oi++]!;
        stack.length = e.depth;
        stack[e.depth] = e.title;
      }
      const headingPath = outline.length ? stack.filter(Boolean) : undefined;
      const headingAt = new Map<number, number>();
      let searchFrom = 0;
      while (oi < outline.length && outline[oi]!.page === pg.page) {
        const e = outline[oi++]!;
        stack.length = e.depth;
        stack[e.depth] = e.title;
        const want = normTitle(e.title);
        const idx = want
          ? pg.lines.findIndex((l, i) => i >= searchFrom && !headingAt.has(i) && normTitle(l.text).startsWith(want.slice(0, 60)))
          : -1;
        if (idx >= 0) {
          headingAt.set(idx, Math.min(6, e.depth + 1));
          searchFrom = idx + 1;
        }
      }
      const text = linesToText(pg.lines, outline.length ? 0 : pg.bodyH, headingAt);
      parts.push({ page: pg.page, text, headingPath });
    }

    const warnings: string[] = [];
    if (empty.length) {
      const list = empty.length > 12 ? `${empty.slice(0, 12).join(', ')} …` : empty.join(', ');
      warnings.push(
        empty.length === pages.length
          ? 'PDF\'te metin katmanı yok (taranmış belge). Aranabilmesi için OCR gerekir.'
          : `${empty.length} sayfada metin yok (taranmış olabilir): ${list}`,
      );
    }
    return { kind: 'pdf', title, pages: total, parts, warnings };
  } finally {
    await task.destroy();
  }
}
