// Gateway <-> Web <-> Ajan ortak tipleri.
// Bu dosya YALNIZCA tip içerir; her yerde `import type` ile kullanılır ve çalışma anında silinir.
import type { ChatSource } from './rag.ts';

/** IP izin listesindeki rol. */
export type Role = 'user' | 'admin';

/** Model profilleri: istemciler modele doğrudan değil, profile göre istek atar. */
export type ProfileId = 'sohbet' | 'ajan' | 'hizli' | 'yuksek' | 'derin' | 'embedding' | 'rerank';

/**
 * Efor seviyesi; her biri ayrı profildir ve profilin zinciri o eforun modelini gösterir (katmana göre farklı boyutta):
 * hızlı = hizli (küçük model ya da ana model, düşünme kapalı) · normal = sohbet/ajan · yüksek = yuksek (uzun düşünme;
 * eski istemciler sohbet/ajan + `x-yonga-efor: yuksek` gönderir) · derin = derin (sınırsız düşünme, saatler süren iş).
 */
export type Efor = 'hizli' | 'normal' | 'yuksek' | 'derin';

/** Profil başına istek ayarları (PUT /api/admin/profiles/:id/ayarlar; kurulum sihirbazı da yazar). */
export interface ProfilAyarlari {
  /** İstek gövdesine derin birleştirilir; istemcinin verdiği alan her zaman kazanır. */
  varsayilan: Record<string, unknown>;
  /** `x-yonga-efor: yuksek` başlıklı isteklerde varsayılanın üstüne eklenir. */
  yuksek: Record<string, unknown>;
  /** Düşünme bütçesi (token): 0 = kapalı, -1 = sınırsız, >0 = Gateway akışta sınırlar; null = dokunma. */
  dusunmeButcesi: number | null;
  /** `x-yonga-efor: yuksek` isteklerinde düşünme bütçesi (null ise dusunmeButcesi). */
  yuksekDusunmeButcesi: number | null;
  /** Model sunucusundan ilk yanıta kadar en uzun bekleme (sn); null = genel upstreamTimeoutSec. */
  baslikZamanAsimiSn: number | null;
  /** Akışta iki parça arası en uzun sessizlik (sn); null = genel upstreamIdleTimeoutSec. */
  durmaZamanAsimiSn: number | null;
}

/** GET /v1/models içindeki bir profil. */
export interface V1Model {
  id: ProfileId;
  object: 'model';
  owned_by: 'yonga';
  description: string;
  available: boolean;
  /** Zincirdeki ilk erişilebilir sunucunun bağlam uzunluğu (elle girilen ya da llama-server'dan); bilinmiyorsa null. */
  context_length: number | null;
  efor: Efor | null;
}

export interface AllowedIp {
  id: number;
  /** Tekil IP (10.0.0.12) veya CIDR (10.0.0.0/24). IPv6 da desteklenir. */
  address: string;
  label: string;
  role: Role;
  enabled: boolean;
  createdAt: string;
}

export interface AllowedIpInput {
  address: string;
  label: string;
  role: Role;
  enabled?: boolean;
}

export type BackendStatus = 'up' | 'down' | 'unknown';

/** Bir model uç noktası: "hangi sunucudaki hangi model". */
export interface Backend {
  id: number;
  name: string;
  /** OpenAI uyumlu taban adres, ör. http://10.0.0.50:8000/v1 */
  baseUrl: string;
  /** Sunucudaki model adı (vLLM --served-model-name). */
  model: string;
  /** Varsa çıkarım sunucusunun API anahtarı. Yanıtlarda maskelenir. */
  hasApiKey: boolean;
  enabled: boolean;
  status: BackendStatus;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  /** Aynı anda bu sunucuya gidecek en fazla istek (0 = sınırsız). Fazlası Gateway'de kuyrukta bekler. */
  maxConcurrent: number;
  /** Elle girilen bağlam uzunluğu (token); null = llama-server'dan otomatik. */
  contextLength: number | null;
  /** llama-server'dan son okunan bağlam uzunluğu (önbellek; henüz okunmadıysa null). */
  detectedContextLength: number | null;
  /** Şu an sunucuda süren istek sayısı. */
  active: number;
  /** Model seçicide görünen ad; boşsa sunucu adı. */
  etiket: string;
  /** Kuyrukta bekleyen istek sayısı (arka plan dahil). */
  queued: number;
  /** Bekleyenlerden `x-yonga-oncelik: arka-plan` olanlar. */
  queuedBackground: number;
  /** İlk bekleyenin neden beklediği (ör. aynı router'da başka model çalışıyor); bekleyen yoksa null. */
  queueNote: string | null;
}

export interface BackendInput {
  name: string;
  baseUrl: string;
  model: string;
  /** undefined: değiştirme, '': sil, diğer: ayarla */
  apiKey?: string;
  enabled?: boolean;
  /** 0 = sınırsız. */
  maxConcurrent?: number;
  /** null = otomatik. */
  contextLength?: number | null;
  /** Model seçicide görünen ad (ör. "Qwen3.6-35B-A3B"); '' = sunucu adı. */
  etiket?: string;
}

/**
 * GET /api/modeller: sohbette ve ajanda elle seçilebilen modeller (bir sohbet profilinin zincirindeki etkin sunucular).
 * Seçilen sunucunun adı istekte `x-yonga-model` başlığıyla (web sohbetinde gövdede `model`) gönderilir; o sunucu önce
 * denenir, yanıt vermezse profilin zinciriyle sürer. Efor (düşünme, zaman aşımı) yine profilden gelir.
 */
export interface SecilebilirModel {
  /** Sunucu adı (istekte gönderilen değer). */
  ad: string;
  etiket: string;
  /** Zincirinde ilk sırada olduğu efor profilleri: bu model o eforların varsayılanıdır. */
  eforlar: Efor[];
  durum: BackendStatus;
  /** Bağlam uzunluğu (elle girilen ya da llama-server'dan okunan); bilinmiyorsa null. */
  baglam: number | null;
  /** Görsel girdi (llama.cpp'de mmproj): true/false; henüz öğrenilemediyse null. */
  gorsel: boolean | null;
}

/** Profil = sıralı yedek zinciri. İlk sağlıklı uç nokta kullanılır. */
export interface Profile {
  id: ProfileId;
  label: string;
  description: string;
  /** Öncelik sırasına göre backend id'leri: [birincil, yedek, acil durum, ...] */
  chain: number[];
  /** İstek varsayılanları, düşünme bütçesi ve zaman aşımları. */
  ayarlar: ProfilAyarlari;
}

export interface Me {
  ip: string;
  role: Role;
  admin: {
    /** Henüz yönetici parolası belirlenmemiş (yalnızca bu makineden kurulabilir). */
    setupRequired: boolean;
    /** Kurulum bu istemciden yapılabilir mi (localhost). */
    canSetup: boolean;
    loggedIn: boolean;
  };
  appName: string;
  version: string;
  /** Eski Gateway'de yoktur. */
  istemci?: IstemciBilgisi;
}

/** Bu bilgisayarın istemci kaydı (geçmiş ona aittir) ve üzerinde çalışan yerel ajan. */
export interface IstemciBilgisi {
  /** Bilgisayar adı (yerel ajan bildirir); bilinmiyorsa null. */
  ad: string | null;
  /** Bu bilgisayarda şu an çalışan yerel ajan (http://127.0.0.1:<port>); yoksa null. */
  ajan: { port: number; surum: string | null; /** O bilgisayarda saklanan (CLI modelleriyle yapılmış) sohbet sayısı. */ sohbet: number } | null;
}

export interface ConversationSummary {
  id: string;
  title: string;
  profileId: ProfileId;
  /** Son mesajda kullanılan efor (eski sohbetlerde null). */
  efor?: Efor | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string | null;
  /** Yanıtı üreten backend adı (yalnızca assistant). */
  backend: string | null;
  createdAt: string;
  /** Yanıt yarıda kesildiyse true. */
  incomplete: boolean;
  /** Yanıta bağlam olarak verilen doküman parçaları (yalnızca assistant; koleksiyon seçiliyse). */
  sources: ChatSource[] | null;
  /** Kullanıcının eklediği görsel/belgeler ya da (assistant) üretilen görseller. */
  ekler: EkBilgisi[];
  /** Kullanıcı mesajı bir görsel üretim isteğiyse ayarları (yeniden üretmede kullanılır); değilse null. */
  gorselIstegi: Omit<GorselIstegi, 'istem'> | null;
}

/**
 * Sohbete eklenen dosya. Görsel: görsel destekli modele (mmproj) verilir. Belge: metni okunur ve sohbet boyunca
 * modele verilir (uzunsa soruyla ilgili bölümleri). Üretilen görseller de ek olarak saklanır (uretilen: true).
 */
export interface EkBilgisi {
  id: string;
  ad: string;
  tur: 'gorsel' | 'belge';
  mime: string;
  boyut: number;
  /** Belge: PDF sayfa sayısı (diğerlerinde null). */
  sayfa: number | null;
  /** Belge: okunan metnin uzunluğu (karakter). */
  karakter: number | null;
  /** Görsel boyutu (piksel). */
  genislik: number | null;
  yukseklik: number | null;
  /** Okuma uyarıları (taranmış sayfa, kesilen metin vb.). */
  uyarilar: string[];
  /** Görsel üretimiyle oluşturuldu. */
  uretilen: boolean;
}

/** GET /api/gorsel-uretim: sohbette görsel üretimi yapılabilir mi. */
export interface GorselUretimDurumu {
  kullanilabilir: boolean;
  /** Kullanılamıyorsa nedeni (kullanıcıya gösterilir). */
  neden: string | null;
  /** Üretim modelinin adı (ör. "Z-Image-Turbo Q4_K"). */
  model: string | null;
  boyutlar: GorselBoyutu[];
  varsayilanAdim: number;
  /** Şu an üretim sürüyor ya da sırada bekleyen var. */
  mesgul: boolean;
}

export interface GorselBoyutu {
  /** kare | yatay | dikey | genis */
  ad: string;
  etiket: string;
  genislik: number;
  yukseklik: number;
}

/** POST /api/conversations/:id/gorsel */
export interface GorselIstegi {
  /** Kullanıcının tarifi (Türkçe olabilir). */
  istem: string;
  /** GorselBoyutu.ad; verilmezse kare. */
  boyut?: string;
  adim?: number;
  /** Tekrarlanabilir sonuç için; verilmezse rastgele. */
  tohum?: number;
  /** Tarifi dil modeline ayrıntılı (İngilizce) görsel istemine çevirt (varsayılan: açık, dil modeli varsa). */
  iyilestir?: boolean;
  /** Elle seçilen model (istem iyileştirme için). */
  model?: string | null;
}

export interface Conversation extends ConversationSummary {
  messages: ChatMessage[];
  /** Bu sohbette yanıtlara kaynak olarak kullanılan doküman koleksiyonları. */
  collections: string[];
}

/** Sohbet akışında sunucunun gönderdiği SSE olayları. */
export type ChatStreamEvent =
  | { type: 'start'; userMessageId: number; backend: string }
  /** Modele verilen kaynaklar ([n] alıntı numaralarıyla); `note` arama kısıtlarını açıklar. */
  | { type: 'sources'; sources: ChatSource[]; note: string | null }
  | { type: 'delta'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'done'; messageId: number; title: string }
  | { type: 'error'; message: string }
  /** Model sunucusu meşgul: istek Gateway kuyruğunda bekliyor (start'tan önce, neden değiştikçe). */
  | { type: 'bekliyor'; message: string; kuyruk?: KuyrukSirasi }
  /** Bilgi notu (ör. görsel için görsel destekli model seçildi, belge uzun olduğu için ilgili bölümler verildi). */
  | { type: 'not'; message: string }
  /** Görsel üretiminin aşaması; adım/toplam yalnızca örnekleme sırasında. */
  | { type: 'gorsel-ilerleme'; asama: GorselAsamasi; mesaj: string; adim: number | null; toplam: number | null }
  /** Üretilen görsel (asistan mesajının eki); istem modele verilen son metin, metin asistan mesajına yazılan özet. */
  | { type: 'gorsel'; ek: EkBilgisi; istem: string; metin: string };

export type GorselAsamasi = 'sira' | 'istem' | 'hazirlik' | 'uretim' | 'cozme' | 'bitti';

export interface AuditEntry {
  id: number;
  ts: string;
  ip: string;
  action: string;
  detail: string;
}

export interface SystemInfo {
  version: string;
  nodeVersion: string;
  sqliteVersion: string;
  dataDir: string;
  dbSizeBytes: number;
  /** Veritabanı şema sürümü. */
  schemaVersion: number;
  uptimeSec: number;
  conversationCount: number;
  messageCount: number;
  /** Kurulum paketinden çalışıyorsa kurulum bilgisi; geliştirme ortamında null. */
  install: InstallSummary | null;
  backups: BackupSummary;
}

export interface InstallSummary {
  root: string;
  /** tek: Gateway + motorlar + ajan aynı bilgisayarda. */
  role: 'sunucu' | 'istemci' | 'tek';
  active: string;
  /** Diskteki sürümler (geri dönülebilir), yeniden eskiye. */
  versions: string[];
  history: { tarih: string; islem: string; surum: string; onceki?: string }[];
}

export interface BackupItem {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BackupSummary {
  dir: string;
  keepDays: number;
  items: BackupItem[];
}

export interface ApiError {
  error: string;
}

// ---------------------------------------------------------------- Yönetim → Sunucu

export interface GpuBilgisi {
  ad: string;
  bellekKullanilanMiB: number | null;
  bellekToplamMiB: number | null;
  sicaklikC: number | null;
  kullanimYuzde: number | null;
}

export interface SunucuSistemi {
  gpular: GpuBilgisi[];
  /** nvidia-smi çalışmadıysa açıklama ("GPU bulunamadı"). */
  gpuHata: string | null;
  cpu: string;
  ramToplamMiB: number;
  ramBosMiB: number;
  /** Veri klasörünün bulunduğu disk. */
  disk: { yol: string; bosMiB: number; toplamMiB: number } | null;
  sistemCalismaSn: number;
  gatewayCalismaSn: number;
}

/** İsteğin kuyruktaki yeri. */
export interface KuyrukSirasi {
  /** 1 = sıradaki ilk istek. */
  sira: number;
  /** Aynı model sunucusunda bekleyen istek sayısı. */
  toplam: number;
  /** Aynı model sunucusunda şu an çalışan istek sayısı. */
  calisan: number;
}

/** 'is': ajanın arka plan işi; 'api': anahtarsız gelen /v1 isteği; 'dokuman': vektörleme ve arama sıralaması. */
export type IstekTuru = 'sohbet' | 'ajan' | 'is' | 'api' | 'gorsel' | 'dokuman';

/** GET /api/kuyruk: her kullanıcı görebilir; başkalarının istekleri kimliksizdir. */
export interface KuyrukGorunumu {
  isler: {
    id: number;
    /** Aynı sayı = aynı model sunucusu (tek sıra). */
    hat: number;
    durum: 'calisiyor' | 'bekliyor';
    benim: boolean;
    tur: IstekTuru;
    model: string;
    /** Bekleyenlerde 1'den başlar; çalışanlarda null. */
    sira: number | null;
    sn: number;
    /** Yalnızca kendi bekleyen isteğinde. */
    neden: string | null;
  }[];
}

export interface KuyrukIsi {
  id: number;
  durum: 'calisiyor' | 'bekliyor';
  tur: IstekTuru;
  oncelik: 'etkilesimli' | 'arka-plan';
  /** Bilgisayar adı (yerel ajanı olan istemcilerde). */
  istemci: string | null;
  ip: string | null;
  profil: string | null;
  model: string;
  sira: number | null;
  /** Bekleyende geçen bekleme; çalışanda başlamadan önceki bekleme. */
  beklemeSn: number;
  sureSn: number | null;
  neden: string | null;
}

/** GET /api/admin/kuyruk */
export interface KuyrukAyrintisi {
  hatlar: {
    adres: string;
    sunucular: { ad: string; model: string; sinir: number; calisan: number; bekleyen: number }[];
    /** Önce çalışanlar, sonra sırasıyla bekleyenler. */
    isler: KuyrukIsi[];
  }[];
  /** En yeni önce; Gateway yeniden başlayınca sıfırlanır. */
  gecmis: (Omit<KuyrukIsi, 'durum' | 'sira' | 'neden'> & { bitis: string; sonuc: 'bitti' | 'vazgecildi' })[];
  /** Son bir saatte biten istekler. */
  ozet: { adet: number; bekleyen: number; ortBeklemeSn: number; enUzunBeklemeSn: number; ortSureSn: number };
}

/** nvidia-smi'nin canlı değerleri; sürücünün bildirmediği alanlar null. */
export interface GpuOlcumu extends GpuBilgisi {
  uuid: string;
  gucW: number | null;
  /** Ayarlanan sınır; değiştirilemeyen kartlarda null. */
  gucSiniriW: number | null;
  /** Kartın o an uyguladığı sınır. */
  gucUygulananW: number | null;
  gucEnAzW: number | null;
  gucEnCokW: number | null;
  gucVarsayilanW: number | null;
  fanYuzde: number | null;
  saatMHz: number | null;
  saatEnCokMHz: number | null;
}

/** İsteğe bağlı güç sınırı: yönetici kaydırıcıyı çekene kadar `aktif` false'tur ve hiçbir ayar değiştirilmez. */
export interface GucSiniri {
  destek: boolean;
  /** Desteklenmiyorsa nedeni. */
  neden: string | null;
  aktif: boolean;
  deger: number | null;
  /** Donanımda şu an geçerli değer. */
  simdiki: number | null;
  enAz: number;
  enCok: number;
  /** Sınır kaldırılınca dönülecek değer. */
  varsayilan: number;
  birim: 'W' | '%';
}

export interface GucDurumu {
  cpu: GucSiniri;
  /** GPU uuid → sınır */
  gpu: Record<string, GucSiniri>;
}

/** GET /api/admin/sunucu/olcum */
export interface CanliOlcum {
  zaman: string;
  cpu: {
    ad: string;
    izlek: number;
    kullanimYuzde: number | null;
    /** İşlemci paketinin anlık gücü (RAPL); okunamıyorsa null ve `gucNotu`. */
    gucW: number | null;
    gucNotu: string | null;
    sicaklikC: number | null;
    sicaklikNotu: string | null;
  };
  ramToplamMiB: number;
  ramBosMiB: number;
  gpular: GpuOlcumu[];
  gpuHata: string | null;
  disk: SunucuSistemi['disk'];
  sistemCalismaSn: number;
  gatewayCalismaSn: number;
  guc: GucDurumu;
}

export type MotorDurumKodu = 'calisiyor' | 'baslatiliyor' | 'durdu' | 'hata';

/** denetleyici.json → motorlar[] (kurulum paketi yazar, Gateway okur). */
export interface MotorBilgisi {
  ad: string;
  pid: number | null;
  durum: MotorDurumKodu;
  port: number;
  router: boolean;
  yenidenBaslatma: number;
  sonHata: string | null;
  baslama: string | null;
}

export interface DenetleyiciBilgisi {
  /** Süreç yaşıyor ve durum dosyası taze (15 sn). */
  calisiyor: boolean;
  pid: number | null;
  durum: string | null;
  surum: string | null;
  hazir: boolean;
  cocukPid: number | null;
  port: number | null;
  baslangic: string | null;
  yenidenBaslatma: number;
  sonHata: string | null;
  guncelleme: string | null;
  motorlar: MotorBilgisi[];
  motorHatasi: string | null;
}

export interface GunlukDosyasi {
  ad: string;
  boyut: number;
  degisme: string;
}

/** GET /api/admin/sunucu */
export interface SunucuDurumu {
  sistem: SunucuSistemi;
  /** denetleyici.json yoksa null (geliştirme ortamı). */
  denetleyici: DenetleyiciBilgisi | null;
  denetleyiciDizini: string;
  gunlukler: GunlukDosyasi[];
}

export interface RouterModeli {
  id: string;
  /** llama-server router: unloaded | loading | loaded | sleeping (ya da sunucunun bildirdiği başka değer). */
  durum: string;
  nCtx: number | null;
}

/** GET /api/admin/sunucu/modeller: router modunda çalışan llama-server'lar ve modelleri. */
export interface RouterBilgisi {
  ad: string;
  kok: string;
  kaynak: 'motor' | 'backend';
  modeller: RouterModeli[];
  hata: string | null;
  /** Gateway kuyruğu: bu router'da hangi model kaç istekle çalışıyor, kaç istek bekliyor. */
  kuyruk: { calisan: Record<string, number>; bekleyen: number };
}

export type * from './agent.ts';
export type * from './rag.ts';
export type * from './embedded.ts';
