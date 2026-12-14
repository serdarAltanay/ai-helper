// Doküman koleksiyonları ve arama (RAG).
//
// Tasarım (bakım ve yedeklilik öncelikli):
// - Özgün dosyalar dataDir/documents altında içerik özetiyle (SHA-256) saklanır; ayrıştırıcı iyileşince yeniden işlenebilir.
// - İçe alma iki aşamalıdır: (1) okuma + parçalama + anahtar kelime dizini — GPU gerektirmez, doküman hemen aranabilir;
//   (2) vektör üretimi — "embedding" profili erişilebilir olduğunda arka planda tamamlanır.
// - Arama hibrittir: BM25 (SQLite FTS5; register adları gibi tam terimler için şart) + vektör benzerliği, RRF ile birleştirilir,
//   "rerank" profili tanımlıysa yeniden sıralanır. Embedding ya da rerank sunucusu düşerse arama anahtar kelimeyle sürer.
// - Vektörler hangi modelle üretildiyse onunla etiketlenir; sorgu vektörü AYNI modelden istenir (yedek embedding modeli
//   farklı bir uzay üretir, karıştırılmaz).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Collection, CollectionInput, DocumentInfo, DocumentStatus, RagHit, RagSearchRequest, RagSearchResult } from '@yonga/protocol';
import { chunkDocument, DocError, extractDocument, kindOf, SUPPORTED_HINT } from '@yonga/documents';
import type { Db } from './db.ts';
import { getSetting, nowIso, setSetting, tx } from './db.ts';
import type { BackendRegistry } from './backends.ts';

export const DEFAULT_QUERY_INSTRUCTION =
  'Given a technical question, retrieve passages from embedded software documentation (datasheets, reference manuals, coding standards) that answer it';

const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const EMBED_BATCH = 16;
const EMBED_INPUT_MAX = 6000;
const CANDIDATES = 40;
const RERANK_POOL = 24;

export class RagError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface DocRow {
  id: number;
  collection_id: string;
  name: string;
  kind: string;
  size_bytes: number;
  sha256: string;
  pages: number | null;
  title: string | null;
  status: DocumentStatus;
  error: string | null;
  warnings: string;
  created_at: string;
  updated_at: string;
  chunk_count?: number;
  embedded_count?: number;
  embed_model?: string | null;
}

interface HitRow {
  id: number;
  heading: string;
  page_from: number | null;
  page_to: number | null;
  text: string;
  doc_id: number;
  name: string;
  collection_id: string;
}

interface VecSet {
  dim: number;
  ids: number[];
  vecs: Float32Array;
}

/** Türkçe noktasız/noktalı i farkını kaldırır (FTS5 unicode61 "ı" harfini "i"ye indirgemez). */
export const fold = (s: string) => s.replace(/[ıİ]/g, 'i');

const STOP = new Set(
  'a an the of to in on for and or is are be by with as at from how what which this that ve veya ile bir bu şu da de mi mu ne nasil nedir icin gibi olan olarak hangi neden kadar daha en çok cok'.split(' '),
);

/** Kullanıcı sorgusundan güvenli bir FTS5 sorgusu: terimler OR ile; alt çizgili adlar öbek; uzun sözcükler için önek. */
export function ftsQuery(q: string): string | null {
  const words = fold(q.toLocaleLowerCase('tr')).match(/[\p{L}\p{N}_]+/gu) ?? [];
  const terms = new Set<string>();
  for (const w of words) {
    const parts = w.split('_').filter(Boolean);
    if (!parts.length) continue;
    if (parts.length > 1) {
      terms.add(`"${parts.join(' ')}"`);
      continue;
    }
    const t = parts[0]!;
    if (t.length < 2 || STOP.has(t)) continue;
    terms.add(`"${t}"`);
    // Türkçe ekler için kaba kök: uzun, yalnızca harf içeren sözcüklerde önek araması.
    if (t.length >= 7 && /^\p{L}+$/u.test(t)) terms.add(`"${t.slice(0, Math.max(5, Math.ceil(t.length * 0.65)))}"*`);
    if (terms.size >= 32) break;
  }
  return terms.size ? [...terms].join(' OR ') : null;
}

function normalize(v: number[]): Float32Array {
  const out = new Float32Array(v.length);
  let n = 0;
  for (const x of v) n += x * x;
  const inv = n > 0 ? 1 / Math.sqrt(n) : 0;
  for (let i = 0; i < v.length; i++) out[i] = v[i]! * inv;
  return out;
}

function errText(err: unknown): string {
  const e = err as Error & { cause?: { code?: string } };
  return e?.cause?.code ?? e?.message ?? String(err);
}

export class RagService {
  private readonly db: Db;
  private readonly registry: BackendRegistry;
  private readonly filesDir: string;
  private readonly log: (msg: string) => void;
  private readonly queue: number[] = [];
  private working = false;
  private embedding = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly vecCache = new Map<string, VecSet>();
  readonly progress = new Map<number, string>();
  lastEmbedError: string | null = null;

  constructor(db: Db, registry: BackendRegistry, dataDir: string, log: (msg: string) => void) {
    this.db = db;
    this.registry = registry;
    this.filesDir = path.join(dataDir, 'documents');
    this.log = log;
  }

  start(): void {
    // Kapanırken yarım kalan işler yeniden kuyruğa.
    this.db.prepare(`UPDATE documents SET status = 'bekliyor' WHERE status = 'isleniyor'`).run();
    const pending = this.db.prepare(`SELECT id FROM documents WHERE status = 'bekliyor' ORDER BY id`).all() as { id: number }[];
    for (const r of pending) this.enqueue(r.id);
    void this.embedPass();
    this.timer = setInterval(() => void this.embedPass(), 60_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------ ayarlar

  get queryInstruction(): string {
    return getSetting(this.db, 'rag_query_instruction') ?? DEFAULT_QUERY_INSTRUCTION;
  }

  set queryInstruction(v: string) {
    setSetting(this.db, 'rag_query_instruction', v.trim());
  }

  status() {
    return {
      embedAvailable: this.registry.isProfileAvailable('embedding'),
      rerankAvailable: this.registry.isProfileAvailable('rerank'),
      lastEmbedError: this.lastEmbedError,
      queue: this.queue.length + (this.working ? 1 : 0),
      queryInstruction: this.queryInstruction,
      defaultQueryInstruction: DEFAULT_QUERY_INSTRUCTION,
    };
  }

  // ------------------------------------------------------------ koleksiyonlar

  collections(): Collection[] {
    const rows = this.db
      .prepare(
        `SELECT c.id, c.name, c.description, c.created_at,
           (SELECT COUNT(*) FROM documents d WHERE d.collection_id = c.id) AS documents,
           (SELECT COUNT(*) FROM documents d WHERE d.collection_id = c.id AND d.status IN ('bekliyor', 'isleniyor')) AS pending,
           (SELECT COUNT(*) FROM chunks k JOIN documents d ON d.id = k.document_id WHERE d.collection_id = c.id) AS chunks,
           (SELECT COUNT(*) FROM chunks k JOIN documents d ON d.id = k.document_id WHERE d.collection_id = c.id AND k.embedding IS NOT NULL) AS embedded
         FROM collections c ORDER BY c.name`,
      )
      .all() as { id: string; name: string; description: string; created_at: string; documents: number; pending: number; chunks: number; embedded: number }[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      createdAt: r.created_at,
      documentCount: r.documents,
      chunkCount: r.chunks,
      embeddedCount: r.embedded,
      pendingCount: r.pending,
    }));
  }

  collectionIds(): string[] {
    return (this.db.prepare('SELECT id FROM collections ORDER BY id').all() as { id: string }[]).map((r) => r.id);
  }

  createCollection(input: CollectionInput): Collection {
    const id = (input.id ?? '').trim().toLowerCase();
    const name = (input.name ?? '').trim();
    if (!ID_RE.test(id)) throw new RagError(400, 'Kimlik küçük harf, rakam ve tire içermeli (ör. "stm32f4", "kodlama-standardi"); en fazla 48 karakter.');
    if (!name) throw new RagError(400, 'Ad boş olamaz.');
    if (this.db.prepare('SELECT 1 FROM collections WHERE id = ?').get(id)) throw new RagError(409, `"${id}" kimlikli koleksiyon zaten var.`);
    this.db.prepare('INSERT INTO collections (id, name, description, created_at) VALUES (?, ?, ?, ?)').run(id, name.slice(0, 120), (input.description ?? '').trim().slice(0, 500), nowIso());
    return this.collections().find((c) => c.id === id)!;
  }

  updateCollection(id: string, input: Partial<CollectionInput>): Collection {
    const cur = this.db.prepare('SELECT name, description FROM collections WHERE id = ?').get(id) as { name: string; description: string } | undefined;
    if (!cur) throw new RagError(404, 'Koleksiyon bulunamadı.');
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    if (!name) throw new RagError(400, 'Ad boş olamaz.');
    const description = input.description !== undefined ? input.description.trim() : cur.description;
    this.db.prepare('UPDATE collections SET name = ?, description = ? WHERE id = ?').run(name.slice(0, 120), description.slice(0, 500), id);
    return this.collections().find((c) => c.id === id)!;
  }

  deleteCollection(id: string): void {
    if (!this.db.prepare('SELECT 1 FROM collections WHERE id = ?').get(id)) throw new RagError(404, 'Koleksiyon bulunamadı.');
    const docs = this.db.prepare('SELECT id FROM documents WHERE collection_id = ?').all(id) as { id: number }[];
    for (const d of docs) this.deleteDocument(d.id);
    this.db.prepare('DELETE FROM collections WHERE id = ?').run(id);
    this.invalidate(id);
  }

  /** Koleksiyondaki tüm vektörleri siler; şu anki embedding modeliyle yeniden üretilir. */
  reembed(id: string): void {
    if (!this.db.prepare('SELECT 1 FROM collections WHERE id = ?').get(id)) throw new RagError(404, 'Koleksiyon bulunamadı.');
    this.db
      .prepare('UPDATE chunks SET embedding = NULL, emb_model = NULL WHERE document_id IN (SELECT id FROM documents WHERE collection_id = ?)')
      .run(id);
    this.invalidate(id);
    void this.embedPass();
  }

  // ------------------------------------------------------------ dokümanlar

  private filePath(sha: string): string {
    return path.join(this.filesDir, sha.slice(0, 2), sha);
  }

  private toInfo(r: DocRow): DocumentInfo {
    let warnings: string[] = [];
    try {
      warnings = JSON.parse(r.warnings) as string[];
    } catch {
      /* eski/bozuk kayıt */
    }
    return {
      id: r.id,
      collectionId: r.collection_id,
      name: r.name,
      kind: r.kind,
      sizeBytes: r.size_bytes,
      sha256: r.sha256,
      pages: r.pages,
      title: r.title,
      status: r.status,
      progress: this.progress.get(r.id) ?? (r.status === 'bekliyor' ? 'sırada' : null),
      error: r.error,
      warnings,
      chunkCount: r.chunk_count ?? 0,
      embeddedCount: r.embedded_count ?? 0,
      embedModel: r.embed_model ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private docQuery(where: string): string {
    return `SELECT d.*,
        (SELECT COUNT(*) FROM chunks k WHERE k.document_id = d.id) AS chunk_count,
        (SELECT COUNT(*) FROM chunks k WHERE k.document_id = d.id AND k.embedding IS NOT NULL) AS embedded_count,
        (SELECT k.emb_model FROM chunks k WHERE k.document_id = d.id AND k.emb_model IS NOT NULL GROUP BY k.emb_model ORDER BY COUNT(*) DESC LIMIT 1) AS embed_model
      FROM documents d WHERE ${where}`;
  }

  documents(collectionId: string): DocumentInfo[] {
    if (!this.db.prepare('SELECT 1 FROM collections WHERE id = ?').get(collectionId)) throw new RagError(404, 'Koleksiyon bulunamadı.');
    const rows = this.db.prepare(this.docQuery('d.collection_id = ?') + ' ORDER BY d.created_at DESC, d.id DESC').all(collectionId) as unknown as DocRow[];
    return rows.map((r) => this.toInfo(r));
  }

  document(id: number): DocumentInfo | null {
    const r = this.db.prepare(this.docQuery('d.id = ?')).get(id) as unknown as DocRow | undefined;
    return r ? this.toInfo(r) : null;
  }

  addDocument(collectionId: string, rawName: string, buf: Buffer): DocumentInfo {
    if (!this.db.prepare('SELECT 1 FROM collections WHERE id = ?').get(collectionId)) throw new RagError(404, 'Koleksiyon bulunamadı.');
    const name = path.basename(rawName.replace(/\\/g, '/')).trim().slice(0, 200);
    if (!name) throw new RagError(400, 'Dosya adı gerekli.');
    if (!buf.length) throw new RagError(400, 'Dosya boş.');
    const ext = path.extname(name).toLowerCase();
    if (ext === '.doc' || ext === '.xls' || ext === '.ppt') throw new RagError(415, `Eski ${ext} biçimi desteklenmiyor; Word/Excel ile ${ext}x olarak kaydedin.`);
    const kind = kindOf(name);
    if (!kind) throw new RagError(415, `"${name}" desteklenmeyen bir tür. Desteklenenler: ${SUPPORTED_HINT}.`);
    const sha = createHash('sha256').update(buf).digest('hex');
    const dup = this.db.prepare('SELECT name FROM documents WHERE collection_id = ? AND sha256 = ?').get(collectionId, sha) as { name: string } | undefined;
    if (dup) throw new RagError(409, `Bu dosya bu koleksiyonda zaten var ("${dup.name}").`);
    const file = this.filePath(sha);
    if (!existsSync(file)) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, buf);
    }
    const now = nowIso();
    const id = Number(
      this.db
        .prepare(
          `INSERT INTO documents (collection_id, name, kind, size_bytes, sha256, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'bekliyor', ?, ?)`,
        )
        .run(collectionId, name, kind, buf.length, sha, now, now).lastInsertRowid,
    );
    this.enqueue(id);
    return this.document(id)!;
  }

  private deleteChunks(docId: number): void {
    this.db.prepare('DELETE FROM chunks_fts WHERE rowid IN (SELECT id FROM chunks WHERE document_id = ?)').run(docId);
    this.db.prepare('DELETE FROM chunks WHERE document_id = ?').run(docId);
  }

  deleteDocument(id: number): DocumentInfo {
    const r = this.db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as unknown as DocRow | undefined;
    if (!r) throw new RagError(404, 'Doküman bulunamadı.');
    const info = this.toInfo(r);
    tx(this.db, () => {
      this.deleteChunks(id);
      this.db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    });
    const qi = this.queue.indexOf(id);
    if (qi >= 0) this.queue.splice(qi, 1);
    // Aynı dosya başka koleksiyonda yoksa özgün kopyayı da sil.
    if (!this.db.prepare('SELECT 1 FROM documents WHERE sha256 = ?').get(r.sha256)) {
      try {
        unlinkSync(this.filePath(r.sha256));
      } catch {
        /* zaten yok */
      }
    }
    this.invalidate(r.collection_id);
    return info;
  }

  /** Dokümanı baştan işler (ör. ayrıştırıcı güncellendikten sonra). */
  reindex(id: number): DocumentInfo {
    const r = this.db.prepare('SELECT collection_id FROM documents WHERE id = ?').get(id) as { collection_id: string } | undefined;
    if (!r) throw new RagError(404, 'Doküman bulunamadı.');
    if (this.progress.has(id)) throw new RagError(409, 'Doküman şu anda işleniyor.');
    tx(this.db, () => {
      this.deleteChunks(id);
      this.db.prepare(`UPDATE documents SET status = 'bekliyor', error = NULL, updated_at = ? WHERE id = ?`).run(nowIso(), id);
    });
    this.invalidate(r.collection_id);
    this.enqueue(id);
    return this.document(id)!;
  }

  chunks(docId: number, offset: number, limit: number) {
    const total = (this.db.prepare('SELECT COUNT(*) AS n FROM chunks WHERE document_id = ?').get(docId) as { n: number }).n;
    const rows = this.db
      .prepare('SELECT seq, heading, page_from, page_to, text, emb_model FROM chunks WHERE document_id = ? ORDER BY seq LIMIT ? OFFSET ?')
      .all(docId, limit, offset) as { seq: number; heading: string; page_from: number | null; page_to: number | null; text: string; emb_model: string | null }[];
    return {
      total,
      chunks: rows.map((r) => ({ seq: r.seq, heading: r.heading, pageFrom: r.page_from, pageTo: r.page_to, text: r.text, embedModel: r.emb_model })),
    };
  }

  // ------------------------------------------------------------ içe alma

  private enqueue(id: number): void {
    if (!this.queue.includes(id)) this.queue.push(id);
    void this.work();
  }

  private async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    try {
      while (this.queue.length) {
        const id = this.queue.shift()!;
        await this.ingest(id);
      }
    } finally {
      this.working = false;
    }
    void this.embedPass();
  }

  private async ingest(id: number): Promise<void> {
    const row = this.db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as unknown as DocRow | undefined;
    if (!row || row.status === 'hazir') return;
    this.db.prepare(`UPDATE documents SET status = 'isleniyor', updated_at = ? WHERE id = ?`).run(nowIso(), id);
    this.progress.set(id, 'okunuyor');
    const t0 = Date.now();
    try {
      const buf = readFileSync(this.filePath(row.sha256));
      const ex = await extractDocument(buf, row.name, { onProgress: (p, t) => this.progress.set(id, `sayfa ${p}/${t}`) });
      this.progress.set(id, 'parçalanıyor');
      const chunks = chunkDocument(ex);
      if (!chunks.length) throw new DocError(ex.warnings[0] ?? 'Dokümanda okunabilir metin bulunamadı.');
      tx(this.db, () => {
        this.deleteChunks(id);
        const ins = this.db.prepare('INSERT INTO chunks (document_id, seq, heading, page_from, page_to, text) VALUES (?, ?, ?, ?, ?, ?)');
        const fts = this.db.prepare('INSERT INTO chunks_fts (rowid, body) VALUES (?, ?)');
        for (const c of chunks) {
          const rowid = ins.run(id, c.seq, c.heading, c.pageFrom, c.pageTo, c.text).lastInsertRowid;
          fts.run(rowid, fold(`${row.name}\n${c.heading}\n${c.text}`));
        }
        this.db
          .prepare(`UPDATE documents SET status = 'hazir', error = NULL, pages = ?, title = ?, warnings = ?, updated_at = ? WHERE id = ?`)
          .run(ex.pages, ex.title, JSON.stringify(ex.warnings), nowIso(), id);
      });
      this.log(`doküman işlendi: ${row.name} (${chunks.length} parça, ${((Date.now() - t0) / 1000).toFixed(1)} sn)`);
    } catch (err) {
      const msg = err instanceof DocError ? err.message : `İşlenemedi: ${errText(err)}`;
      this.db.prepare(`UPDATE documents SET status = 'hata', error = ?, updated_at = ? WHERE id = ?`).run(msg, nowIso(), id);
      this.log(`doküman işlenemedi: ${row.name}: ${msg}`);
    } finally {
      this.progress.delete(id);
      this.invalidate(row.collection_id);
    }
  }

  // ------------------------------------------------------------ vektörler

  private async embed(inputs: string[], model: string | undefined, signal: AbortSignal): Promise<{ vectors: Float32Array[]; model: string }> {
    const { backend, response, release } = await this.registry.open('embedding', '/embeddings', { input: inputs, encoding_format: 'float' }, signal, { model });
    let json: { data?: { embedding: number[]; index?: number }[] };
    try {
      if (!response.ok) {
        const text = (await response.text().catch(() => '')).slice(0, 200);
        throw new Error(`${backend.name}: HTTP ${response.status} ${text}`.trim());
      }
      json = (await response.json()) as typeof json;
    } finally {
      release();
    }
    const data = [...(json.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (data.length !== inputs.length || !data.every((d) => Array.isArray(d.embedding) && d.embedding.length > 0)) {
      throw new Error(`${backend.name}: geçersiz embedding yanıtı`);
    }
    return { vectors: data.map((d) => normalize(d.embedding)), model: backend.model };
  }

  /** Koleksiyonda en çok kullanılan vektör modeli (karışık modelden kaçınmak için tercih edilir). */
  private collectionModel(collectionIds: string[]): { model: string; others: number } | null {
    if (!collectionIds.length) return null;
    const rows = this.db
      .prepare(
        `SELECT k.emb_model AS m, COUNT(*) AS n FROM chunks k JOIN documents d ON d.id = k.document_id
          WHERE d.collection_id IN (${collectionIds.map(() => '?').join(',')}) AND k.emb_model IS NOT NULL
          GROUP BY k.emb_model ORDER BY n DESC`,
      )
      .all(...collectionIds) as { m: string; n: number }[];
    if (!rows.length) return null;
    return { model: rows[0]!.m, others: rows.slice(1).reduce((s, r) => s + r.n, 0) };
  }

  /** Vektörü eksik parçaları, erişilebilir embedding sunucusuyla tamamlar. Hata olursa sonraki turda yeniden dener. */
  async embedPass(): Promise<void> {
    if (this.embedding || this.working) return;
    if (!this.registry.candidates('embedding').length) return;
    this.embedding = true;
    const failed = new Set<string>();
    try {
      for (;;) {
        const excl = [...failed];
        const next = this.db
          .prepare(
            `SELECT d.collection_id AS c FROM chunks k JOIN documents d ON d.id = k.document_id
              WHERE k.embedding IS NULL AND d.status = 'hazir'${excl.length ? ` AND d.collection_id NOT IN (${excl.map(() => '?').join(',')})` : ''} LIMIT 1`,
          )
          .get(...excl) as { c: string } | undefined;
        if (!next) {
          if (!failed.size) this.lastEmbedError = null;
          return;
        }
        const rows = this.db
          .prepare(
            `SELECT k.id, k.heading, k.text, d.name, d.title FROM chunks k JOIN documents d ON d.id = k.document_id
              WHERE k.embedding IS NULL AND d.status = 'hazir' AND d.collection_id = ? ORDER BY k.id LIMIT ?`,
          )
          .all(next.c, EMBED_BATCH) as { id: number; heading: string; text: string; name: string; title: string | null }[];
        const preferred = this.collectionModel([next.c])?.model;
        try {
          const res = await this.embed(
            rows.map((r) => `${r.title ?? r.name}\n${r.heading}\n\n${r.text}`.slice(0, EMBED_INPUT_MAX)),
            preferred,
            AbortSignal.timeout(180_000),
          );
          tx(this.db, () => {
            const up = this.db.prepare('UPDATE chunks SET embedding = ?, emb_model = ? WHERE id = ?');
            rows.forEach((r, i) => up.run(Buffer.from(res.vectors[i]!.buffer), res.model, r.id));
          });
          this.invalidate(next.c);
        } catch (err) {
          failed.add(next.c);
          this.lastEmbedError = preferred
            ? `"${next.c}" koleksiyonu "${preferred}" modeliyle vektörlenmiş; bu model şu an erişilemiyor (${errText(err)}). Modeli değiştirdiyseniz koleksiyonu yeniden vektörleyin.`
            : errText(err);
        }
      }
    } finally {
      this.embedding = false;
    }
  }

  private invalidate(collectionId: string): void {
    for (const k of this.vecCache.keys()) if (k.startsWith(`${collectionId}\u0000`)) this.vecCache.delete(k);
  }

  private vecSet(collectionId: string, model: string): VecSet | null {
    const key = `${collectionId}\u0000${model}`;
    const cached = this.vecCache.get(key);
    if (cached) return cached;
    const rows = this.db
      .prepare(
        `SELECT k.id, k.embedding FROM chunks k JOIN documents d ON d.id = k.document_id
          WHERE d.collection_id = ? AND d.status = 'hazir' AND k.emb_model = ? AND k.embedding IS NOT NULL`,
      )
      .all(collectionId, model) as { id: number; embedding: Uint8Array }[];
    if (!rows.length) return null;
    const dim = rows[0]!.embedding.byteLength / 4;
    const vecs = new Float32Array(rows.length * dim);
    const ids: number[] = [];
    for (const r of rows) {
      if (r.embedding.byteLength !== dim * 4) continue;
      const f = new Float32Array(r.embedding.buffer.slice(r.embedding.byteOffset, r.embedding.byteOffset + r.embedding.byteLength));
      vecs.set(f, ids.length * dim);
      ids.push(r.id);
    }
    const set = { dim, ids, vecs: vecs.subarray(0, ids.length * dim) };
    this.vecCache.set(key, set);
    return set;
  }

  // ------------------------------------------------------------ arama

  private keywordSearch(query: string, cols: string[], limit: number): number[] {
    const q = ftsQuery(query);
    if (!q) return [];
    try {
      const rows = this.db
        .prepare(
          `SELECT f.rowid AS id FROM chunks_fts f JOIN chunks k ON k.id = f.rowid JOIN documents d ON d.id = k.document_id
            WHERE chunks_fts MATCH ? AND d.status = 'hazir' AND d.collection_id IN (${cols.map(() => '?').join(',')})
            ORDER BY bm25(chunks_fts) LIMIT ?`,
        )
        .all(q, ...cols, limit) as { id: number }[];
      return rows.map((r) => r.id);
    } catch {
      return [];
    }
  }

  private vectorSearch(q: Float32Array, cols: string[], model: string, limit: number): number[] {
    const top: { id: number; s: number }[] = [];
    for (const c of cols) {
      const set = this.vecSet(c, model);
      if (!set || set.dim !== q.length) continue;
      const { dim, ids, vecs } = set;
      for (let i = 0; i < ids.length; i++) {
        let s = 0;
        const o = i * dim;
        for (let j = 0; j < dim; j++) s += q[j]! * vecs[o + j]!;
        if (top.length < limit || s > top[top.length - 1]!.s) {
          let at = top.length;
          while (at > 0 && top[at - 1]!.s < s) at--;
          top.splice(at, 0, { id: ids[i]!, s });
          if (top.length > limit) top.pop();
        }
      }
    }
    return top.map((t) => t.id);
  }

  private async rerank(query: string, rows: HitRow[], signal: AbortSignal): Promise<number[]> {
    const documents = rows.map((r) => `${r.heading}\n${r.text}`.slice(0, 4000));
    const { backend, response, release } = await this.registry.open('rerank', '/rerank', { query, documents, top_n: documents.length }, signal);
    let json: { results?: { index: number; relevance_score?: number; score?: number }[] } | { index: number; score: number }[];
    try {
      if (!response.ok) throw new Error(`${backend.name}: HTTP ${response.status}`);
      json = (await response.json()) as typeof json;
    } finally {
      response.body?.cancel().catch(() => {});
      release();
    }
    const results = Array.isArray(json) ? json : (json.results ?? []);
    const scores = new Array<number>(rows.length).fill(-Infinity);
    for (const r of results) if (r.index >= 0 && r.index < rows.length) scores[r.index] = ('relevance_score' in r ? r.relevance_score : undefined) ?? r.score ?? -Infinity;
    if (scores.every((s) => s === -Infinity)) throw new Error(`${backend.name}: geçersiz rerank yanıtı`);
    return scores;
  }

  async search(req: RagSearchRequest): Promise<RagSearchResult> {
    const t0 = Date.now();
    const query = (req.query ?? '').trim().slice(0, 2000);
    if (!query) throw new RagError(400, 'Arama metni boş olamaz.');
    const k = Math.min(20, Math.max(1, Math.round(req.k ?? 6)));
    const all = this.collectionIds();
    const notes: string[] = [];
    let cols = all;
    if (req.collections?.length) {
      cols = req.collections.filter((c) => all.includes(c));
      const missing = req.collections.filter((c) => !all.includes(c));
      if (missing.length) notes.push(`Bulunamayan koleksiyon: ${missing.join(', ')}`);
    }
    const modes = { keyword: true as const, vector: false, rerank: false };
    if (!cols.length) return { hits: [], modes, notes: [...notes, 'Aranacak koleksiyon yok.'], tookMs: Date.now() - t0 };

    const kw = this.keywordSearch(query, cols, CANDIDATES);
    let vec: number[] = [];
    const cm = this.collectionModel(cols);
    if (cm) {
      try {
        const instr = this.queryInstruction;
        const { vectors } = await this.embed([instr ? `Instruct: ${instr}\nQuery: ${query}` : query], cm.model, AbortSignal.timeout(30_000));
        vec = this.vectorSearch(vectors[0]!, cols, cm.model, CANDIDATES);
        modes.vector = true;
        if (cm.others) notes.push(`${cm.others} parça farklı bir modelle vektörlenmiş; yalnızca anahtar kelimeyle aranabildi. Koleksiyonu yeniden vektörleyin.`);
      } catch (err) {
        notes.push(`Vektör araması yapılamadı (${cm.model}): ${errText(err)}. Yalnızca anahtar kelimeyle arandı.`);
      }
    } else if (kw.length) {
      notes.push('Vektörler henüz üretilmedi; yalnızca anahtar kelimeyle arandı.');
    }

    // Karşılıklı sıra birleştirme (RRF): iki listede de üst sıralarda olan parçalar öne çıkar.
    const fused = new Map<number, { s: number; via: Set<'kelime' | 'vektor'> }>();
    const addList = (ids: number[], via: 'kelime' | 'vektor') =>
      ids.forEach((id, rank) => {
        const e = fused.get(id) ?? { s: 0, via: new Set() };
        e.s += 1 / (60 + rank);
        e.via.add(via);
        fused.set(id, e);
      });
    addList(kw, 'kelime');
    addList(vec, 'vektor');
    const pool = [...fused.entries()].sort((a, b) => b[1].s - a[1].s).slice(0, RERANK_POOL);
    if (!pool.length) return { hits: [], modes, notes, tookMs: Date.now() - t0 };

    const ids = pool.map(([id]) => id);
    const rowById = new Map(
      (
        this.db
          .prepare(
            `SELECT k.id, k.heading, k.page_from, k.page_to, k.text, d.id AS doc_id, d.name, d.collection_id
               FROM chunks k JOIN documents d ON d.id = k.document_id WHERE k.id IN (${ids.map(() => '?').join(',')})`,
          )
          .all(...ids) as unknown as HitRow[]
      ).map((r) => [r.id, r]),
    );
    let ranked = pool.filter(([id]) => rowById.has(id)).map(([id, e]) => ({ row: rowById.get(id)!, score: e.s, via: [...e.via] }));

    if (ranked.length > 1 && this.registry.candidates('rerank').length) {
      try {
        const scores = await this.rerank(query, ranked.map((r) => r.row), AbortSignal.timeout(30_000));
        ranked = ranked.map((r, i) => ({ ...r, score: scores[i]! })).sort((a, b) => b.score - a.score);
        modes.rerank = true;
      } catch (err) {
        notes.push(`Yeniden sıralama yapılamadı: ${errText(err)}`);
      }
    }

    // Vektör araması her zaman "en yakın" bir şey döndürür, ilgisiz olsa bile. Anahtar kelimeyle de doğrulanmayan
    // parçalardan yalnızca ilk üçü tutulur; böylece ilgisiz bağlam modele taşınmaz.
    ranked = ranked.filter((r, i) => r.via.includes('kelime') || i < 3);
    const hits: RagHit[] = ranked.slice(0, k).map((r) => ({
      chunkId: r.row.id,
      collectionId: r.row.collection_id,
      documentId: r.row.doc_id,
      documentName: r.row.name,
      heading: r.row.heading,
      pageFrom: r.row.page_from,
      pageTo: r.row.page_to,
      text: r.row.text,
      score: Math.round(r.score * 10000) / 10000,
      via: r.via,
    }));
    return { hits, modes, notes, tookMs: Date.now() - t0 };
  }
}
