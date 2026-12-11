// XLSX → her çalışma sayfası için Markdown tablosu (register haritaları, pin listeleri, BOM'lar).
// Formüllerin son hesaplanan değerleri okunur; tarih biçimleri çözülmez (seri sayı olarak görünür).
import { ZipReader } from './zip.ts';
import { xmlEvents } from './xml.ts';
import { tableToMarkdown } from './docx.ts';
import { DocError, type DocPart, type Extracted } from './types.ts';

const MAX_ROWS = 50_000;
const MAX_COLS = 60;

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function sharedStrings(xml: string | null): string[] {
  const out: string[] = [];
  if (!xml) return out;
  let cur: string | null = null;
  let inT = false;
  let skip = 0; // fonetik (rPh) metinler atlanır
  for (const ev of xmlEvents(xml)) {
    if (ev.t === 'open') {
      if (ev.name === 'si') cur = '';
      else if (ev.name === 'rPh') skip++;
      else if (ev.name === 't') inT = true;
    } else if (ev.t === 'close') {
      if (ev.name === 'si') {
        out.push(cur ?? '');
        cur = null;
      } else if (ev.name === 'rPh') skip--;
      else if (ev.name === 't') inT = false;
    } else if (inT && !skip && cur !== null) cur += ev.text;
  }
  return out;
}

function readSheet(xml: string, strings: string[]): { rows: string[][]; truncated: boolean } {
  const grid: string[][] = [];
  let truncated = false;
  let rowIdx = -1;
  let col = -1;
  let type = 'n';
  let val = '';
  let inV = false;
  let inIsT = false;
  for (const ev of xmlEvents(xml)) {
    if (ev.t === 'open') {
      if (ev.name === 'row') {
        const r = Number(ev.attrs.r);
        rowIdx = Number.isFinite(r) && r > 0 ? r - 1 : rowIdx + 1;
        col = -1;
      } else if (ev.name === 'c') {
        col = ev.attrs.r ? colIndex(ev.attrs.r.replace(/\d+$/, '')) : col + 1;
        type = ev.attrs.t ?? 'n';
        val = '';
      } else if (ev.name === 'v') inV = true;
      else if (ev.name === 't' && type === 'inlineStr') inIsT = true;
    } else if (ev.t === 'text') {
      if (inV || inIsT) val += ev.text;
    } else {
      if (ev.name === 'v') inV = false;
      else if (ev.name === 't') inIsT = false;
      else if (ev.name === 'c') {
        if (rowIdx >= MAX_ROWS) {
          truncated = true;
          continue;
        }
        if (col < 0 || col >= MAX_COLS || val === '') continue;
        let shown = val;
        if (type === 's') shown = strings[Number(val)] ?? '';
        else if (type === 'b') shown = val === '1' ? 'DOĞRU' : 'YANLIŞ';
        const row = (grid[rowIdx] ??= []);
        row[col] = shown.trim();
      }
    }
  }
  // Boş satırları at; kullanılan sütun aralığına kırp.
  const rows = grid.filter((r) => r && r.some((c) => c));
  let maxCol = 0;
  for (const r of rows) for (let i = r.length - 1; i >= 0; i--) if (r[i]) maxCol = Math.max(maxCol, i + 1);
  let minCol = maxCol;
  for (const r of rows) for (let i = 0; i < r.length; i++) if (r[i]) minCol = Math.min(minCol, i);
  return { rows: rows.map((r) => Array.from({ length: maxCol - minCol }, (_, i) => r[i + minCol] ?? '')), truncated };
}

export function readXlsx(buf: Buffer): Extracted {
  const zip = new ZipReader(buf);
  const wb = zip.text('xl/workbook.xml');
  if (!wb) throw new DocError('XLSX içinde xl/workbook.xml yok (bozuk ya da Excel dosyası değil).');
  const rels = new Map<string, string>();
  for (const ev of xmlEvents(zip.text('xl/_rels/workbook.xml.rels') ?? '')) {
    if (ev.t === 'open' && ev.name === 'Relationship' && ev.attrs.Id && ev.attrs.Target) rels.set(ev.attrs.Id, ev.attrs.Target);
  }
  const strings = sharedStrings(zip.text('xl/sharedStrings.xml'));
  const parts: DocPart[] = [];
  const warnings: string[] = [];
  for (const ev of xmlEvents(wb)) {
    if (ev.t !== 'open' || ev.name !== 'sheet') continue;
    const name = ev.attrs.name ?? 'Sayfa';
    const target = rels.get(ev.attrs['r:id'] ?? '');
    if (!target) continue;
    const pathInZip = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const sheetXml = zip.text(pathInZip);
    if (!sheetXml) continue;
    const { rows, truncated } = readSheet(sheetXml, strings);
    if (truncated) warnings.push(`"${name}" sayfasının ilk ${MAX_ROWS} satırı okundu.`);
    if (!rows.length) continue;
    const hidden = ev.attrs.state === 'hidden' || ev.attrs.state === 'veryHidden';
    parts.push({ page: null, text: `## ${name}${hidden ? ' (gizli sayfa)' : ''}\n\n${tableToMarkdown(rows)}` });
  }
  return { kind: 'xlsx', title: null, pages: null, parts, warnings };
}
