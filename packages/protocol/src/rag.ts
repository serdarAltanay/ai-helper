// Doküman koleksiyonları ve arama (RAG) ortak tipleri. YALNIZCA tip.

export interface Collection {
  /** Kısa kimlik: harf, rakam, tire (ör. "stm32f4", "kodlama-standardi"). */
  id: string;
  name: string;
  description: string;
  createdAt: string;
  documentCount: number;
  chunkCount: number;
  /** Vektörü üretilmiş parça sayısı (embedding sunucusu yoksa 0 olabilir; arama yine anahtar kelimeyle çalışır). */
  embeddedCount: number;
  /** İşlenmeyi bekleyen ya da işlenen doküman sayısı. */
  pendingCount: number;
}

export interface CollectionInput {
  id: string;
  name: string;
  description?: string;
}

export type DocumentStatus = 'bekliyor' | 'isleniyor' | 'hazir' | 'hata';

export interface DocumentInfo {
  id: number;
  collectionId: string;
  name: string;
  kind: string;
  sizeBytes: number;
  sha256: string;
  pages: number | null;
  title: string | null;
  status: DocumentStatus;
  /** İşleme sırasındaki ilerleme metni ("sayfa 120/1749") ya da hata. */
  progress: string | null;
  error: string | null;
  warnings: string[];
  chunkCount: number;
  embeddedCount: number;
  /** Vektörleri üreten model (sunucudaki model adı). */
  embedModel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RagHit {
  chunkId: number;
  collectionId: string;
  documentId: number;
  documentName: string;
  heading: string;
  pageFrom: number | null;
  pageTo: number | null;
  text: string;
  /** Son sıralama puanı (yeniden sıralayıcı varsa onun puanı). */
  score: number;
  /** Bulunduğu yöntemler: anahtar kelime, vektör. */
  via: ('kelime' | 'vektor')[];
}

export interface RagSearchRequest {
  query: string;
  /** Boş/yok: tüm koleksiyonlar. */
  collections?: string[];
  /** Döndürülecek sonuç sayısı (1–20, varsayılan 6). */
  k?: number;
}

export interface RagSearchResult {
  hits: RagHit[];
  /** Hangi yöntemler kullanıldı; vektör ya da yeniden sıralama kullanılamadıysa nedeni. */
  modes: { keyword: true; vector: boolean; rerank: boolean };
  notes: string[];
  tookMs: number;
}

/** Sohbet yanıtına eklenen kaynak (alıntı numarası [n] ile eşleşir). */
export interface ChatSource {
  n: number;
  collectionId: string;
  documentId: number;
  documentName: string;
  heading: string;
  pageFrom: number | null;
  pageTo: number | null;
  text: string;
}
