// DOCX → Markdown benzeri metin. Başlıklar (stil adı / anahat düzeyi), listeler (numbering.xml), tablolar
// ve metin kutuları korunur; üst/alt bilgi, dipnot ve izlenen silmeler atlanır.
import { ZipReader } from './zip.ts';
import { xmlEvents } from './xml.ts';
import { DocError, type Extracted } from './types.ts';

interface StyleInfo {
  name: string;
  basedOn: string | null;
  outline: number | null;
}

/** styleId → başlık düzeyi (1..6) ya da null. Türkçe Word'de stil kimlikleri yerelleşir ("Balk1"), adları değişmez ("heading 1"). */
function headingLevels(stylesXml: string | null): Map<string, number | null> {
  const styles = new Map<string, StyleInfo>();
  if (stylesXml) {
    let cur: (StyleInfo & { id: string }) | null = null;
    for (const ev of xmlEvents(stylesXml)) {
      if (ev.t === 'open') {
        if (ev.name === 'w:style') cur = { id: ev.attrs['w:styleId'] ?? '', name: '', basedOn: null, outline: null };
        else if (cur && ev.name === 'w:name') cur.name = (ev.attrs['w:val'] ?? '').toLowerCase();
        else if (cur && ev.name === 'w:basedOn') cur.basedOn = ev.attrs['w:val'] ?? null;
        else if (cur && ev.name === 'w:outlineLvl') cur.outline = Number(ev.attrs['w:val']);
      } else if (ev.t === 'close' && ev.name === 'w:style' && cur) {
        styles.set(cur.id, cur);
        cur = null;
      }
    }
  }
  const out = new Map<string, number | null>();
  const resolve = (id: string, depth = 0): number | null => {
    if (out.has(id)) return out.get(id)!;
    const s = styles.get(id);
    let lvl: number | null = null;
    if (s) {
      const m = /^heading\s*(\d)$/.exec(s.name);
      if (m) lvl = Number(m[1]);
      else if (s.name === 'title') lvl = 1;
      else if (s.outline !== null && s.outline >= 0 && s.outline < 9) lvl = s.outline + 1;
      else if (s.basedOn && depth < 10) lvl = resolve(s.basedOn, depth + 1);
    } else {
      const m = /^heading(\d)$/i.exec(id);
      if (m) lvl = Number(m[1]);
    }
    out.set(id, lvl);
    return lvl;
  };
  for (const id of styles.keys()) resolve(id);
  return out;
}

/** numId → (düzey → sıralı mı). */
function numberingFormats(xml: string | null): Map<string, Map<number, boolean>> {
  const abstract = new Map<string, Map<number, boolean>>();
  const nums = new Map<string, string>();
  if (!xml) return new Map();
  let absId: string | null = null;
  let lvl: number | null = null;
  let numId: string | null = null;
  for (const ev of xmlEvents(xml)) {
    if (ev.t === 'open') {
      if (ev.name === 'w:abstractNum') {
        absId = ev.attrs['w:abstractNumId'] ?? null;
        if (absId !== null) abstract.set(absId, new Map());
      } else if (ev.name === 'w:lvl' && absId !== null) lvl = Number(ev.attrs['w:ilvl'] ?? 0);
      else if (ev.name === 'w:numFmt' && absId !== null && lvl !== null) {
        const f = ev.attrs['w:val'] ?? 'bullet';
        abstract.get(absId)!.set(lvl, f !== 'bullet' && f !== 'none');
      } else if (ev.name === 'w:num') numId = ev.attrs['w:numId'] ?? null;
      else if (ev.name === 'w:abstractNumId' && numId !== null) nums.set(numId, ev.attrs['w:val'] ?? '');
    } else if (ev.t === 'close') {
      if (ev.name === 'w:abstractNum') absId = null;
      else if (ev.name === 'w:lvl') lvl = null;
      else if (ev.name === 'w:num') numId = null;
    }
  }
  const out = new Map<string, Map<number, boolean>>();
  for (const [n, a] of nums) out.set(n, abstract.get(a) ?? new Map());
  return out;
}

function coreTitle(xml: string | null): string | null {
  if (!xml) return null;
  const m = /<dc:title>([^<]*)<\/dc:title>/.exec(xml);
  return m?.[1]?.trim() || null;
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' / ').trim();

export function tableToMarkdown(rows: string[][]): string {
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!width) return '';
  const norm = rows.map((r) => Array.from({ length: width }, (_, i) => cell(r[i] ?? '')));
  const [head, ...body] = norm;
  const lines = [`| ${head!.join(' | ')} |`, `|${' --- |'.repeat(width)}`, ...body.map((r) => `| ${r.join(' | ')} |`)];
  return lines.join('\n');
}

interface Para {
  text: string;
  style: string | null;
  outline: number | null;
  numId: string | null;
  ilvl: number;
}

export function readDocx(buf: Buffer): Extracted {
  const zip = new ZipReader(buf);
  const xml = zip.text('word/document.xml');
  if (!xml) throw new DocError('DOCX içinde word/document.xml yok (bozuk ya da Word dosyası değil).');
  const levels = headingLevels(zip.text('word/styles.xml'));
  const numbering = numberingFormats(zip.text('word/numbering.xml'));

  const blocks: { text: string; list: boolean }[] = [];
  const paras: Para[] = [];
  /** Açık tablolar: satırlar → hücreler → hücre metni. */
  const tables: { rows: string[][]; row: string[] | null; cell: string[] | null }[] = [];
  const counters = new Map<string, number>();
  let skipDepth = 0; // atlanan alt ağacın derinliği (mc:Fallback, w:delText, w:instrText)
  let skipName: string | null = null;
  let inText = false;
  let inPPr = 0;

  const emit = (text: string, list: boolean) => {
    const t = tables[tables.length - 1];
    if (t?.cell) t.cell.push(text);
    else if (text.trim()) blocks.push({ text, list });
  };

  for (const ev of xmlEvents(xml)) {
    if (skipDepth) {
      if (ev.t === 'open' && ev.name === skipName && !ev.selfClosing) skipDepth++;
      else if (ev.t === 'close' && ev.name === skipName) skipDepth--;
      continue;
    }
    const p = paras[paras.length - 1];
    if (ev.t === 'text') {
      if (inText && p) p.text += ev.text;
      continue;
    }
    if (ev.t === 'open') {
      switch (ev.name) {
        case 'mc:Fallback':
        case 'w:delText':
        case 'w:instrText':
        case 'w:footnoteReference':
          if (!ev.selfClosing) {
            skipName = ev.name;
            skipDepth = 1;
          }
          break;
        case 'w:p':
          paras.push({ text: '', style: null, outline: null, numId: null, ilvl: 0 });
          break;
        case 'w:pPr':
          inPPr++;
          break;
        case 'w:pStyle':
          if (p && inPPr) p.style = ev.attrs['w:val'] ?? null;
          break;
        case 'w:outlineLvl':
          if (p && inPPr) p.outline = Number(ev.attrs['w:val']);
          break;
        case 'w:numId':
          if (p && inPPr) p.numId = ev.attrs['w:val'] ?? null;
          break;
        case 'w:ilvl':
          if (p && inPPr) p.ilvl = Number(ev.attrs['w:val'] ?? 0);
          break;
        case 'w:t':
          inText = true;
          break;
        case 'w:tab':
          if (p && !inPPr) p.text += '\t';
          break;
        case 'w:br':
        case 'w:cr':
          if (p) p.text += '\n';
          break;
        case 'w:tbl':
          tables.push({ rows: [], row: null, cell: null });
          break;
        case 'w:tr':
          if (tables.length) tables[tables.length - 1]!.row = [];
          break;
        case 'w:tc':
          if (tables.length) tables[tables.length - 1]!.cell = [];
          break;
      }
      continue;
    }
    // kapanış
    switch (ev.name) {
      case 'w:t':
        inText = false;
        break;
      case 'w:pPr':
        inPPr = Math.max(0, inPPr - 1);
        break;
      case 'w:p': {
        const para = paras.pop();
        if (!para) break;
        const text = para.text.replace(/[ \t]+\n/g, '\n').trim();
        const lvl = para.outline !== null && para.outline < 9 ? para.outline + 1 : para.style ? (levels.get(para.style) ?? null) : null;
        if (lvl && text && !tables.length) {
          emit(`${'#'.repeat(Math.min(6, lvl))} ${text.replace(/\n/g, ' ')}`, false);
        } else if (para.numId && para.numId !== '0' && text) {
          const ordered = numbering.get(para.numId)?.get(para.ilvl) ?? false;
          const key = `${para.numId}:${para.ilvl}`;
          const n = (counters.get(key) ?? 0) + 1;
          counters.set(key, n);
          // Üst düzey bir madde gelince alt düzey sayaçları sıfırlanır.
          for (const k of counters.keys()) {
            const [id, l] = k.split(':');
            if (id === para.numId && Number(l) > para.ilvl) counters.delete(k);
          }
          emit(`${'  '.repeat(para.ilvl)}${ordered ? `${n}.` : '-'} ${text}`, true);
        } else emit(text, false);
        break;
      }
      case 'w:tc': {
        const t = tables[tables.length - 1];
        if (t?.row && t.cell) t.row.push(t.cell.join('\n'));
        if (t) t.cell = null;
        break;
      }
      case 'w:tr': {
        const t = tables[tables.length - 1];
        if (t?.row) t.rows.push(t.row);
        if (t) t.row = null;
        break;
      }
      case 'w:tbl': {
        const t = tables.pop();
        if (!t) break;
        const outer = tables[tables.length - 1];
        if (outer?.cell) outer.cell.push(t.rows.map((r) => r.join('; ')).join(' / '));
        else if (t.rows.length) blocks.push({ text: tableToMarkdown(t.rows), list: false });
        break;
      }
    }
  }

  let text = '';
  blocks.forEach((b, i) => {
    if (i > 0) text += b.list && blocks[i - 1]!.list ? '\n' : '\n\n';
    text += b.text;
  });
  return { kind: 'docx', title: coreTitle(zip.text('docProps/core.xml')), pages: null, parts: [{ page: null, text }], warnings: [] };
}
