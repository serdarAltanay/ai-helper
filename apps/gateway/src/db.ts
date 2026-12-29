import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

// Node'un yerleşik SQLite modülü kullanılır: derlenmesi gereken yerel modül yok,
// çevrimdışı kurulumda ek bağımlılık yok. Node sürümü sabitlendiği için davranış değişmez.

/** Sıralı şema göçleri. Yeni değişiklik = dizinin SONUNA yeni eleman. Var olanlar asla değiştirilmez. */
const migrations: string[] = [
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE allowed_ips (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    address    TEXT NOT NULL UNIQUE,
    label      TEXT NOT NULL DEFAULT '',
    role       TEXT NOT NULL CHECK (role IN ('user', 'admin')),
    enabled    INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE backends (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL UNIQUE,
    base_url   TEXT NOT NULL,
    model      TEXT NOT NULL,
    api_key    TEXT NOT NULL DEFAULT '',
    enabled    INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE profiles (
    id          TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE profile_chain (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    backend_id INTEGER NOT NULL REFERENCES backends(id) ON DELETE CASCADE,
    position   INTEGER NOT NULL,
    PRIMARY KEY (profile_id, backend_id)
  );

  CREATE TABLE conversations (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    owner_ip   TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_conversations_owner ON conversations(owner_ip, updated_at DESC);

  CREATE TABLE messages (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content         TEXT NOT NULL,
    reasoning       TEXT,
    backend         TEXT,
    incomplete      INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL
  );
  CREATE INDEX idx_messages_conversation ON messages(conversation_id, id);

  CREATE TABLE audit_log (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    ts     TEXT NOT NULL,
    ip     TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_audit_ts ON audit_log(ts);

  CREATE TABLE admin_sessions (
    token      TEXT PRIMARY KEY,
    ip         TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );

  INSERT INTO profiles (id, label, description) VALUES
    ('sohbet',    'Sohbet',    'Etkileşimli soru-cevap, kod inceleme, mimari tartışma'),
    ('ajan',      'Ajan',      'Araç kullanan kodlama ajanı: uzun bağlam ve tool calling'),
    ('hizli',     'Hızlı',     'Özetleme, başlık üretimi, bağlam sıkıştırma'),
    ('embedding', 'Embedding', 'Doküman arama (RAG) için vektör üretimi');
  `,
  // 2: doküman koleksiyonları (RAG)
  `
  INSERT INTO profiles (id, label, description) VALUES
    ('rerank', 'Yeniden sıralama', 'Doküman aramasında sonuçları yeniden sıralar (isteğe bağlı; /v1/rerank)');

  ALTER TABLE conversations ADD COLUMN collections TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE messages ADD COLUMN sources TEXT;

  CREATE TABLE collections (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
  );

  CREATE TABLE documents (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    kind          TEXT NOT NULL,
    size_bytes    INTEGER NOT NULL,
    sha256        TEXT NOT NULL,
    pages         INTEGER,
    title         TEXT,
    status        TEXT NOT NULL CHECK (status IN ('bekliyor', 'isleniyor', 'hazir', 'hata')),
    error         TEXT,
    warnings      TEXT NOT NULL DEFAULT '[]',
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    UNIQUE (collection_id, sha256)
  );
  CREATE INDEX idx_documents_status ON documents(status);

  -- Parça metni + (varsa) normalize edilmiş Float32 vektörü ve onu üreten model.
  CREATE TABLE chunks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    seq         INTEGER NOT NULL,
    heading     TEXT NOT NULL DEFAULT '',
    page_from   INTEGER,
    page_to     INTEGER,
    text        TEXT NOT NULL,
    embedding   BLOB,
    emb_model   TEXT
  );
  CREATE INDEX idx_chunks_doc ON chunks(document_id, seq);
  CREATE INDEX idx_chunks_unembedded ON chunks(document_id) WHERE embedding IS NULL;

  -- Anahtar kelime dizini (BM25). İçeriksiz: metin chunks tablosunda; rowid = chunks.id.
  CREATE VIRTUAL TABLE chunks_fts USING fts5(body, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
  `,
  // 3: efor seviyeleri (derin profili, profil ayarları), eşzamanlılık sınırı ve bağlam uzunluğu
  `
  INSERT INTO profiles (id, label, description) VALUES
    ('derin', 'Derin', 'Saatler süren işler: en büyük model, sınırsız düşünme, en geniş bağlam');

  -- Profil ayarları JSON olarak (bkz. ProfilAyarlari). Değerler kurulum sihirbazının varsayılanlarıyla aynı.
  ALTER TABLE profiles ADD COLUMN ayarlar TEXT NOT NULL DEFAULT '{}';
  UPDATE profiles SET ayarlar = '{"dusunmeButcesi":0,"yuksekDusunmeButcesi":0,"baslikZamanAsimiSn":300,"durmaZamanAsimiSn":120}' WHERE id = 'hizli';
  UPDATE profiles SET ayarlar = '{"yuksek":{"max_tokens":32768},"dusunmeButcesi":4096,"yuksekDusunmeButcesi":16384,"baslikZamanAsimiSn":900,"durmaZamanAsimiSn":300}' WHERE id = 'sohbet';
  UPDATE profiles SET ayarlar = '{"yuksek":{"max_tokens":65536},"dusunmeButcesi":4096,"yuksekDusunmeButcesi":32768,"baslikZamanAsimiSn":1800,"durmaZamanAsimiSn":600}' WHERE id = 'ajan';
  UPDATE profiles SET ayarlar = '{"dusunmeButcesi":-1,"yuksekDusunmeButcesi":-1,"baslikZamanAsimiSn":3600,"durmaZamanAsimiSn":1800}' WHERE id = 'derin';

  -- 0 = sınırsız. context_length NULL = llama-server'dan otomatik.
  ALTER TABLE backends ADD COLUMN max_concurrent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE backends ADD COLUMN context_length INTEGER;

  ALTER TABLE conversations ADD COLUMN efor TEXT;
  `,
  // 4: yüksek efor kendi profilinde (katmanda ayrı modeli olabilir), model seçicide görünen sunucu etiketi
  `
  INSERT INTO profiles (id, label, description) VALUES
    ('yuksek', 'Yüksek', 'Zor hata ve tasarım: uzun düşünme, uzun yanıt; katmanda ayrı (daha büyük) model olabilir');
  UPDATE profiles SET ayarlar = '{"varsayilan":{"max_tokens":65536},"yuksek":{"max_tokens":65536},"dusunmeButcesi":32768,"yuksekDusunmeButcesi":32768,"baslikZamanAsimiSn":1800,"durmaZamanAsimiSn":600}' WHERE id = 'yuksek';
  -- Var olan kurulumda davranış değişmesin: yüksek, ajan profiliyle aynı modelleri kullanır (kurulum yeniden ayarlar).
  INSERT INTO profile_chain (profile_id, backend_id, position)
    SELECT 'yuksek', backend_id, position FROM profile_chain WHERE profile_id = 'ajan';

  ALTER TABLE backends ADD COLUMN etiket TEXT NOT NULL DEFAULT '';
  `,
  // 5: sohbet ekleri (görsel ve belge) ve üretilen görseller. Dosyalar <veri>\ekler altında içerik özetiyle durur;
  //    belgenin okunan metni (parçalar, JSON) burada saklanır. message_id NULL: yüklendi, henüz gönderilmedi.
  `
  CREATE TABLE ekler (
    id              TEXT PRIMARY KEY,
    owner_ip        TEXT NOT NULL,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
    message_id      INTEGER,
    ad              TEXT NOT NULL,
    tur             TEXT NOT NULL CHECK (tur IN ('gorsel', 'belge')),
    mime            TEXT NOT NULL,
    boyut           INTEGER NOT NULL,
    sha256          TEXT NOT NULL,
    sayfa           INTEGER,
    karakter        INTEGER,
    genislik        INTEGER,
    yukseklik       INTEGER,
    uyarilar        TEXT NOT NULL DEFAULT '[]',
    uretilen        INTEGER NOT NULL DEFAULT 0,
    parcalar        TEXT,
    created_at      TEXT NOT NULL
  );
  CREATE INDEX idx_ekler_mesaj ON ekler(conversation_id, message_id);
  CREATE INDEX idx_ekler_sha ON ekler(sha256);
  -- Görsel üretim isteği: {"boyut","adim","tohum","iyilestir"} (düz sohbet mesajında NULL)
  ALTER TABLE messages ADD COLUMN istek TEXT;
  `,
  // 6: istemci anahtarı: geçmiş IP adresine değil istemciye bağlanır (istemci.ts). Eski kayıtlarda istemci_id NULL kalır;
  //    o adreste ilk tanınan istemci üstlenir. Anahtarın kendisi değil özeti saklanır.
  `
  CREATE TABLE istemciler (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ad           TEXT NOT NULL DEFAULT '',
    son_ip       TEXT NOT NULL,
    olusturma    TEXT NOT NULL,
    son_gorulme  INTEGER NOT NULL,
    ajan_port    INTEGER,
    ajan_surum   TEXT,
    ajan_gorulme INTEGER
  );
  CREATE INDEX idx_istemciler_ip ON istemciler(son_ip);
  CREATE TABLE istemci_anahtarlari (
    ozet        TEXT PRIMARY KEY,
    istemci_id  INTEGER NOT NULL REFERENCES istemciler(id) ON DELETE CASCADE,
    tur         TEXT NOT NULL CHECK (tur IN ('ajan', 'tarayici')),
    olusturma   TEXT NOT NULL,
    son_gorulme INTEGER NOT NULL
  );
  CREATE INDEX idx_istemci_anahtarlari ON istemci_anahtarlari(istemci_id);
  ALTER TABLE conversations ADD COLUMN istemci_id INTEGER;
  CREATE INDEX idx_conversations_istemci ON conversations(istemci_id, updated_at);
  ALTER TABLE ekler ADD COLUMN istemci_id INTEGER;
  `,
];

export type Db = DatabaseSync;

/** Bu sürümün bildiği şema sürümü. */
export const SCHEMA_VERSION = migrations.length;

export function openDb(dataDir: string): Db {
  mkdirSync(dataDir, { recursive: true });
  // Eski ad (ajan.db): açılmadan önce bir kez yeni ada taşınır.
  if (!existsSync(join(dataDir, 'yonga.db')) && existsSync(join(dataDir, 'ajan.db'))) {
    for (const ext of ['', '-wal', '-shm']) if (existsSync(join(dataDir, `ajan.db${ext}`))) renameSync(join(dataDir, `ajan.db${ext}`), join(dataDir, `yonga.db${ext}`));
  }
  const db = new DatabaseSync(join(dataDir, 'yonga.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const current = row.user_version;
  if (current > migrations.length) {
    throw new Error(
      `Veritabanı şeması (${current}) bu sürümün tanıdığından (${migrations.length}) yeni; daha yeni bir Yonga sürümüyle yükseltilmiş. ` +
        'Önceki sürüme dönülüyorsa güncelleme öncesi yedek geri yüklenmelidir: yonga-kurulum geri-al --veri-geri-yukle',
    );
  }
  for (let v = current; v < migrations.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(migrations[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Veritabanı göçü ${v + 1} başarısız: ${(err as Error).message}`);
    }
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function getSetting(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Basit işlem sarmalayıcı. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
