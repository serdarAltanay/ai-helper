import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface GatewayConfig {
  host: string;
  port: number;
  /** SQLite veritabanı ve diğer kalıcı verilerin klasörü. */
  dataDir: string;
  /** Derlenmiş web arayüzü (apps/web/dist). Yoksa yalnızca API çalışır. */
  webDist: string;
  /** 127.0.0.1 / ::1 her zaman yönetici sayılır (ilk kurulum için gerekli). */
  trustLocalhost: boolean;
  /** Model sunucularının sağlık kontrolü aralığı. */
  healthIntervalSec: number;
  /** Model sunucusundan ilk yanıta kadar beklenecek süre (profilde baslikZamanAsimiSn yoksa). */
  upstreamTimeoutSec: number;
  /** Akışta iki parça arası en uzun sessizlik (profilde durmaZamanAsimiSn yoksa). 0 = sınırsız. */
  upstreamIdleTimeoutSec: number;
  /**
   * Denetleyici (kurulum paketi) klasörü: denetleyici.json, komut, gunluk\. Boşsa Gateway'in çalışma dizini
   * (kurulu sistemde <kök>\sunucu). Dosyalar yoksa Yönetim → Sunucu "denetleyici yok" der.
   */
  supervisorDir: string;
  /** GPU bilgisi için çalıştırılacak program. */
  nvidiaSmi: string;
  /** Denetim kayıtlarının saklanma süresi. */
  auditRetentionDays: number;
  /** Yönetici oturumu süresi. */
  adminSessionHours: number;
  /** Uygulama adı (arayüzde görünür). */
  appName: string;
  /** Günlük veritabanı yedeklerinin klasörü (boşsa <dataDir>/yedekler). Ayrı bir diskte olması önerilir. */
  backupDir: string;
  /** Kaç günlük yedek tutulacağı (0: günlük yedek kapalı). */
  backupKeepDays: number;
  /**
   * Görsel üretimi planı: "gorsel" bölümü olan JSON (kurulumun yazdığı sunucu\motor\plan.json). Boşsa
   * <supervisorDir>\motor\plan.json. Dosya ya da bölüm yoksa görsel üretimi kapalıdır.
   */
  gorselPlan: string;
  /** Plandaki ${motor} yer tutucusu: kurulu motor klasörü (denetleyici YONGA_MOTOR_DIR ile verir). */
  motorDir: string;
  /** Görsel üretiminin en uzun süresi. */
  gorselZamanAsimiSn: number;
}

const defaults: GatewayConfig = {
  host: '0.0.0.0',
  port: 8780,
  dataDir: './data',
  webDist: '../web/dist',
  trustLocalhost: true,
  healthIntervalSec: 30,
  upstreamTimeoutSec: 300,
  upstreamIdleTimeoutSec: 300,
  supervisorDir: '',
  nvidiaSmi: 'nvidia-smi',
  auditRetentionDays: 365,
  adminSessionHours: 12,
  appName: 'Yonga',
  backupDir: '',
  backupKeepDays: 14,
  gorselPlan: '',
  motorDir: '',
  gorselZamanAsimiSn: 900,
};

/**
 * Yapılandırma sırası (sonraki öncekini ezer):
 *   1. varsayılanlar
 *   2. YONGA_CONFIG ile verilen JSON dosyası (yoksa çalışma dizinindeki gateway.config.json)
 *   3. ortam değişkenleri: YONGA_HOST, YONGA_PORT, YONGA_DATA_DIR, YONGA_WEB_DIST
 */
export function loadConfig(): GatewayConfig {
  const file = process.env.YONGA_CONFIG ?? 'gateway.config.json';
  let fromFile: Partial<GatewayConfig> = {};
  if (existsSync(file)) {
    fromFile = JSON.parse(readFileSync(file, 'utf8')) as Partial<GatewayConfig>;
  } else if (process.env.YONGA_CONFIG) {
    throw new Error(`Yapılandırma dosyası bulunamadı: ${file}`);
  }

  const cfg: GatewayConfig = { ...defaults, ...fromFile };
  if (process.env.YONGA_HOST) cfg.host = process.env.YONGA_HOST;
  if (process.env.YONGA_PORT) cfg.port = Number(process.env.YONGA_PORT);
  if (process.env.YONGA_DATA_DIR) cfg.dataDir = process.env.YONGA_DATA_DIR;
  if (process.env.YONGA_WEB_DIST) cfg.webDist = process.env.YONGA_WEB_DIST;
  if (process.env.YONGA_MOTOR_DIR) cfg.motorDir = process.env.YONGA_MOTOR_DIR;
  return finalize(cfg);
}

/** Varsayılanların üstüne verilen değerlerle yapılandırma (testler; dosya ve ortam değişkeni okunmaz). */
export function makeConfig(over: Partial<GatewayConfig>): GatewayConfig {
  return finalize({ ...defaults, ...over });
}

function finalize(cfg: GatewayConfig): GatewayConfig {
  cfg.dataDir = resolve(cfg.dataDir);
  cfg.backupDir = cfg.backupDir ? resolve(cfg.backupDir) : resolve(cfg.dataDir, 'yedekler');
  cfg.webDist = resolve(cfg.webDist);
  cfg.supervisorDir = resolve(cfg.supervisorDir || '.');
  cfg.gorselPlan = resolve(cfg.gorselPlan || resolve(cfg.supervisorDir, 'motor', 'plan.json'));
  return cfg;
}
