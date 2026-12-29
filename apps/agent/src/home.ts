// Kullanıcı klasöründeki ayarlar ve durum:  %USERPROFILE%\.yonga\   (YONGA_HOME ile değiştirilebilir)
//   config.json   kalıcı ayarlar (Gateway adresi, varsayılan mod, bağlam sınırı…)
//   state.json    son kullanılan klasörler ve oturum dizini (oturum kimliği → proje klasörü)
//   ui-anahtar    yerel arayüz erişim anahtarı (her çalıştırmada aynı kalır)
//   cli.json      harici CLI model kaynakları ve API anahtarları (@yonga/core cli-model.ts)
//   istemci.json  bu bilgisayarın istemci anahtarı (sohbet geçmişi buna bağlıdır; istemci.ts)
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentEffort, AgentMode, RecentFolder } from '@yonga/protocol';
import { DEFAULT_AGENT_CONFIG, isEffort, type AgentConfig } from '@yonga/core';
import { compareVersions, Install } from '@yonga/kurulum';
import { istemciBasliklari, istemciKimligi, type IstemciKimligi } from './istemci.ts';

export const VERSION: string = (
  JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')) as { version: string }
).version;

/** Paketle gelen araçlar: kurulumda <kök>araclar (başlatıcı YONGA_ARACLAR'ı ayarlar), geliştirmede depo kökündeki tools. */
export const BUNDLED_TOOLS = process.env.YONGA_ARACLAR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tools');

/** Kurulu kopya ve Gateway daha yeni sürüm sunuyorsa o sürüm; aksi hâlde null. */
export function newerVersion(gatewayVersion: string | null | undefined): string | null {
  if (!gatewayVersion || !Install.current()) return null;
  return compareVersions(gatewayVersion, VERSION) > 0 ? gatewayVersion : null;
}

/** "otomatik": değer efordan ya da Gateway'den gelir. */
export type Auto<T> = T | 'otomatik';

export interface UserConfig {
  /** Gateway adresi, ör. http://10.0.0.5:8780 */
  sunucu: string;
  mod: AgentMode;
  /** Varsayılan efor: hizli | normal | yuksek | derin */
  efor: AgentEffort;
  /** Normal eforun Gateway profili. */
  profil: string;
  hizliProfili: string;
  /** Yüksek eforun profili; "" = normal profil + x-yonga-efor: yuksek (yüksek profili olmayan eski Gateway). */
  yuksekProfili: string;
  derinProfili: string;
  /**
   * Elle seçilen model (Gateway'deki sunucu adı; liste: yonga modeller). "otomatik": efora göre. Seçilen model önce
   * denenir, yanıt vermezse eforun zinciri sürer; düşünme ve zaman aşımları efordan gelir.
   */
  model: string;
  ozetProfili: string;
  /** Bağlam penceresi (token). "otomatik": Gateway'in bildirdiği context_length (güvenlik payıyla). */
  baglamSiniri: Auto<number>;
  /** Bir turdaki en fazla model çağrısı. "otomatik": efora göre (hızlı 40, normal 80, yüksek 150, derin 300). */
  maksAdim: Auto<number>;
  /** Model isteğinde ilk veri parçasına kadar bekleme (sn). "otomatik": efora göre; 0: sınırsız. */
  modelIlkYanitSn: Auto<number>;
  /** Akış sürerken iki parça arası en fazla sessizlik (sn). "otomatik": efora göre; 0: sınırsız. */
  modelDurmaSn: Auto<number>;
  /** Geçici model hatalarında yeniden deneme penceresi (sn): etkileşimli kullanım. */
  yenidenDenemeSn: number;
  /** Aynı pencere, arka plan işlerinde (yonga is). */
  isYenidenDenemeSn: number;
  /** Arka plan işlerinin varsayılan süresi, ör. "12sa", "90dk". */
  isSuresi: string;
  komutZamanAsimiSn: number;
  yeniDosyaSatirSonu: 'lf' | 'crlf';
  dusunmeyiGeriGonder: boolean;
  port: number;
  /** Araç yolları: { "cppcheck": "D:/araclar/cppcheck/cppcheck.exe" }. Boşsa PATH ve bilinen klasörler aranır. */
  araclar: Record<string, string>;
}

const DEFAULTS: UserConfig = {
  sunucu: DEFAULT_AGENT_CONFIG.server,
  mod: 'sor',
  efor: 'normal',
  profil: DEFAULT_AGENT_CONFIG.profile,
  hizliProfili: DEFAULT_AGENT_CONFIG.fastProfile,
  yuksekProfili: DEFAULT_AGENT_CONFIG.highProfile,
  derinProfili: DEFAULT_AGENT_CONFIG.deepProfile,
  model: 'otomatik',
  ozetProfili: DEFAULT_AGENT_CONFIG.summaryProfile,
  baglamSiniri: 'otomatik',
  maksAdim: 'otomatik',
  modelIlkYanitSn: 'otomatik',
  modelDurmaSn: 'otomatik',
  yenidenDenemeSn: 120,
  isYenidenDenemeSn: 1800,
  isSuresi: '12sa',
  komutZamanAsimiSn: DEFAULT_AGENT_CONFIG.commandTimeoutSec,
  yeniDosyaSatirSonu: 'lf',
  dusunmeyiGeriGonder: true,
  port: 8781,
  araclar: {},
};

interface State {
  recent: { path: string; lastUsed: string }[];
  sessions: Record<string, string>;
  /** Arka plan işi kimliği → proje klasörü. */
  jobs: Record<string, string>;
}

function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export const isMode = (m: unknown): m is AgentMode => m === 'sor' || m === 'otomatik' || m === 'plan';

/**
 * Eski sürümler config.json'u ilk açılışta TÜM varsayılanlarla yazıyordu; bu değerler kullanıcı seçimi değildir.
 * Bu yüzden eski varsayılanla birebir aynı değer "otomatik" sayılır (bağlam Gateway'den, adım sınırı efordan gelir).
 */
const LEGACY_DEFAULTS: Partial<Record<keyof UserConfig, number>> = { baglamSiniri: 131072, maksAdim: 80 };

/** Pozitif sayı verilmişse o; "otomatik", eksik, eski varsayılan ya da geçersizse null. 0'a izin verilen alanlarda zeroOk. */
function explicitNum(c: UserConfig, key: keyof UserConfig, zeroOk = false): number | null {
  const v = c[key] as unknown;
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (LEGACY_DEFAULTS[key] === v) return null;
  if (v < 0 || (!zeroOk && v === 0)) return null;
  return v;
}

/** Ayar klasörü: YONGA_HOME, eski AJAN_HOME, ~/.yonga; ~/.yonga yoksa ve eski ~/.ajan varsa o kullanılır. */
export function defaultHomeDir(): string {
  const env = process.env.YONGA_HOME ?? process.env.AJAN_HOME;
  if (env) return env;
  const fresh = path.join(homedir(), '.yonga');
  const legacy = path.join(homedir(), '.ajan');
  return !existsSync(fresh) && existsSync(legacy) ? legacy : fresh;
}

export class Home {
  readonly dir: string;
  readonly config: UserConfig;
  private kimlik: IstemciKimligi | null = null;

  constructor() {
    this.dir = defaultHomeDir();
    mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, 'config.json');
    let user: Partial<UserConfig> = {};
    if (existsSync(file)) {
      try {
        user = JSON.parse(readFileSync(file, 'utf8')) as Partial<UserConfig>;
      } catch (err) {
        throw new Error(`${file} okunamadı: ${(err as Error).message}`);
      }
    } else {
      writeFileSync(file, JSON.stringify(DEFAULTS, null, 2) + '\n');
    }
    this.config = { ...DEFAULTS, ...user };
    if (process.env.YONGA_SUNUCU) this.config.sunucu = process.env.YONGA_SUNUCU;
    if (!isMode(this.config.mod)) this.config.mod = 'sor';
    if (!isEffort(this.config.efor)) this.config.efor = 'normal';
  }

  /** Bu bilgisayarın istemci anahtarı (ilk kullanımda üretilir). */
  istemci(): IstemciKimligi {
    return (this.kimlik ??= istemciKimligi(this.dir));
  }

  agentConfig(overrides: Partial<UserConfig> = {}): AgentConfig {
    const c = { ...this.config, ...overrides };
    return {
      ...DEFAULT_AGENT_CONFIG,
      server: c.sunucu.replace(/\/+$/, ''),
      extraHeaders: istemciBasliklari(this.istemci()),
      cliDir: this.dir,
      profile: c.profil,
      fastProfile: c.hizliProfili,
      highProfile: typeof c.yuksekProfili === 'string' ? c.yuksekProfili : DEFAULT_AGENT_CONFIG.highProfile,
      deepProfile: c.derinProfili,
      model: typeof c.model === 'string' && c.model.trim() && c.model.trim().toLowerCase() !== 'otomatik' ? c.model.trim() : null,
      summaryProfile: c.ozetProfili,
      effort: isEffort(c.efor) ? c.efor : 'normal',
      contextTokens: explicitNum(c, 'baglamSiniri'),
      maxSteps: explicitNum(c, 'maksAdim'),
      firstByteTimeoutSec: explicitNum(c, 'modelIlkYanitSn', true),
      idleTimeoutSec: explicitNum(c, 'modelDurmaSn', true),
      retryWindowSec: typeof c.yenidenDenemeSn === 'number' && c.yenidenDenemeSn >= 0 ? c.yenidenDenemeSn : 120,
      commandTimeoutSec: c.komutZamanAsimiSn,
      newFileEol: c.yeniDosyaSatirSonu === 'crlf' ? '\r\n' : '\n',
      sendReasoning: c.dusunmeyiGeriGonder,
      version: VERSION,
      tools: c.araclar && typeof c.araclar === 'object' ? c.araclar : {},
      bundledToolDirs: existsSync(BUNDLED_TOOLS) ? [BUNDLED_TOOLS] : [],
    };
  }

  private stateFile(): string {
    return path.join(this.dir, 'state.json');
  }

  private readState(): State {
    try {
      const s = JSON.parse(readFileSync(this.stateFile(), 'utf8')) as Partial<State>;
      return { recent: s.recent ?? [], sessions: s.sessions ?? {}, jobs: s.jobs ?? {} };
    } catch {
      return { recent: [], sessions: {}, jobs: {} };
    }
  }

  private update(fn: (s: State) => void): void {
    const s = this.readState();
    fn(s);
    writeAtomic(this.stateFile(), JSON.stringify(s, null, 1));
  }

  touchFolder(folder: string): void {
    this.update((s) => {
      const key = folder.toLowerCase();
      s.recent = [{ path: folder, lastUsed: new Date().toISOString() }, ...s.recent.filter((r) => r.path.toLowerCase() !== key)].slice(0, 20);
    });
  }

  forgetFolder(folder: string): void {
    this.update((s) => {
      s.recent = s.recent.filter((r) => r.path.toLowerCase() !== folder.toLowerCase());
    });
  }

  recentFolders(): RecentFolder[] {
    return this.readState()
      .recent.filter((r) => existsSync(r.path))
      .map((r) => ({ path: r.path, name: path.basename(r.path) || r.path, lastUsed: r.lastUsed }));
  }

  indexSession(id: string, root: string): void {
    this.update((s) => {
      s.sessions[id] = root;
      const ids = Object.keys(s.sessions).sort();
      for (const old of ids.slice(0, Math.max(0, ids.length - 500))) delete s.sessions[old];
    });
  }

  unindexSession(id: string): void {
    this.update((s) => {
      delete s.sessions[id];
    });
  }

  sessionRoot(id: string): string | null {
    return this.readState().sessions[id] ?? null;
  }

  sessionIndex(): Record<string, string> {
    return this.readState().sessions;
  }

  indexJob(id: string, root: string): void {
    this.update((s) => {
      s.jobs[id] = root;
      const ids = Object.keys(s.jobs).sort();
      for (const old of ids.slice(0, Math.max(0, ids.length - 200))) delete s.jobs[old];
    });
  }

  jobIndex(): Record<string, string> {
    return this.readState().jobs;
  }

  uiToken(): string {
    if (process.env.YONGA_UI_ANAHTAR) return process.env.YONGA_UI_ANAHTAR;
    const file = path.join(this.dir, 'ui-anahtar');
    if (existsSync(file)) {
      const t = readFileSync(file, 'utf8').trim();
      if (t.length >= 32) return t;
    }
    const t = randomBytes(24).toString('hex');
    writeFileSync(file, t);
    return t;
  }
}

/** Proje klasörü olarak uygun mu? Sorun varsa açıklama döner. */
export function projectFolderProblem(p: string): string | null {
  if (!path.isAbsolute(p)) return 'Klasör yolu mutlak olmalı (ör. C:\\Projeler\\motor-kontrol).';
  if (!existsSync(p)) return 'Klasör bulunamadı.';
  const parsed = path.parse(path.resolve(p));
  if (parsed.root === path.resolve(p)) return 'Sürücü kökü proje klasörü olarak seçilemez; bir proje klasörü seçin.';
  if (path.resolve(p).toLowerCase() === homedir().toLowerCase()) {
    return 'Kullanıcı klasörünün tamamı proje klasörü olarak seçilemez; bir proje klasörü seçin.';
  }
  return null;
}
