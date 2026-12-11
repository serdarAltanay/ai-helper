// Arama için parçalama (chunking). Hedef: bir parça tek bir konuyu (ör. tek bir register açıklamasını) taşısın.
// - Başlıklar bölüm sınırıdır; parçanın bölüm yolu ayrıca saklanır (alıntıda ve vektör girdisinde kullanılır).
// - Tablolar satır sınırından bölünür, her parçada başlık satırı tekrarlanır.
// - Boyuta göre bölünen ardışık parçalar arasında kısa bir örtüşme bırakılır.
import type { Chunk, Extracted } from './types.ts';

export interface ChunkOptions {
  /** Hedef parça boyu (karakter). */
  target?: number;
  /** Bir parçanın en fazla boyu. */
  max?: number;
  /** Bu boyun altındaki parça yeni başlıkta kapatılmaz, sonraki bölümle birleşir. */
  min?: number;
  /** Boyuta göre bölmede önceki parçadan taşınan kuyruk. */
  overlap?: number;
}

const MAX_CHUNKS = 200_000;

type Block = { k: 'h'; level: number; text: string } | { k: 'p'; text: string } | { k: 't'; lines: string[] };

function toBlocks(text: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  let table: string[] = [];
  const flushPara = () => {
    if (para.length) out.push({ k: 'p', text: para.join('\n') });
    para = [];
  };
  const flushTable = () => {
    if (table.length) out.push({ k: 't', lines: table });
    table = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const h = /^(#{1,6})\s+(.+)$/.exec(line);
    if (h) {
      flushPara();
      flushTable();
      out.push({ k: 'h', level: h[1]!.length, text: h[2]!.trim() });
    } else if (line.trimStart().startsWith('|')) {
      flushPara();
      table.push(line.trim());
    } else if (!line.trim()) {
      flushPara();
      flushTable();
    } else {
      flushTable();
      para.push(line);
    }
  }
  flushPara();
  flushTable();
  return out;
}

/** Uzun metni satır, sonra cümle, en son kelime sınırından böler. */
function splitLong(text: string, size: number): string[] {
  if (text.length <= size) return [text];
  const out: string[] = [];
  let cur = '';
  const push = (piece: string) => {
    if (cur && cur.length + 1 + piece.length > size) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur}\n${piece}` : piece;
  };
  for (const line of text.split('\n')) {
    if (line.length <= size) {
      push(line);
      continue;
    }
    for (const sentence of line.split(/(?<=[.!?;:])\s+/)) {
      if (sentence.length <= size) {
        push(sentence);
        continue;
      }
      for (let i = 0; i < sentence.length; ) {
        let end = Math.min(sentence.length, i + size);
        if (end < sentence.length) {
          const sp = sentence.lastIndexOf(' ', end);
          if (sp > i + size * 0.6) end = sp;
        }
        push(sentence.slice(i, end).trim());
        i = end;
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

function tail(text: string, n: number): string {
  if (text.length <= n) return text;
  const cut = text.slice(-n);
  const sp = cut.search(/\s/);
  return (sp >= 0 ? cut.slice(sp + 1) : cut).trim();
}

export function chunkDocument(doc: Extracted, opts: ChunkOptions = {}): Chunk[] {
  const target = opts.target ?? 1600;
  const max = Math.max(target, opts.max ?? 2400);
  const min = opts.min ?? 300;
  const overlap = opts.overlap ?? 250;

  const chunks: Chunk[] = [];
  let stack: string[] = [];
  const path = () => stack.filter(Boolean).join(' › ');

  let texts: string[] = [];
  let len = 0;
  let heading = '';
  let pageFrom: number | null = null;
  let pageTo: number | null = null;

  const flush = () => {
    const text = texts.join('\n\n').trim();
    if (text && chunks.length < MAX_CHUNKS) chunks.push({ seq: chunks.length, heading, pageFrom, pageTo, text });
    texts = [];
    len = 0;
    pageFrom = pageTo = null;
  };
  const add = (piece: string, page: number | null) => {
    if (!texts.length) {
      heading = path();
      pageFrom = page;
    }
    texts.push(piece);
    len += piece.length + 2;
    if (page !== null) {
      pageFrom ??= page;
      pageTo = page;
    }
  };

  for (const part of doc.parts) {
    if (part.headingPath) stack = [...part.headingPath];
    for (const b of toBlocks(part.text)) {
      if (b.k === 'h') {
        if (len >= min) flush();
        else if (texts.length) add(`${'#'.repeat(b.level)} ${b.text}`, part.page);
        stack.length = Math.max(0, b.level - 1);
        stack[b.level - 1] = b.text;
        continue;
      }
      if (b.k === 'p') {
        for (const piece of splitLong(b.text, target)) {
          if (texts.length && len + piece.length > target) {
            const carry = tail(texts[texts.length - 1]!, overlap);
            flush();
            if (carry && overlap > 0 && !carry.startsWith('|')) add(carry, part.page);
          }
          add(piece, part.page);
        }
        continue;
      }
      // Tablo
      const tableText = b.lines.join('\n');
      if (tableText.length <= max) {
        if (texts.length && len + tableText.length > target) flush();
        add(tableText, part.page);
        continue;
      }
      if (texts.length) flush();
      const hasHeader = /^\|(:?-+:?\|)+$/.test((b.lines[1] ?? '').replace(/\s/g, ''));
      const head = hasHeader ? b.lines.slice(0, 2) : [];
      const rows = hasHeader ? b.lines.slice(2) : b.lines;
      let group: string[] = [];
      let glen = head.join('\n').length;
      for (const r of rows) {
        if (group.length && glen + r.length + 1 > target) {
          add([...head, ...group].join('\n'), part.page);
          flush();
          group = [];
          glen = head.join('\n').length;
        }
        group.push(r.length > max ? r.slice(0, max) : r);
        glen += r.length + 1;
      }
      if (group.length) add([...head, ...group].join('\n'), part.page);
    }
  }
  flush();
  return chunks;
}
