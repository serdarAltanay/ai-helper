// Markdown → DOCX (Word 2007+). Harici araç (Pandoc, Word) gerekmez.
// Desteklenen: başlıklar (Word "Başlık 1..6" stilleri, içindekiler tablosu üretilebilir), paragraflar, **kalın**, *italik*,
// `satır içi kod`, [bağlantı](adres), madde ve numaralı listeler (iç içe), GFM tabloları, kod blokları, alıntı, yatay çizgi.
// Görseller eklenmez; yerine "[Görsel: …]" yazılır.
import { writeZip } from './zip.ts';
import { escapeXml } from './xml.ts';

export interface DocxOptions {
  title?: string;
  author?: string;
  /** Belge dili (yazım denetimi). Varsayılan tr-TR. */
  lang?: string;
}

interface Run {
  text: string;
  b?: boolean;
  i?: boolean;
  code?: boolean;
  link?: string;
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Satır içi Markdown → biçimli parçalar. Alt çizgi vurgu sayılmaz (USART_CR1 gibi adlar bozulmasın). */
export function parseInline(src: string): Run[] {
  const runs: Run[] = [];
  let b = false;
  let it = false;
  let buf = '';
  const push = (extra: Partial<Run> = {}) => {
    if (buf) runs.push({ text: buf, b, i: it, ...extra });
    buf = '';
  };
  for (let i = 0; i < src.length; ) {
    const c = src[i]!;
    if (c === '\\' && i + 1 < src.length && /[\\`*_[\]()#+\-.!|>]/.test(src[i + 1]!)) {
      buf += src[i + 1];
      i += 2;
      continue;
    }
    if (c === '`') {
      const end = src.indexOf('`', i + 1);
      if (end > i) {
        push();
        runs.push({ text: src.slice(i + 1, end), code: true, b, i: it });
        i = end + 1;
        continue;
      }
    }
    if (c === '!' && src[i + 1] === '[') {
      const m = /^!\[([^\]]*)\]\(([^)\s]*)[^)]*\)/.exec(src.slice(i));
      if (m) {
        buf += `[Görsel: ${m[1] || m[2]}]`;
        i += m[0].length;
        continue;
      }
    }
    if (c === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(src.slice(i));
      if (m) {
        push();
        runs.push({ text: m[1]!, link: m[2]!, b, i: it });
        i += m[0].length;
        continue;
      }
    }
    if (c === '*' && src[i + 1] === '*') {
      push();
      b = !b;
      i += 2;
      continue;
    }
    if (c === '*' && (it || /\S/.test(src[i + 1] ?? ''))) {
      push();
      it = !it;
      i += 1;
      continue;
    }
    buf += c;
    i++;
  }
  push();
  return runs;
}

function runXml(r: Run, linkIds: Map<string, string>): string {
  const props: string[] = [];
  if (r.link) props.push('<w:rStyle w:val="Hyperlink"/>');
  if (r.code) props.push('<w:rStyle w:val="KodKarakter"/>');
  if (r.b) props.push('<w:b/><w:bCs/>');
  if (r.i) props.push('<w:i/><w:iCs/>');
  const rPr = props.length ? `<w:rPr>${props.join('')}</w:rPr>` : '';
  const pieces = r.text.split(/(\n|\t)/);
  const body = pieces
    .map((p) => (p === '\n' ? '<w:br/>' : p === '\t' ? '<w:tab/>' : p ? `<w:t xml:space="preserve">${escapeXml(p)}</w:t>` : ''))
    .join('');
  const run = `<w:r>${rPr}${body}</w:r>`;
  if (!r.link) return run;
  let id = linkIds.get(r.link);
  if (!id) {
    id = `rIdL${linkIds.size + 1}`;
    linkIds.set(r.link, id);
  }
  return `<w:hyperlink r:id="${id}" w:history="1">${run}</w:hyperlink>`;
}

function para(runs: Run[], linkIds: Map<string, string>, pPr = ''): string {
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs.map((r) => runXml(r, linkIds)).join('')}</w:p>`;
}

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (s[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

function tableXml(rows: string[][], header: boolean, linkIds: Map<string, string>): string {
  const cols = Math.max(...rows.map((r) => r.length));
  const width = Math.floor(9638 / cols); // A4 metin genişliği (twip) / sütun
  const grid = `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>`;
  const body = rows
    .map((r, ri) => {
      const isHead = header && ri === 0;
      const trPr = isHead ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
      const cells = Array.from({ length: cols }, (_, ci) => {
        const runs = parseInline(r[ci] ?? '').map((x) => (isHead ? { ...x, b: true } : x));
        const shd = isHead ? '<w:shd w:val="clear" w:color="auto" w:fill="E7E6E6"/>' : '';
        return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shd}</w:tcPr>${para(runs, linkIds, '<w:spacing w:after="0"/>')}</w:tc>`;
      }).join('');
      return `<w:tr>${trPr}${cells}</w:tr>`;
    })
    .join('');
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TabloKlavuzu"/><w:tblW w:w="0" w:type="auto"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>${grid}${body}</w:tbl><w:p/>`;
}

interface Body {
  xml: string;
  linkIds: Map<string, string>;
  orderedLists: number;
}

function bodyXml(md: string, title: string | undefined): Body {
  const linkIds = new Map<string, string>();
  const out: string[] = [];
  if (title) out.push(para([{ text: title }], linkIds, '<w:pStyle w:val="Title"/>'));
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let paraLines: string[] = [];
  let orderedLists = 0;
  let currentOrdered = 0; // açık numaralı listenin num kimliği
  let inList = false;

  const flushPara = () => {
    if (!paraLines.length) return;
    // Satır sonu "  " ya da "\" ile biten satırlar sert satır sonudur (w:br); diğerleri boşlukla birleşir.
    const text = paraLines.map((l) => (l.endsWith('\n') ? `${l.trim()}\n` : `${l.trim()} `)).join('').trim();
    out.push(para(parseInline(text), linkIds));
    paraLines = [];
  };
  const endList = () => {
    inList = false;
    currentOrdered = 0;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flushPara();
      endList();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i]!.trimStart().startsWith(fence[1]!); i++) code.push(lines[i]!);
      out.push(para([{ text: code.join('\n') || ' ' }], linkIds, '<w:pStyle w:val="Kod"/>'));
      continue;
    }
    if (!line.trim()) {
      flushPara();
      // Liste maddeleri arasındaki boş satır listeyi bitirmez; sonraki satır madde değilse biter.
      const next = lines.slice(i + 1).find((l) => l.trim());
      if (!next || !/^\s*([-*+]|\d+[.)])\s+/.test(next)) endList();
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      flushPara();
      endList();
      out.push(para(parseInline(h[2]!), linkIds, `<w:pStyle w:val="Heading${h[1]!.length}"/>`));
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara();
      endList();
      out.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A6A6A6"/></w:pBdr></w:pPr></w:p>');
      continue;
    }
    if (line.trimStart().startsWith('|') && i + 1 < lines.length) {
      const sep = lines[i + 1]!.replace(/\s/g, '');
      const isSep = /^\|?(:?-+:?\|)+(:?-+:?)?\|?$/.test(sep) && sep.includes('-');
      flushPara();
      endList();
      const rows: string[][] = [splitRow(line)];
      let j = i + 1;
      if (isSep) j++;
      for (; j < lines.length && lines[j]!.trimStart().startsWith('|'); j++) rows.push(splitRow(lines[j]!));
      out.push(tableXml(rows, isSep, linkIds));
      i = j - 1;
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      flushPara();
      const level = Math.min(8, Math.floor(li[1]!.replace(/\t/g, '  ').length / 2));
      const ordered = /\d/.test(li[2]!);
      let numId = 1;
      if (ordered) {
        if (!currentOrdered || !inList) currentOrdered = 2 + orderedLists++;
        numId = currentOrdered;
      }
      inList = true;
      // Devam satırları (girintili, madde işareti olmayan) aynı maddeye eklenir.
      let text = li[3]!;
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1]!) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i + 1]!)) text += ' ' + lines[++i]!.trim();
      out.push(para(parseInline(text), linkIds, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`));
      continue;
    }
    if (/^\s*>/.test(line)) {
      flushPara();
      endList();
      const q: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]!); i++) q.push(lines[i]!.replace(/^\s*>\s?/, ''));
      i--;
      out.push(para(parseInline(q.join(' ')), linkIds, '<w:pStyle w:val="Quote"/>'));
      continue;
    }
    if (inList && /^\s{2,}/.test(line)) {
      paraLines.push(line);
      continue;
    }
    endList();
    if (/( {2}|\\)$/.test(line)) {
      paraLines.push(line.replace(/( {2,}|\\)$/, '') + '\n');
      continue;
    }
    paraLines.push(line);
  }
  flushPara();
  const xml = out.join('');
  return { xml, linkIds, orderedLists };
}

function stylesXml(lang: string): string {
  const heading = (n: number, size: number, color: string, before: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr>` +
    `<w:rPr><w:b/><w:bCs/><w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W}">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="${lang}" w:eastAsia="${lang}" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr></w:style>` +
    heading(1, 32, '1F3864', 360) +
    heading(2, 28, '1F3864', 280) +
    heading(3, 24, '2F5496', 240) +
    heading(4, 22, '2F5496', 200) +
    heading(5, 22, '404040', 160) +
    heading(6, 22, '404040', 160) +
    `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:after="40"/><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>` +
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Kod"><w:name w:val="Kod"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepLines/><w:pBdr><w:left w:val="single" w:sz="12" w:space="6" w:color="BFBFBF"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="160" w:line="240" w:lineRule="auto"/><w:ind w:left="170"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:customStyle="1" w:styleId="KodKarakter"><w:name w:val="Kod Karakter"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/><w:sz w:val="20"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="A6A6A6"/></w:pBdr><w:ind w:left="284"/></w:pPr><w:rPr><w:i/><w:color w:val="404040"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>` +
    `<w:style w:type="table" w:customStyle="1" w:styleId="TabloKlavuzu"><w:name w:val="Tablo Kılavuzu"/><w:tblPr><w:tblBorders>` +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`).join('') +
    `</w:tblBorders><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
    `</w:styles>`
  );
}

function numberingXml(orderedLists: number): string {
  const levels = (ordered: boolean) =>
    Array.from({ length: 9 }, (_, l) => {
      const bullet = ['•', '◦', '▪'][l % 3]!;
      const fmt = ordered ? `<w:numFmt w:val="${l % 3 === 1 ? 'lowerLetter' : 'decimal'}"/><w:lvlText w:val="%${l + 1}."/>` : `<w:numFmt w:val="bullet"/><w:lvlText w:val="${bullet}"/>`;
      return `<w:lvl w:ilvl="${l}"><w:start w:val="1"/>${fmt}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + l * 360}" w:hanging="360"/></w:pPr></w:lvl>`;
    }).join('');
  let nums = `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
  for (let k = 0; k < orderedLists; k++) {
    nums += `<w:num w:numId="${2 + k}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`;
  }
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}">` +
    `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>` +
    `${nums}</w:numbering>`
  );
}

/** Markdown metninden Word belgesi üretir. */
export function markdownToDocx(markdown: string, opts: DocxOptions = {}): Buffer {
  const lang = opts.lang ?? 'tr-TR';
  const body = bodyXml(markdown, opts.title);
  const sect =
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1134" w:bottom="1417" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body.xml}${sect}</w:body></w:document>`;
  const links = [...body.linkIds]
    .map(
      ([url, id]) =>
        `<Relationship Id="${id}" Type="${R}/hyperlink" Target="${escapeXml(url)}" TargetMode="External"/>`,
    )
    .join('');
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const ct =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';
  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    `<Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/>` +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    `<Relationship Id="rId3" Type="${R}/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  const docRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    `<Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/numbering" Target="numbering.xml"/>` +
    `<Relationship Id="rId3" Type="${R}/settings" Target="settings.xml"/>${links}</Relationships>`;
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="${W}"><w:defaultTabStop w:val="708"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
  const core =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${escapeXml(opts.title ?? '')}</dc:title><dc:creator>${escapeXml(opts.author ?? 'Yonga')}</dc:creator><dc:language>${lang}</dc:language>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
  const app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Yonga</Application></Properties>';
  return writeZip([
    { name: '[Content_Types].xml', data: ct },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: document },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    { name: 'word/styles.xml', data: stylesXml(lang) },
    { name: 'word/numbering.xml', data: numberingXml(body.orderedLists) },
    { name: 'word/settings.xml', data: settings },
    { name: 'docProps/core.xml', data: core },
    { name: 'docProps/app.xml', data: app },
  ]);
}
