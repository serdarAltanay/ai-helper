// Model sunucularının Gateway'e kendiliğinden tanımlanması (parola sormadan).
//
// Model planı (sunucu\motor\plan.json) her değiştiğinde — ilk kurulum, modeller-kur, modeller-ekle, katman
// değişikliği — model sunucuları, profil zincirleri ve efor ayarları Gateway'e yazılmalı. Bunu denetleyici yapar:
// Gateway "hazır" olunca ve motorlar yeniden yüklenince planın imzasını Gateway veritabanındaki son tanımlanan
// planın imzasıyla karşılaştırır; farklıysa tanımlar. Böylece:
//   - hizmetsiz kurulumda (--hizmet-yok) da "yonga-sunucu.cmd" açılınca modeller kullanılabilir;
//   - modelsiz kurulup sonra model eklenince ayrıca "modelleri-tanimla" gerekmez;
//   - plan değişmedikçe yöneticinin elle yaptığı zincir/efor değişikliklerine dokunulmaz.
//
// Kimlik: Gateway veritabanına 127.0.0.1'e bağlı, kısa ömürlü bir yönetici oturumu yazılır (Yönetim API'si web'deki
// gibi kullanılır, denetim kaydına düşer). Veritabanına yazabilen zaten Gateway'in tüm verisine erişebilir; bu yeni
// bir yetki açmaz. Yazılamazsa (izin yok) parola ile "yonga-kurulum modelleri-tanimla" gerekir.
//
// Hizmetsiz kurulumda Gateway kurulum sırasında çalışmadığı için --parola-dosyasi ve --ag hemen uygulanamaz: parolanın
// yalnızca özeti (scrypt, Gateway'in biçimi) ve ağlar sunucu\bekleyen-saglama.json'a yazılır, denetleyici ilk açılışta uygular.
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Install } from './layout.ts';
import { readSavedPlan, type SavedPlan } from './paketler.ts';
import { provisionGateway } from './saglama.ts';
import { gatewaySettings, serverPaths } from './sunucu.ts';

type Log = (s: string) => void;

const sqlite = () => createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

/** Gateway settings tablosunda son tanımlanan planın imzası. */
export const PLAN_ANAHTARI = 'kurulum_saglanan_plan';
const PAROLA_ANAHTARI = 'admin_password_hash';
const BEKLEYEN = 'bekleyen-saglama.json';

/** Planın imzası; model yoksa sabit bir değer (eski kurulum sunucuları kapatılır, efor ayarları yazılır). */
export function planImzasi(plan: SavedPlan | null): string {
  return plan ? createHash('sha256').update(JSON.stringify(plan)).digest('hex') : 'model-yok';
}

function withDb<T>(dbFile: string, fn: (d: import('node:sqlite').DatabaseSync) => T): T | null {
  if (!existsSync(dbFile)) return null;
  try {
    const d = new (sqlite().DatabaseSync)(dbFile);
    try {
      d.exec('PRAGMA busy_timeout = 5000');
      return fn(d);
    } finally {
      d.close();
    }
  } catch {
    return null;
  }
}

function getSetting(d: import('node:sqlite').DatabaseSync, key: string): string | null {
  const r = d.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return r?.value ?? null;
}

function setSetting(d: import('node:sqlite').DatabaseSync, key: string, value: string): void {
  d.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Gateway veritabanında 127.0.0.1'e bağlı, 10 dakikalık yönetici oturumu; yazılamazsa null. */
export function yerelYoneticiOturumu(inst: Install): string | null {
  return withDb(gatewaySettings(inst).db, (d) => {
    const token = randomBytes(32).toString('base64url');
    d.prepare('INSERT INTO admin_sessions (token, ip, expires_at) VALUES (?, ?, ?)').run(token, '127.0.0.1', Date.now() + 10 * 60_000);
    return token;
  });
}

/** Son tanımlanan planın imzası (veritabanı yoksa ya da hiç tanımlanmadıysa null). */
export function saglananPlan(inst: Install): string | null {
  return withDb(gatewaySettings(inst).db, (d) => getSetting(d, PLAN_ANAHTARI));
}

export function saglananPlanYaz(inst: Install, imza: string): void {
  withDb(gatewaySettings(inst).db, (d) => setSetting(d, PLAN_ANAHTARI, imza));
}

/**
 * Unutulan yönetici parolası: Gateway veritabanına yeni parolanın özetini yazar, bütün yönetici oturumlarını kapatır ve
 * denetim kaydına işler. Yalnızca sunucunun kendisinde, veritabanına yazabilen biri yapabilir; o kişi Gateway'in bütün
 * verisine zaten erişebildiği için yeni bir yetki açmaz (yukarıdaki yerel oturumla aynı gerekçe). Gateway açıkken de
 * çalışır: parola her girişte veritabanından okunur. Veritabanı yoksa ya da yazılamazsa false.
 */
export function parolaSifirla(inst: Install, password: string): boolean {
  return (
    withDb(gatewaySettings(inst).db, (d) => {
      setSetting(d, PAROLA_ANAHTARI, parolaOzeti(password));
      d.prepare('DELETE FROM admin_sessions').run();
      d.prepare('INSERT INTO audit_log (ts, ip, action, detail) VALUES (?, ?, ?, ?)').run(
        new Date().toISOString(),
        '127.0.0.1',
        'yonetici.parola-sifirlandi',
        'yonga-kurulum parola-sifirla (sunucudan); tüm yönetici oturumları kapatıldı',
      );
      return true;
    }) ?? false
  );
}

/** Gateway'in parola özeti biçimi (apps/gateway/src/security.ts hashPassword ile aynı). */
export function parolaOzeti(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', 1 << 15, 8, 1, salt.toString('base64'), hash.toString('base64')].join('$');
}

interface Bekleyen {
  parolaOzeti?: string;
  aglar?: string[];
}

/** Hizmetsiz kurulum: parola (yalnızca özeti) ve izinli ağlar Gateway ilk açılınca uygulanır. */
export function bekleyenSaglamaYaz(inst: Install, o: { password?: string | null; networks?: string[] }): boolean {
  const b: Bekleyen = {};
  if (o.password) b.parolaOzeti = parolaOzeti(o.password);
  if (o.networks?.length) b.aglar = o.networks;
  if (!b.parolaOzeti && !b.aglar) return false;
  writeFileSync(path.join(serverPaths(inst).dir, BEKLEYEN), JSON.stringify(b, null, 1));
  return true;
}

function readBekleyen(inst: Install): Bekleyen | null {
  try {
    return JSON.parse(readFileSync(path.join(serverPaths(inst).dir, BEKLEYEN), 'utf8')) as Bekleyen;
  } catch {
    return null;
  }
}

export interface OtomatikSonuc {
  /** Model sunucuları bu çağrıda tanımlandı. */
  tanimlandi: boolean;
  uyarilar: string[];
}

/**
 * Denetleyiciden çağrılır (Gateway hazır olunca, motorlar yeniden yüklenince). Plan son tanımlanandan farklıysa ya da
 * bekleyen parola/ağ varsa Gateway'e yazar. `zorla`: imza aynı olsa da yeniden tanımlar (modelleri-tanimla).
 */
export async function otomatikSagla(inst: Install, o: { port: number; log: Log; zorla?: boolean }): Promise<OtomatikSonuc> {
  const db = gatewaySettings(inst).db;
  const plan = readSavedPlan(inst);
  const imza = planImzasi(plan);
  const bekleyen = readBekleyen(inst);
  if (bekleyen?.parolaOzeti) {
    const yazildi = withDb(db, (d) => {
      if (getSetting(d, PAROLA_ANAHTARI)) return false;
      setSetting(d, PAROLA_ANAHTARI, bekleyen.parolaOzeti!);
      return true;
    });
    if (yazildi) o.log('Yönetici parolası belirlendi (kurulumda verilen).');
  }
  const aglar = bekleyen?.aglar ?? [];
  if (!o.zorla && !aglar.length && saglananPlan(inst) === imza) return { tanimlandi: false, uyarilar: [] };
  const oturum = yerelYoneticiOturumu(inst);
  if (!oturum) throw new Error('Gateway veritabanına yazılamadı; model sunucuları için: yonga-kurulum modelleri-tanimla --parola-dosyasi <dosya>');
  const r = await provisionGateway({ url: `http://127.0.0.1:${o.port}`, oturum, plan, networks: aglar, log: o.log });
  saglananPlanYaz(inst, imza);
  if (bekleyen) rmSync(path.join(serverPaths(inst).dir, BEKLEYEN), { force: true });
  return { tanimlandi: true, uyarilar: r.uyarilar };
}
