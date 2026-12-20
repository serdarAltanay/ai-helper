import path from 'node:path';
import { decodeText } from '@yonga/core';
import { readDocx } from './docx.ts';
import { readXlsx } from './xlsx.ts';
import { readPdf, pdfPageCount, type PdfOptions } from './pdf.ts';
import { DocError, type DocKind, type Extracted } from './types.ts';

export { chunkDocument, type ChunkOptions } from './chunk.ts';
export { markdownToDocx, type DocxOptions } from './docxWrite.ts';
export { readPdf, pdfPageCount } from './pdf.ts';
export { readDocx, tableToMarkdown } from './docx.ts';
export { readXlsx } from './xlsx.ts';
export { readHtml, htmlToText, decodeHtmlEntities } from './html.ts';
export { writeXlsx, csvSatirlari, markdownTablolari, type XlsxSheet } from './xlsxWrite.ts';
import { readHtml } from './html.ts';
export { ZipReader, writeZip, ZipError } from './zip.ts';
export { DocError, type Chunk, type DocKind, type DocPart, type Extracted } from './types.ts';

const TEXT_EXT = new Set([
  '.txt', '.text', '.log', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.ini', '.cfg', '.conf', '.toml', '.rst', '.adoc',
  '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh', '.hxx', '.inc', '.s', '.asm', '.ld', '.lds', '.cmake', '.mk', '.py', '.sh', '.ps1', '.bat',
  '.svd', '.dts', '.dtsi',
]);

/** Dosya adından tür; desteklenmiyorsa null. */
export function kindOf(name: string): DocKind | null {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.docx' || ext === '.docm') return 'docx';
  if (ext === '.xlsx' || ext === '.xlsm') return 'xlsx';
  if (ext === '.md' || ext === '.markdown') return 'md';
  if (ext === '.html' || ext === '.htm' || ext === '.xhtml') return 'html';
  if (TEXT_EXT.has(ext) || path.basename(name).toLowerCase() === 'makefile') return 'txt';
  return null;
}

export const SUPPORTED_HINT = 'PDF, DOCX, XLSX, HTML, Markdown ve düz metin/kaynak dosyaları (CSV, XML, JSON, C/C++ …)';

export interface ExtractOptions extends PdfOptions {}

/** Dosya içeriğini türüne göre okur. Desteklenmeyen/bozuk dosyada DocError fırlatır. */
export async function extractDocument(buf: Buffer, name: string, opts: ExtractOptions = {}): Promise<Extracted> {
  const kind = kindOf(name);
  const ext = path.extname(name).toLowerCase();
  if (ext === '.doc' || ext === '.xls' || ext === '.ppt') {
    throw new DocError(`Eski ${ext} biçimi desteklenmiyor. Word/Excel ile ${ext}x olarak kaydedip yeniden deneyin.`);
  }
  if (!kind) throw new DocError(`"${path.basename(name)}" desteklenmeyen bir tür. Desteklenenler: ${SUPPORTED_HINT}.`);
  switch (kind) {
    case 'pdf':
      if (buf.subarray(0, 1024).indexOf('%PDF-') < 0) throw new DocError('Dosya PDF değil (başlık bulunamadı).');
      return readPdf(buf, opts);
    case 'docx':
      return readDocx(buf);
    case 'xlsx':
      return readXlsx(buf);
    case 'html': {
      const t = decodeText(buf);
      if (!t) throw new DocError('Dosya metin değil (ikili içerik).');
      return readHtml(t.text);
    }
    default: {
      const t = decodeText(buf);
      if (!t) throw new DocError('Dosya metin değil (ikili içerik).');
      const title = kind === 'md' ? (/^#\s+(.+)$/m.exec(t.text)?.[1]?.trim() ?? null) : null;
      return { kind, title, pages: null, parts: [{ page: null, text: t.text }], warnings: [] };
    }
  }
}

/** PDF sayfa sayısı (diğer türlerde null) — tamamını okumadan. */
export async function pageCount(buf: Buffer, name: string): Promise<number | null> {
  return kindOf(name) === 'pdf' ? pdfPageCount(buf) : null;
}

/** Okunan dokümanı modele/insana gösterilecek metne çevirir: PDF'te sayfa işaretleri eklenir. */
export function formatExtracted(doc: Extracted): string {
  return doc.parts
    .map((p) => (p.page !== null ? `[Sayfa ${p.page}${p.headingPath?.length ? ` · ${p.headingPath.join(' › ')}` : ''}]\n${p.text}` : p.text))
    .join('\n\n');
}
