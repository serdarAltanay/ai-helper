export type DocKind = 'pdf' | 'docx' | 'xlsx' | 'md' | 'txt' | 'html';

/**
 * Dokümanın bir parçası: PDF'te bir sayfa, XLSX'te bir çalışma sayfası, diğerlerinde dokümanın tamamı.
 * Metin Markdown benzeridir: başlıklar "#", tablolar "|" satırlarıdır.
 */
export interface DocPart {
  /** PDF sayfa numarası (1'den başlar); diğer türlerde null. */
  page: number | null;
  text: string;
  /** Parçanın başındaki bölüm yolu (PDF yer imlerinden ya da XLSX sayfa adından). */
  headingPath?: string[];
}

export interface Extracted {
  kind: DocKind;
  title: string | null;
  /** PDF sayfa sayısı; diğer türlerde null. */
  pages: number | null;
  parts: DocPart[];
  /** Okuma sırasında karşılaşılan, kullanıcıya gösterilecek uyarılar (taranmış sayfa vb.). */
  warnings: string[];
}

export interface Chunk {
  seq: number;
  /** Bölüm yolu: "28 USART › 28.6 USART registers › 28.6.4 Control register 1" */
  heading: string;
  pageFrom: number | null;
  pageTo: number | null;
  text: string;
}

export class DocError extends Error {}
