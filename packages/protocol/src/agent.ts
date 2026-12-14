// Ajan (çekirdek, terminal, yerel arayüz sunucusu ve web arayüzü) ortak tipleri. YALNIZCA tip.
import type { Diagnostic, MemoryReport, TestReport } from './embedded.ts';

/**
 * İzin modu:
 *  - sor:      her dosya değişikliğinden ve izin listesi dışındaki her komuttan önce kullanıcıya sorulur
 *  - otomatik: sormadan uygulanır, tehlikeli komutlar yine sorulur; tur sonunda ayrıntılı özet
 *  - plan:     salt okunur; ajan yalnızca inceler ve plan üretir
 */
export type AgentMode = 'sor' | 'otomatik' | 'plan';

/**
 * Efor seviyesi (Gateway profili ve istek varsayılanları):
 *  - hizli:  hızlı profil, düşünme kapalı — soru-cevap, küçük düzeltme
 *  - normal: ajan profili — günlük iş
 *  - yuksek: ajan profili + `x-yonga-efor: yuksek` (büyük düşünme bütçesi) — zor hata, tasarım
 *  - derin:  derin profili (en büyük model, en geniş bağlam) — saatler süren iş
 */
export type AgentEffort = 'hizli' | 'normal' | 'yuksek' | 'derin';

export interface AgentToolCall {
  id: string;
  name: string;
  /** Modelden gelen ham JSON metni. */
  args: string;
}

export interface FileChangeStat {
  /** Proje köküne göre yol, `/` ayraçlı. */
  path: string;
  kind: 'olusturuldu' | 'degisti' | 'silindi';
  added: number;
  removed: number;
}

export interface CommandRecord {
  command: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
}

export interface TurnSummary {
  turn: number;
  files: FileChangeStat[];
  commands: CommandRecord[];
  toolCalls: number;
  denied: number;
  durationMs: number;
  /** Kullanıcı durdurdu. */
  stopped: boolean;
  error?: string;
  /** Son istekte kullanılan bağlam (token) ve sınır. */
  context: { used: number; limit: number } | null;
  /** Bu turdaki model çağrısı (adım) sayısı. */
  steps?: number;
  /** Bu turdaki model çağrılarının toplam token kullanımı (sunucunun bildirdiği). */
  tokens?: { prompt: number; completion: number };
  /** Tur adım sınırına ulaştığı için bitti (görev tamamlanmamış olabilir). */
  stepLimit?: boolean;
  /** Model bağlantısı kaç kez koptu/yeniden denendi. */
  retries?: number;
  effort?: AgentEffort;
  /** Turda C/C++ kodu ya da derleme dosyası değiştiyse doğrulama durumu (yoksa alan yok). */
  dogrulama?: TurnVerification;
}

/**
 * derlendi: son değişiklikten sonra başarılı derleme var ve derleyici hatası kalmadı.
 * hatali: değişen dosyalarda derleyici hataları duruyor. derlenmedi: değişiklikten sonra başarılı derleme yok.
 */
export interface TurnVerification {
  durum: 'derlendi' | 'hatali' | 'derlenmedi';
  /** Derleyici hatası kalan dosyalar (göreli yol → hata sayısı). */
  hatalar?: Record<string, number>;
}

export type PermissionKind = 'dosya' | 'komut' | 'okuma';

/**
 *  - evet:   yalnızca bu işlem
 *  - hayir:  reddet (isteğe bağlı not modele iletilir)
 *  - oturum: bu oturum boyunca aynı dosya / aynı komut için tekrar sorma
 *  - hepsi:  bu oturumu otomatik moda geçir
 */
export type PermissionDecision = 'evet' | 'hayir' | 'oturum' | 'hepsi';

export interface PermissionRequest {
  reqId: string;
  toolId: string;
  kind: PermissionKind;
  /** Kısa başlık: "src/uart.cpp dosyasını değiştir" */
  title: string;
  path?: string;
  command?: string;
  /** Birleşik (unified) diff. */
  diff?: string;
  /** Tehlikeli komut, proje dışı okuma vb. uyarı. */
  warning?: string;
  /** "oturum" seçeneği sunulabilir mi (tehlikeli komutlarda sunulmaz). */
  allowSession: boolean;
}

export interface TodoItem {
  text: string;
  status: 'bekliyor' | 'suruyor' | 'tamam';
}

export type ToolDisplay =
  | { kind: 'diff'; path: string; diff: string; added: number; removed: number; created: boolean }
  | { kind: 'command'; command: string; exitCode: number | null; output: string; timedOut: boolean }
  | { kind: 'text'; text: string }
  /** Derleme, statik analiz, test ve bellek raporu: yapılandırılmış sonuç. */
  | {
      kind: 'check';
      /** derleme · analiz · test · bellek · simülasyon (QEMU/Renode) */
      what: 'derleme' | 'analiz' | 'test' | 'bellek' | 'simulasyon';
      command: string | null;
      exitCode: number | null;
      ok: boolean;
      timedOut: boolean;
      durationMs: number;
      errors: number;
      warnings: number;
      diagnostics: Diagnostic[];
      memory: MemoryReport | null;
      tests: TestReport | null;
      /** Ham çıktının kırpılmış hâli. */
      output: string;
    }
  /** clangd kod gezinme: konum listesi (tanım, başvurular, çağıranlar…), dosya taslağı ya da tip bilgisi. */
  | {
      kind: 'nav';
      action: NavAction;
      /** Sorgulanan sembol (ya da dosya). */
      target: string | null;
      items: NavItem[];
      /** Kırpılmadan önceki toplam sonuç sayısı. */
      total: number;
      /** hover: tip/boyut/makro açılımı metni. */
      text: string | null;
      note: string | null;
    };

export type NavAction = 'definition' | 'references' | 'hover' | 'outline' | 'search' | 'callers' | 'callees' | 'diagnostics';

export interface NavItem {
  /** Proje köküne göre (`/` ayraçlı) ya da proje dışındaysa mutlak yol. */
  file: string;
  line: number;
  /** Satırın kaynak metni (kırpılmış). */
  text: string;
  /** Sembol adı ve türü (outline, search, callers). */
  label?: string;
  /** outline: iç içe düzey. */
  depth?: number;
}

/**
 * Oturum olayları. `delta`, `reasoning`, `assistant_start` geçicidir (diske yazılmaz);
 * diğerleri `.yonga/sessions/<id>.jsonl` dosyasına satır satır yazılır ve oturum bunlardan yeniden kurulur.
 */
export type AgentEvent =
  | { t: 'session'; id: string; root: string; mode: AgentMode; created: string; version: string; effort?: AgentEffort }
  | { t: 'user'; turn: number; text: string; at: string }
  | { t: 'assistant_start'; turn: number }
  | { t: 'delta'; text: string }
  | { t: 'reasoning'; text: string }
  | { t: 'assistant'; turn: number; content: string; reasoning: string; toolCalls: AgentToolCall[]; backend: string | null }
  | { t: 'tool_start'; id: string; name: string; title: string }
  | { t: 'permission'; req: PermissionRequest }
  | { t: 'permission_result'; reqId: string; decision: PermissionDecision; note?: string }
  | { t: 'tool_result'; id: string; name: string; title: string; ok: boolean; denied: boolean; output: string; display?: ToolDisplay }
  | { t: 'todo'; items: TodoItem[] }
  | { t: 'mode'; mode: AgentMode }
  | { t: 'effort'; effort: AgentEffort }
  /** Model çağrısı geçici bir hatayla (ağ, 5xx, akış ortasında kopma) bitti; `waitMs` sonra yeniden denenecek. */
  | { t: 'model_retry'; turn: number; attempt: number; reason: string; waitMs: number; discarded: boolean }
  /** Modele iletilen sistem notu (geçmişe kullanıcı mesajı olarak girer; ör. yanıt uzunluk sınırında kesildi). */
  | { t: 'steer'; turn: number; text: string }
  /** `upToTurn` öncesindeki turlar bu özetle değiştirildi (tam döküm diskte kalır, session_search ile aranabilir). */
  | { t: 'compact'; upToTurn: number; summary: string; tokensBefore: number }
  /** Bu araç çağrılarının eski çıktıları bağlamdan çıkarıldı (kalıcı; önbellek önekini korumak için bir kez yapılır). */
  | { t: 'prune'; ids: string[] }
  /** Geçici: son istekteki bağlam kullanımı. */
  | { t: 'usage'; used: number; limit: number }
  | { t: 'turn_end'; summary: TurnSummary }
  | { t: 'undo'; turn: number; restored: string[]; conflicts: string[] }
  | { t: 'notice'; text: string }
  | { t: 'error'; message: string };

/** Yerel sunucunun tarayıcıya gönderdiği sıralı olay. */
export type AgentEnvelope = { seq: number; ev: AgentEvent };

export interface AgentSessionInfo {
  id: string;
  root: string;
  title: string;
  mode: AgentMode;
  created: string;
  updated: string;
  turns: number;
  busy: boolean;
  effort?: AgentEffort;
  /** Elle seçilen model (Gateway sunucu adı); null = efora göre. */
  model?: string | null;
  /** Oturum bir arka plan işine aitse işin kimliği. */
  job?: string | null;
}

export interface AgentSessionState {
  info: AgentSessionInfo;
  /** Diske yazılmış olayların tamamı (seq ile). */
  events: AgentEnvelope[];
  /** Akış sürüyorsa o ana kadarki yarım yanıt. */
  partial: { content: string; reasoning: string } | null;
}

export interface AgentInfo {
  version: string;
  gateway: string;
  gatewayOk: boolean;
  gatewayError: string | null;
  /** Gateway'in sürümü (erişilebiliyorsa). */
  gatewayVersion: string | null;
  /** Kurulu (paketten) bir kopyaysa ve Gateway daha yeni bir sürüm sunuyorsa o sürüm. */
  updateAvailable: string | null;
  platform: string;
  defaultMode: AgentMode;
  defaultEffort?: AgentEffort;
  home: string;
}

export interface FolderEntry {
  name: string;
  path: string;
}

export interface FolderListing {
  /** Listelenen klasör; null = kökler (sürücüler ve kısayollar). */
  path: string | null;
  parent: string | null;
  entries: FolderEntry[];
}

export interface RecentFolder {
  path: string;
  name: string;
  lastUsed: string;
}

export interface UndoResult {
  restored: string[];
  /** Ajan değişikliğinden sonra elle değiştirilmiş dosyalar (zorla geri alınmadıysa dokunulmaz). */
  conflicts: string[];
}

// ---------------------------------------------------------------- arka plan işleri (yonga is …)

/**
 *  - basliyor:     süreç başlatıldı, henüz ilk durum yazılmadı
 *  - calisiyor:    süreç canlı
 *  - bitti:        model işi tamamladı (turu kendisi bitirdi)
 *  - suresi-doldu: verilen süre bitti, iş durduruldu
 *  - durduruldu:   kullanıcı durdurdu (yonga is durdur)
 *  - hata:         model ya da ajan hatası (yeniden deneme penceresi doldu vb.)
 *  - kesildi:      süreç beklenmedik biçimde sonlandı (çökme, bilgisayar kapandı) — `yonga is devam` ile sürer
 */
export type JobStatus = 'basliyor' | 'calisiyor' | 'bitti' | 'suresi-doldu' | 'durduruldu' | 'hata' | 'kesildi';

/** `<proje>/.yonga/isler/<id>/durum.json` */
export interface JobState {
  surum: 1;
  id: string;
  gorev: string;
  /** Proje klasörü. */
  kok: string;
  efor: AgentEffort;
  mod: AgentMode;
  /** `--sunucu` ile verilen Gateway adresi; yoksa iş süreci config.json'dakini kullanır. */
  sunucu?: string;
  /** Elle seçilen model (Gateway sunucu adı); yoksa efora göre. */
  model?: string;
  durum: JobStatus;
  pid: number | null;
  baslangic: string;
  /** Süre sınırı (ISO). */
  bitisHedefi: string;
  bitis: string | null;
  /** Süreç canlıyken en çok 15 sn'de bir güncellenir. */
  guncelleme: string;
  oturum: string | null;
  tur: number;
  adim: number;
  token: { istem: number; uretim: number };
  degisenDosyalar: string[];
  komutlar: number;
  /** Model bağlantı kopması / yeniden deneme sayısı. */
  kopma: number;
  /** Adım sınırına gelip kendiliğinden devam etme sayısı. */
  devam: number;
  /** `yonga is devam` ile yeniden başlatma sayısı. */
  yenidenBaslatma: number;
  /** Son olayın kısa açıklaması. */
  sonEtkinlik: string | null;
  hata: string | null;
}
