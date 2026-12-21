// HTML → Markdown benzeri metin (modelin ve aramanın okuyacağı biçim). Bağımlılıksız, hoşgörülü ayrıştırıcı:
// kapanmamış etiketler, büyük/küçük harf, öznitelik tırnakları ve <script>/<style> içerikleri sorun çıkarmaz.
// - Başlıklar "#", listeler "- " / "1. ", tablolar "| … |" satırları, <pre> blokları ``` çitleriyle korunur.
// - Bağlantılar "metin (adres)", görseller "[görsel: alt]" olur; betik, stil, form denetimleri atılır.
import { tableToMarkdown } from './docx.ts';
import type { Extracted } from './types.ts';

const NAMED: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", copy: '©', reg: '®', trade: '™', hellip: '…',
  mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bull: '•',
  middot: '·', deg: '°', plusmn: '±', times: '×', divide: '÷', micro: 'µ', para: '¶', sect: '§', euro: '€',
  pound: '£', yen: '¥', cent: '¢', ohm: 'Ω', Omega: 'Ω', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', mu: 'μ',
  pi: 'π', sigma: 'σ', tau: 'τ', theta: 'θ', lambda: 'λ', larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔',
  le: '≤', ge: '≥', ne: '≠', asymp: '≈', infin: '∞', sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾',
  shy: '', zwnj: '', zwj: '', ensp: ' ', emsp: ' ', thinsp: ' ',
};

export function decodeHtmlEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);?/g, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

/** İçeriği atılan öğeler. */
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'math', 'head', 'iframe', 'object', 'canvas', 'select', 'button', 'datalist']);

/** Sayfada görünmeyen öğe: hidden özniteliği, aria-hidden="true", satır içi display:none / visibility:hidden. */
function gizliMi(attrs: string): boolean {
  if (/(^|\s)hidden(\s|=|$)/i.test(attrs.replace(/"[^"]*"|'[^']*'/g, '""'))) return true;
  if (/aria-hidden\s*=\s*["']?true/i.test(attrs)) return true;
  const stil = /style\s*=\s*("[^"]*"|'[^']*')/i.exec(attrs)?.[1] ?? '';
  return /display\s*:\s*none|visibility\s*:\s*hidden/i.test(stil);
}
/** Satır sonu getiren öğeler. */
const BLOCK = new Set([
  'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption', 'address',
  'blockquote', 'dl', 'dt', 'dd', 'form', 'fieldset', 'legend', 'details', 'summary', 'center', 'hr', 'body', 'html',
  'ul', 'ol', 'li', 'table', 'caption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre',
]);
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr', 'param']);

interface Tag {
  name: string;
  close: boolean;
  attrs: string;
  selfClosing: boolean;
}

function attr(attrs: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

/** Hücre/satır içi metni tek satıra indirir. */
const inline = (s: string) => s.replace(/\s+/g, ' ').trim();

interface TableState {
  rows: string[][];
  row: string[] | null;
  cell: string[] | null;
}

interface ListState {
  ordered: boolean;
  n: number;
}

/** HTML belgesini Markdown benzeri metne çevirir. */
export function htmlToText(html: string): { text: string; title: string | null } {
  const titleM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleM ? inline(decodeHtmlEntities(titleM[1]!.replace(/<[^>]+>/g, ''))) || null : null;

  const out: string[] = [];
  /** Satır içi metnin biriktiği yer: tablo hücresi ya da ana çıktı. */
  let buf: string[] = out;
  const tables: TableState[] = [];
  const lists: ListState[] = [];
  let pre = 0;
  /** Atlanan öğe (iç içe aynı adlı öğeler sayılır) */
  let skip: { ad: string; derinlik: number } | null = null;
  let heading = 0;
  const links: (string | null)[] = [];

  const write = (s: string) => {
    if (s) buf.push(s);
  };
  const newline = (n = 1) => {
    if (tables.length && tables.at(-1)!.cell) {
      buf.push(' ');
      return;
    }
    buf.push('\n'.repeat(n));
  };

  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z][A-Za-z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const text = (raw: string) => {
    if (skip || !raw) return;
    let t = decodeHtmlEntities(raw);
    if (!pre) {
      t = t.replace(/[ \t\r\n\f]+/g, ' ');
      // Satır başındaki boşluk atılır (girinti yalnızca liste ve <pre> içinde anlamlı).
      const son = buf.length ? buf[buf.length - 1]! : '\n';
      if (son.endsWith('\n') || son.endsWith('- ') || /\d\. $/.test(son)) t = t.trimStart();
      if (!t) return;
    }
    write(t);
  };
  while ((m = re.exec(html))) {
    text(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[1] !== undefined) {
      text(m[1]);
      continue;
    }
    if (!m[3]) continue; // yorum, doctype, işlem talimatı
    const tag: Tag = { name: m[3].toLowerCase(), close: m[2] === '/', attrs: m[4] ?? '', selfClosing: /\/\s*$/.test(m[4] ?? '') };
    if (skip) {
      if (tag.name === skip.ad && !tag.selfClosing && !VOID.has(tag.name)) {
        if (!tag.close) skip.derinlik++;
        else if (--skip.derinlik === 0) skip = null;
      }
      continue;
    }
    if (!tag.close && !tag.selfClosing && !VOID.has(tag.name) && (SKIP.has(tag.name) || gizliMi(tag.attrs))) {
      skip = { ad: tag.name, derinlik: 1 };
      continue;
    }
    handle(tag);
  }
  text(html.slice(last));
  while (tables.length) closeTable();

  function closeCell() {
    const t = tables.at(-1);
    if (!t?.cell) return;
    t.row ??= [];
    t.row.push(inline(t.cell.join('')));
    t.cell = null;
    buf = t.cell ?? (tables.length > 1 ? (tables.at(-2)!.cell ?? out) : out);
  }
  function closeRow() {
    const t = tables.at(-1);
    if (!t) return;
    closeCell();
    if (t.row?.length) t.rows.push(t.row);
    t.row = null;
  }
  function closeTable() {
    closeRow();
    const t = tables.pop()!;
    buf = tables.length ? (tables.at(-1)!.cell ?? out) : out;
    if (t.rows.length) {
      // Tek sütunlu "tablolar" (düzen için kullanılmış) düz paragraf olur.
      const width = Math.max(...t.rows.map((r) => r.length));
      if (width <= 1) write(`\n${t.rows.map((r) => r[0] ?? '').join('\n')}\n`);
      else write(`\n\n${tableToMarkdown(t.rows)}\n\n`);
    }
  }

  function handle(tag: Tag) {
    const n = tag.name;
    const t = tables.at(-1);
    if (n === 'table') {
      if (tag.close) {
        if (tables.length) closeTable();
      } else {
        tables.push({ rows: [], row: null, cell: null });
      }
      return;
    }
    if (t && (n === 'tr' || n === 'thead' || n === 'tbody' || n === 'tfoot')) {
      if (n === 'tr') closeRow();
      return;
    }
    if (t && (n === 'td' || n === 'th')) {
      closeCell();
      if (!tag.close) {
        t.cell = [];
        buf = t.cell;
      }
      return;
    }
    if (n === 'br') {
      if (pre) write('\n');
      else newline();
      return;
    }
    if (n === 'hr') {
      newline(2);
      write('---');
      newline(2);
      return;
    }
    if (n === 'img' && !tag.close) {
      const alt = attr(tag.attrs, 'alt');
      if (alt && alt.trim()) write(`[görsel: ${inline(alt)}]`);
      return;
    }
    if (n === 'input' || VOID.has(n)) return;
    if (/^h[1-6]$/.test(n)) {
      if (tag.close) {
        heading = 0;
        newline(2);
      } else {
        heading = Number(n[1]);
        newline(2);
        if (!t?.cell) write(`${'#'.repeat(heading)} `);
      }
      return;
    }
    if (n === 'pre') {
      if (tag.close) {
        pre = Math.max(0, pre - 1);
        write('\n```\n');
      } else {
        pre++;
        newline(2);
        const lang = /language-([\w+#-]+)/.exec(attr(tag.attrs, 'class') ?? '')?.[1] ?? '';
        write(`\`\`\`${lang}\n`);
      }
      return;
    }
    if (n === 'code' && !pre) {
      write('`');
      return;
    }
    if (n === 'ul' || n === 'ol') {
      if (tag.close) {
        lists.pop();
        if (!lists.length) newline();
      } else {
        if (!lists.length) newline();
        lists.push({ ordered: n === 'ol', n: Number(attr(tag.attrs, 'start') ?? 1) || 1 });
      }
      return;
    }
    if (n === 'li') {
      if (tag.close) return;
      newline();
      const l = lists.at(-1);
      const indent = '  '.repeat(Math.max(0, lists.length - 1));
      write(l?.ordered ? `${indent}${l.n++}. ` : `${indent}- `);
      return;
    }
    if (n === 'a') {
      if (tag.close) {
        const href = links.pop();
        if (href) write(` (${href})`);
      } else {
        const href = attr(tag.attrs, 'href');
        links.push(href && /^(https?:|mailto:|ftp:)/i.test(href) ? href : null);
      }
      return;
    }
    if ((n === 'strong' || n === 'b') && !heading) {
      write('**');
      return;
    }
    if (n === 'dt' && !tag.close) {
      newline();
      return;
    }
    if (n === 'dd' && !tag.close) {
      newline();
      write(': ');
      return;
    }
    if (n === 'blockquote' && !tag.close) {
      newline(2);
      write('> ');
      return;
    }
    if (BLOCK.has(n)) newline(n === 'p' || n === 'div' ? 2 : 1);
  }

  const joined = out
    .join('')
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: joined, title };
}

export function readHtml(text: string): Extracted {
  const { text: body, title } = htmlToText(text);
  const warnings: string[] = [];
  if (!body.trim()) warnings.push('HTML belgesinde okunabilir metin bulunamadı (içerik betikle oluşturuluyor olabilir).');
  return { kind: 'html', title, pages: null, parts: [{ page: null, text: body }], warnings };
}
