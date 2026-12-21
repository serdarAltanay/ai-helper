// Sunucu (Gateway) kurulumu: denetleyici, sürüm geçişi, veritabanı yedeği, zamanlanmış görev.
//
//   <kök>\sunucu\
//     gateway.config.json   Gateway ayarları (port, veri klasörü…)
//     veri\                 yonga.db, documents\, yedekler\
//     gunluk\               gateway-YYYYMMDD.log, motor-<ad>-YYYYMMDD.log (yerel tarih, 30 gün)
//     motor\                motor.json (model motoru süreçleri), modeller.ini (llama-server ön ayarı)
//     denetleyici.json      denetleyicinin durumu (2 sn'de bir ve her değişiklikte yazılır)
//     komut                 denetleyiciye tek satırlık komut:
//                             bekle | basla | yeniden-baslat           yalnızca Gateway
//                             motor-yeniden-baslat [ad] | motor-durdur [ad] | motor-basla [ad]   (ad yoksa tümü)
//                             motorlar-yeniden-yukle                   motor.json'u yeniden oku
//                             kapat                                    her şeyi durdur, denetleyiciden çık
//
// Denetleyici önce model motorlarını (motor.ts), sonra Gateway'i alt süreç olarak çalıştırır; çökeni artan
// beklemeyle yeniden başlatır. Gateway her başlatışta "aktif" dosyasındaki sürümü kullanır. Böylece güncelleme
// denetleyiciyi durdurmadan yapılır: bekle → yedek → aktif sürümü değiştir → basla → "hazır" bekle; olmazsa eski
// sürüme ve yedeğe dönülür. Gateway'in beklemeye alınması motorlara dokunmaz (modeller yüklü kalır).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Install } from './layout.ts';
import { PackageError } from './manifest.ts';
import { cleanupOrphans, MOTOR_DOSYASI, Motorlar, type MotorDurumu } from './motor.ts';
import { systemSnapshot, type SistemDurumu } from './donanim.ts';
import {
  createTask,
  deleteTask,
  endTask,
  firewallAllow,
  firewallRemove,
  grantModify,
  isAdmin,
  killTree,
  pidAlive,
  runTask,
  TASK_NAME,
  taskExists,
  taskXml,
} from './win.ts';

type Log = (s: string) => void;

/** node:sqlite yalnızca gerektiğinde yüklenir (ajan komutu her açılışta deneysel özellik uyarısı görmesin). */
const sqlite = () => createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

/** Denetleyici durumunun ekranda gösterilen adı (durum dosyasındaki değerler ASCII kalır). */
export const DURUM_ETIKETI: Record<SupervisorState['durum'], string> = {
  baslatiliyor: 'başlatılıyor',
  calisiyor: 'çalışıyor',
  beklemede: 'beklemede',
  'yeniden-deneniyor': 'yeniden deneniyor',
  kapaniyor: 'kapanıyor',
};

export interface SupervisorState {
  pid: number;
  durum: 'baslatiliyor' | 'calisiyor' | 'beklemede' | 'yeniden-deneniyor' | 'kapaniyor';
  /** Alt süreçte çalışan (ya da en son başlatılan) Gateway sürümü. */
  surum: string | null;
  hazir: boolean;
  cocukPid: number | null;
  port: number | null;
  gorev: boolean;
  baslangic: string;
  yenidenBaslatma: number;
  sonHata: string | null;
  guncelleme: string;
  /** Model motoru süreçleri (motor.json); motor yoksa boş. */
  motorlar: MotorDurumu[];
  /** motor.json okunamadıysa nedeni (motorlar o zaman eski hâliyle kalır). */
  motorHatasi?: string | null;
  /** Model planının Gateway'e son tanımlanışı (yerel-saglama.ts): tanımlanan planın imzası ya da hata. */
  modelTanimi?: { imza: string | null; hata: string | null; zaman: string } | null;
  /** GPU/RAM/disk anlık görüntüsü (15 sn'de bir). */
  sistem?: SistemDurumu | null;
}

export interface ServerPaths {
  dir: string;
  config: string;
  state: string;
  command: string;
  logs: string;
  /** motor.json ve modeller.ini klasörü. */
  engines: string;
}

export function serverPaths(inst: Install): ServerPaths {
  const dir = inst.serverDir;
  return {
    dir,
    config: path.join(dir, 'gateway.config.json'),
    state: path.join(dir, 'denetleyici.json'),
    command: path.join(dir, 'komut'),
    logs: path.join(dir, 'gunluk'),
    engines: path.join(dir, 'motor'),
  };
}

export interface GatewaySettings {
  port: number;
  dataDir: string;
  backupDir: string;
  db: string;
}

/** gateway.config.json'u Gateway ile aynı kurallarla okur (göreli yollar sunucu klasörüne göre). */
export function gatewaySettings(inst: Install): GatewaySettings {
  const p = serverPaths(inst);
  let c: { port?: number; dataDir?: string; backupDir?: string } = {};
  try {
    c = JSON.parse(readFileSync(p.config, 'utf8'));
  } catch {
    /* varsayılanlar */
  }
  const dataDir = path.resolve(p.dir, c.dataDir ?? 'veri');
  const backupDir = c.backupDir ? path.resolve(p.dir, c.backupDir) : path.join(dataDir, 'yedekler');
  return { port: c.port ?? 8780, dataDir, backupDir, db: path.join(dataDir, 'yonga.db') };
}

/** host: 0.0.0.0 (sunucu, ağdan erişilir) ya da 127.0.0.1 (tek bilgisayar). */
export function prepareServerDir(inst: Install, opts: { port?: number; appName?: string; host?: string } = {}): { created: boolean } {
  const p = serverPaths(inst);
  mkdirSync(p.logs, { recursive: true });
  if (existsSync(p.config)) return { created: false };
  const cfg = {
    host: opts.host ?? '0.0.0.0',
    port: opts.port ?? 8780,
    dataDir: 'veri',
    appName: opts.appName ?? 'Yonga',
    healthIntervalSec: 30,
    // Büyük modelde uzun istemin işlenmesi dakikalar sürebilir; profil ayarı (derin: 1 sa) varsa o geçerli.
    upstreamTimeoutSec: 900,
    auditRetentionDays: 365,
    backupKeepDays: 14,
  };
  writeFileSync(p.config, JSON.stringify(cfg, null, 2) + '\n');
  return { created: true };
}

// ------------------------------------------------------------------ veritabanı

/** Çevrimiçi yedek (SQLite backup API). Yedek tek dosyadır (journal_mode=DELETE). Şema sürümünü döner. */
export async function backupDatabase(dbFile: string, dest: string): Promise<number> {
  mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.yaziliyor`;
  rmSync(tmp, { force: true });
  const { DatabaseSync, backup } = sqlite();
  const src = new DatabaseSync(dbFile);
  let version = 0;
  try {
    version = (src.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    await backup(src, tmp);
  } finally {
    src.close();
  }
  const d = new DatabaseSync(tmp);
  d.exec('PRAGMA journal_mode=DELETE');
  d.close();
  renameSync(tmp, dest);
  return version;
}

export function dbSchemaVersion(dbFile: string): number | null {
  if (!existsSync(dbFile)) return null;
  const d = new (sqlite().DatabaseSync)(dbFile, { readOnly: true });
  try {
    return (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  } finally {
    d.close();
  }
}

/** Yedeği geri yükler. Mevcut veritabanı silinmez; yonga.db.geri-yukleme-oncesi-<zaman> olarak saklanır. */
export function restoreDatabase(dbFile: string, backupFile: string): string {
  if (!existsSync(backupFile)) throw new PackageError(`Yedek bulunamadı: ${backupFile}`);
  const keep = `${dbFile}.geri-yukleme-oncesi-${stamp()}`;
  for (const s of ['', '-wal', '-shm']) if (existsSync(dbFile + s)) renameSync(dbFile + s, keep + s);
  copyFileSync(backupFile, dbFile);
  return keep;
}

export function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// ------------------------------------------------------------------ denetleyici durumu ve komutlar

export function readState(inst: Install): SupervisorState | null {
  try {
    const s = JSON.parse(readFileSync(serverPaths(inst).state, 'utf8')) as SupervisorState;
    s.motorlar ??= []; // motorsuz eski sürümün yazdığı dosya
    return s;
  } catch {
    return null;
  }
}

/** Denetleyici çalışıyor mu: süreç yaşıyor ve durum dosyası taze (15 sn). */
export function supervisorAlive(st: SupervisorState | null): st is SupervisorState {
  return !!st && pidAlive(st.pid) && Date.now() - Date.parse(st.guncelleme) < 15_000;
}

export type SupervisorCommand =
  | 'bekle'
  | 'basla'
  | 'yeniden-baslat'
  | 'kapat'
  | 'motorlar-yeniden-yukle'
  | `motor-${'yeniden-baslat' | 'durdur' | 'basla'}`
  | `motor-${'yeniden-baslat' | 'durdur' | 'basla'} ${string}`;

export function sendCommand(inst: Install, cmd: SupervisorCommand): void {
  const f = serverPaths(inst).command;
  writeFileSync(`${f}.tmp`, cmd);
  renameSync(`${f}.tmp`, f);
}

export async function waitState(inst: Install, pred: (s: SupervisorState) => boolean, timeoutMs: number): Promise<SupervisorState | null> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const s = readState(inst);
    if (s && pred(s)) return s;
    await sleep(300);
  }
  return null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Yeni sürümün Gateway'i veritabanını açıp (şema yükseltmesi dahil) dinlemeye geçmeden çıkar. */
export function selfTest(inst: Install, version: string): { ok: boolean; output: string } {
  const vd = inst.versionDir(version);
  const r = spawnSync(path.join(vd, 'node', path.basename(process.execPath)), ['--disable-warning=ExperimentalWarning', path.join(vd, 'app', 'baslat.mjs'), 'gateway', '--dene'], {
    cwd: serverPaths(inst).dir,
    env: { ...process.env, YONGA_CONFIG: serverPaths(inst).config },
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
  });
  return { ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}

/** En son günlük dosyasının son satırları. kaynak: 'gateway' ya da motor adı. */
export function lastLogLines(inst: Install, n = 15, kaynak = 'gateway'): string {
  const dir = serverPaths(inst).logs;
  if (!existsSync(dir)) return '';
  const prefix = kaynak === 'gateway' ? 'gateway-' : `motor-${kaynak}-`;
  const files = readdirSync(dir).filter((f) => f.startsWith(prefix) && /-\d{8}\.log$/.test(f)).sort();
  const last = files.at(-1);
  if (!last) return '';
  return readFileSync(path.join(dir, last), 'utf8').trimEnd().split(/\r?\n/).slice(-n).join('\n');
}

/**
 * Sunucuda etkin sürümü değiştirir (güncelleme ve geri alma). Önce veritabanı yedeklenir; yeni sürüm
 * başlamazsa yedek geri yüklenir ve eski sürüme dönülür.
 */
export async function switchServer(
  inst: Install,
  from: string,
  to: string,
  o: { restoreFrom?: string | null; reason: string; log: Log },
): Promise<{ backup: string | null; dbBefore: number | null }> {
  const { log } = o;
  const gs = gatewaySettings(inst);
  const st = readState(inst);
  const running = supervisorAlive(st);

  if (running) {
    log('Gateway durduruluyor (denetleyici beklemeye alınıyor)…');
    sendCommand(inst, 'bekle');
    if (!(await waitState(inst, (s) => s.durum === 'beklemede', 30_000))) {
      throw new PackageError('Denetleyici 30 sn içinde beklemeye geçmedi; hiçbir şey değiştirilmedi.');
    }
  }

  let backupFile: string | null = null;
  let dbBefore: number | null = null;
  if (existsSync(gs.db)) {
    backupFile = path.join(gs.backupDir, `${o.reason}-${from}-${stamp()}.db`);
    log(`Veritabanı yedekleniyor: ${backupFile}`);
    dbBefore = await backupDatabase(gs.db, backupFile);
  }
  if (o.restoreFrom) {
    const kept = restoreDatabase(gs.db, o.restoreFrom);
    log(`Veritabanı geri yüklendi: ${o.restoreFrom}  (önceki hâli: ${kept})`);
  }

  inst.setActive(to);
  let ok: boolean;
  let detail = '';
  if (running) {
    log(`${to} başlatılıyor…`);
    const restartsBefore = readState(inst)?.yenidenBaslatma ?? 0;
    sendCommand(inst, 'basla');
    // Hazır olana kadar bekle; yeni sürüm üst üste iki kez çökerse beklemeden vazgeç.
    const s = await waitState(
      inst,
      (s) => (s.durum === 'calisiyor' && s.hazir && s.surum === to) || (s.surum === to && s.yenidenBaslatma - restartsBefore >= 2),
      90_000,
    );
    ok = !!s && s.hazir && s.surum === to;
    if (!ok) detail = lastLogLines(inst);
  } else {
    log(`${to} deneniyor (Gateway çalışmıyor; veritabanı açılıp şema denetleniyor)…`);
    const t = selfTest(inst, to);
    ok = t.ok;
    detail = t.output.split(/\r?\n/).slice(-15).join('\n');
  }
  if (ok) return { backup: backupFile, dbBefore };

  log(`${to} başlatılamadı. Önceki duruma dönülüyor…`);
  if (detail) log(detail.replace(/^/gm, '  | '));
  if (running) {
    sendCommand(inst, 'bekle');
    await waitState(inst, (s) => s.durum === 'beklemede', 30_000);
  }
  if (backupFile && (o.restoreFrom || dbSchemaVersion(gs.db) !== dbBefore)) restoreDatabase(gs.db, backupFile);
  inst.setActive(from);
  if (running) {
    sendCommand(inst, 'basla');
    const back = await waitState(inst, (s) => s.durum === 'calisiyor' && s.hazir && s.surum === from, 90_000);
    log(back ? `${from} yeniden çalışıyor.` : `UYARI: ${from} de başlatılamadı. Günlük: ${serverPaths(inst).logs}`);
  }
  throw new PackageError(`${to} sürümüne geçilemedi; ${from} sürümünde kalındı.`);
}

// ------------------------------------------------------------------ denetleyici

const RESTART_DELAYS = [1, 2, 5, 10, 30, 60];

export async function runSupervisor(inst: Install, o: { task: boolean }): Promise<number> {
  const p = serverPaths(inst);
  mkdirSync(p.logs, { recursive: true });
  const prev = readState(inst);
  if (supervisorAlive(prev) && prev.pid !== process.pid) {
    console.error(`Denetleyici zaten çalışıyor (pid ${prev.pid}).`);
    return 1;
  }
  rmSync(p.command, { force: true });
  const echo = !o.task;

  const state: SupervisorState = {
    pid: process.pid,
    durum: 'baslatiliyor',
    surum: null,
    hazir: false,
    cocukPid: null,
    port: null,
    gorev: o.task,
    baslangic: new Date().toISOString(),
    yenidenBaslatma: 0,
    sonHata: null,
    guncelleme: new Date().toISOString(),
    motorlar: [],
    motorHatasi: null,
  };
  let engines: Motorlar | undefined;
  const save = () => {
    state.guncelleme = new Date().toISOString();
    state.motorlar = engines?.durumlar() ?? [];
    try {
      writeFileSync(`${p.state}.tmp`, JSON.stringify(state, null, 1));
      renameSync(`${p.state}.tmp`, p.state);
    } catch {
      /* bir sonraki turda */
    }
  };

  const appendLog = (name: string, text: string) => {
    const file = path.join(p.logs, `${name}-${stamp().slice(0, 8)}.log`);
    try {
      // Yeni dosyaya UTF-8 BOM: Windows PowerShell 5.1 (Get-Content) ve eski Not Defteri Türkçe harfleri doğru okusun.
      if (!existsSync(file)) appendFileSync(file, '﻿');
      appendFileSync(file, text.endsWith('\n') ? text : text + '\n');
    } catch {
      /* disk dolu vb. — çalışmayı durdurma */
    }
  };
  const logLine = (text: string) => {
    appendLog('gateway', text);
    if (echo) process.stdout.write(text.endsWith('\n') ? text : text + '\n');
  };
  const note = (msg: string) => logLine(`[denetleyici ${new Date().toISOString()}] ${msg}`);
  pruneLogs(p.logs, 30);

  // Model motorları. Ham çıktıları (yükleme sırasında yüzlerce satır) yalnızca kendi günlüklerine yazılır.
  cleanupOrphans(prev?.motorlar, note);
  engines = new Motorlar(path.join(p.engines, MOTOR_DOSYASI), {
    log: (ad, text) => appendLog(`motor-${ad}`, text),
    note,
    onChange: save,
    vars: () => ({
      kurulum: inst.root,
      sunucu: p.dir,
      motor: inst.engineDir() ?? path.join(inst.engineRoot, '(motor kurulu değil)'),
      modeller: inst.modelsDir,
    }),
  });
  const allEngines = engines;
  // Denetleyici beklenmedik bir hatayla çıkarsa motorlar artakalmasın (Gateway IPC kopunca kendisi kapanır).
  process.on('exit', () => {
    for (const m of allEngines.durumlar()) if (m.pid) killTree(m.pid);
  });
  // Model planı değiştiyse model sunucuları Gateway'e kendiliğinden tanımlanır (Gateway hazır olunca, motorlar yeniden
  // yüklenince). Aynı anda bir tane; sürerken yeni istek gelirse bitince bir kez daha.
  let saglaniyor = false;
  let saglaTekrar = false;
  const sagla = async (): Promise<void> => {
    if (saglaniyor) {
      saglaTekrar = true;
      return;
    }
    saglaniyor = true;
    try {
      do {
        saglaTekrar = false;
        if (!state.hazir || !state.port) return;
        const { otomatikSagla, planImzasi } = await import('./yerel-saglama.ts');
        const { readSavedPlan } = await import('./paketler.ts');
        const imza = planImzasi(readSavedPlan(inst));
        try {
          const r = await otomatikSagla(inst, { port: state.port, log: (s) => note(`model tanımı: ${s}`) });
          for (const u of r.uyarilar) note(`model tanımı uyarısı: ${u}`);
          state.modelTanimi = { imza, hata: null, zaman: new Date().toISOString() };
        } catch (err) {
          const hata = (err as Error).message;
          note(`model sunucuları Gateway'e tanımlanamadı: ${hata}`);
          state.modelTanimi = { imza: null, hata, zaman: new Date().toISOString() };
        }
        save();
      } while (saglaTekrar);
    } finally {
      saglaniyor = false;
    }
  };

  const loadEngines = async () => {
    try {
      const r = await allEngines.yukle();
      state.motorHatasi = null;
      const parts = [
        r.eklenen.length ? `başlatılan: ${r.eklenen.join(', ')}` : '',
        r.degisen.length ? `değişen: ${r.degisen.join(', ')}` : '',
        r.cikarilan.length ? `çıkarılan: ${r.cikarilan.join(', ')}` : '',
      ].filter(Boolean);
      if (parts.length) note(`motorlar: ${parts.join('; ')}`);
    } catch (err) {
      state.motorHatasi = (err as Error).message;
    }
    save();
    // Görsel üretimini Gateway motor klasöründen çalıştırır (YONGA_MOTOR_DIR): motor güncellendiyse Gateway yeniden başlar
    if (child && wanted && gatewayMotorDir !== (inst.engineDir() ?? '')) {
      note('motor klasörü değişti: Gateway yeniden başlatılıyor (görsel üretimi yeni motoru kullansın)');
      await stop();
      wanted = true;
      restarts = 0;
      start();
    }
  };

  // Model dosyaları sonradan silinir (ya da eksik model eklenirse) motor planı yenilenir: dosyası olmayan model motoru
  // çöktürmez (o rol plandan çıkar, efor zincirleri eldeki modellere düşer), gelen model kullanılmaya başlar.
  let planDenetleniyor = false;
  let sonPlanHatasi = '';
  const planDenetle = async (neden: string): Promise<void> => {
    if (planDenetleniyor) return;
    planDenetleniyor = true;
    try {
      const { planFarki, regeneratePlan } = await import('./sunucu-kur.ts');
      const { readSavedPlan } = await import('./paketler.ts');
      const fark = planFarki(inst);
      if (!fark?.length) return;
      note(`model dosyaları değişti (${neden}): ${fark.join('; ')} — motor planı yenileniyor`);
      regeneratePlan(inst, readSavedPlan(inst)?.katman ?? null, (s) => note(`plan: ${s.trim()}`));
      sonPlanHatasi = '';
      await loadEngines();
      void sagla();
    } catch (err) {
      const hata = (err as Error).message;
      if (hata !== sonPlanHatasi) note(`model dosyaları denetlenemedi: ${hata}`);
      sonPlanHatasi = hata;
    } finally {
      planDenetleniyor = false;
    }
  };

  let child: ChildProcess | null = null;
  let wanted = true;
  let restarts = 0;
  /** Çalışan Gateway'e verilen motor klasörü */
  let gatewayMotorDir = '';
  let startedAt = 0;
  let restartTimer: NodeJS.Timeout | null = null;

  const start = () => {
    restartTimer = null;
    if (child || !wanted) return;
    let v: string;
    try {
      v = inst.active();
    } catch (err) {
      state.sonHata = (err as Error).message;
      note(`etkin sürüm okunamadı: ${state.sonHata}`);
      return schedule();
    }
    const vd = inst.versionDir(v);
    const nodeExe = path.join(vd, 'node', path.basename(process.execPath));
    note(`Gateway ${v} başlatılıyor`);
    gatewayMotorDir = inst.engineDir() ?? '';
    const c = spawn(nodeExe, ['--disable-warning=ExperimentalWarning', path.join(vd, 'app', 'baslat.mjs'), 'gateway'], {
      cwd: p.dir,
      // YONGA_MOTOR_DIR: görsel üretimi planındaki ${motor} (motor\<sürüm>\gorsel\sd-cli.exe)
      env: { ...process.env, YONGA_CONFIG: p.config, ...(gatewayMotorDir ? { YONGA_MOTOR_DIR: gatewayMotorDir } : {}) },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    child = c;
    startedAt = Date.now();
    Object.assign(state, { durum: 'baslatiliyor', surum: v, hazir: false, cocukPid: c.pid ?? null });
    save();
    c.stdout?.on('data', (d: Buffer) => logLine(d.toString()));
    c.stderr?.on('data', (d: Buffer) => logLine(d.toString()));
    c.on('message', (m: { olay?: string; port?: number }) => {
      if (m?.olay === 'hazir') {
        Object.assign(state, { durum: 'calisiyor', hazir: true, port: m.port ?? null, sonHata: null });
        save();
        void sagla();
      }
    });
    c.on('error', (err) => {
      state.sonHata = err.message;
      note(`başlatılamadı: ${err.message}`);
      if (child === c && !c.pid) {
        child = null;
        if (wanted) schedule();
      }
    });
    c.on('exit', (code, signal) => {
      if (child !== c) return;
      child = null;
      state.cocukPid = null;
      state.hazir = false;
      if (Date.now() - startedAt > 5 * 60_000) restarts = 0;
      if (wanted) {
        state.sonHata = `Gateway beklenmedik şekilde kapandı (kod ${code ?? signal})`;
        note(state.sonHata);
        schedule();
      } else {
        state.durum = 'beklemede';
        note('Gateway durduruldu');
      }
      save();
    });
  };

  const schedule = () => {
    const delay = RESTART_DELAYS[Math.min(restarts, RESTART_DELAYS.length - 1)]!;
    restarts++;
    state.yenidenBaslatma++;
    state.durum = 'yeniden-deneniyor';
    note(`${delay} sn sonra yeniden başlatılacak`);
    save();
    restartTimer = setTimeout(start, delay * 1000);
  };

  const stop = async () => {
    wanted = false;
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = null;
    const c = child;
    if (!c) {
      state.durum = 'beklemede';
      save();
      return;
    }
    const exited = new Promise<void>((r) => c.once('exit', () => r()));
    try {
      c.send({ komut: 'kapat' });
    } catch {
      c.kill();
    }
    const t = setTimeout(() => {
      note('Gateway 15 sn içinde kapanmadı; sonlandırılıyor');
      c.kill();
    }, 15_000);
    await exited;
    clearTimeout(t);
  };

  let shuttingDown = false;
  const shutdown = async (why: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    note(`kapanıyor (${why})`);
    state.durum = 'kapaniyor';
    save();
    await stop();
    await allEngines.durdur();
    rmSync(p.state, { force: true });
    process.exit(0);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) process.on(sig, () => void shutdown(sig));

  // Komut dosyası
  let busy = false;
  setInterval(async () => {
    if (busy || !existsSync(p.command)) return;
    busy = true;
    try {
      const line = readFileSync(p.command, 'utf8').trim();
      unlinkSync(p.command);
      const [cmd, arg] = line.split(/\s+/);
      note(`komut: ${line}`);
      if (cmd === 'bekle') await stop();
      else if (cmd === 'basla') {
        wanted = true;
        restarts = 0;
        start();
      } else if (cmd === 'yeniden-baslat') {
        await stop();
        wanted = true;
        restarts = 0;
        start();
      } else if (cmd === 'motor-yeniden-baslat') await allEngines.yenidenBaslat(arg);
      else if (cmd === 'motor-durdur') await allEngines.durdur(arg);
      else if (cmd === 'motor-basla') allEngines.basla(arg);
      else if (cmd === 'motorlar-yeniden-yukle') {
        await loadEngines();
        void sagla();
      }
      else if (cmd === 'kapat') await shutdown('komut');
      else note(`bilinmeyen komut: ${line}`);
    } catch (err) {
      note(`komut işlenemedi: ${(err as Error).message}`);
    } finally {
      busy = false;
    }
  }, 500);
  setInterval(save, 2000);
  const snapshot = async () => {
    try {
      state.sistem = await systemSnapshot(p.dir);
    } catch {
      /* bir sonraki turda */
    }
  };
  void snapshot();
  setInterval(() => void snapshot(), 15_000);
  setInterval(() => pruneLogs(p.logs, 30), 86_400_000).unref();

  note(`denetleyici başladı (pid ${process.pid}${o.task ? ', zamanlanmış görev' : ', ön planda — kapatmak için Ctrl+C'})`);
  await planDenetle('başlangıç');
  await loadEngines();
  setInterval(() => void planDenetle('düzenli denetim'), 60_000);
  if (echo && allEngines.adlar().length) note(`motor günlükleri: ${path.join(p.logs, 'motor-<ad>-*.log')}`);
  start();
  await new Promise<never>(() => {});
  return 0;
}

function pruneLogs(dir: string, days: number): void {
  const limit = Date.now() - days * 86_400_000;
  try {
    for (const f of readdirSync(dir)) {
      const file = path.join(dir, f);
      if (f.endsWith('.log') && statSync(file).mtimeMs < limit) rmSync(file, { force: true });
    }
  } catch {
    /* önemli değil */
  }
}

// ------------------------------------------------------------------ motor komutları (yonga-kurulum motor …)

const MOTOR_DURUM: Record<MotorDurumu['durum'], string> = {
  calisiyor: 'çalışıyor',
  baslatiliyor: 'başlatılıyor',
  durdu: 'durdu',
  hata: 'hata (yeniden denenecek)',
};

export function engineStatusLines(st: SupervisorState): string[] {
  const lines: string[] = [];
  if (st.motorHatasi) lines.push(`motor.json okunamadı: ${st.motorHatasi}`);
  if (!st.motorlar.length) return [...lines, 'Motor tanımlı değil (sunucu\\motor\\motor.json yok).'];
  for (const m of st.motorlar) {
    const since = m.baslama && m.durum !== 'durdu' ? `, ${Math.round((Date.now() - Date.parse(m.baslama)) / 60_000)} dk önce başladı` : '';
    lines.push(`${m.ad.padEnd(10)} ${MOTOR_DURUM[m.durum]} — port ${m.port}${m.router ? ' (router)' : ''}${m.pid ? `, pid ${m.pid}` : ''}${since}`);
    if (m.yenidenBaslatma) lines.push(`${''.padEnd(10)} ${m.yenidenBaslatma} kez yeniden başlatıldı; son hata: ${m.sonHata ?? '-'}`);
    else if (m.sonHata) lines.push(`${''.padEnd(10)} son hata: ${m.sonHata}`);
  }
  return lines;
}

/** yonga-kurulum motor [durum | yeniden-baslat [ad] | durdur [ad] | basla [ad] | yeniden-yukle | gunluk <ad>] */
export async function engineCommand(inst: Install, args: string[], log: Log): Promise<number> {
  const [sub = 'durum', ad] = args;
  if (sub === 'gunluk') {
    if (!ad) throw new PackageError('Motor adı verin: yonga-kurulum motor gunluk <ad>');
    log(lastLogLines(inst, 40, ad) || `Günlük yok: ${serverPaths(inst).logs}\\motor-${ad}-*.log`);
    return 0;
  }
  const st = readState(inst);
  if (!supervisorAlive(st)) {
    if (sub !== 'durum') throw new PackageError('Denetleyici çalışmıyor. Başlatmak için: yonga-kurulum hizmet-baslat');
    log('Denetleyici çalışmıyor.');
    return 1;
  }
  const targets = (s: SupervisorState) => s.motorlar.filter((m) => !ad || m.ad === ad);
  if (sub === 'durum') {
    for (const l of engineStatusLines(st)) log(l);
    return 0;
  }
  if (ad && !st.motorlar.some((m) => m.ad === ad)) {
    throw new PackageError(`"${ad}" adlı motor yok (motorlar: ${st.motorlar.map((m) => m.ad).join(', ') || 'yok'}).`);
  }
  const before = new Map(st.motorlar.map((m) => [m.ad, m.pid]));
  const cmdFor = (c: 'yeniden-baslat' | 'durdur' | 'basla'): SupervisorCommand => (ad ? `motor-${c} ${ad}` : `motor-${c}`);
  let done: (s: SupervisorState) => boolean;
  if (sub === 'yeniden-baslat') {
    sendCommand(inst, cmdFor('yeniden-baslat'));
    done = (s) => targets(s).every((m) => m.durum !== 'durdu' && m.pid !== before.get(m.ad));
  } else if (sub === 'durdur') {
    sendCommand(inst, cmdFor('durdur'));
    done = (s) => targets(s).every((m) => m.durum === 'durdu');
  } else if (sub === 'basla') {
    sendCommand(inst, cmdFor('basla'));
    done = (s) => targets(s).every((m) => m.durum !== 'durdu');
  } else if (sub === 'yeniden-yukle') {
    sendCommand(inst, 'motorlar-yeniden-yukle');
    const cmdFile = serverPaths(inst).command;
    done = () => !existsSync(cmdFile);
  } else {
    throw new PackageError(`Bilinmeyen motor komutu: ${sub}  (durum | yeniden-baslat | durdur | basla | yeniden-yukle | gunluk)`);
  }
  const s = await waitState(inst, done, 30_000);
  if (!s) throw new PackageError('Denetleyici komutu 30 sn içinde uygulamadı. Günlük: yonga-kurulum durum');
  if (sub === 'yeniden-yukle') await sleep(1500); // yeni durumların yazılması
  for (const l of engineStatusLines(readState(inst) ?? s)) log(l);
  if (sub !== 'durdur') log('Büyük modellerin yüklenmesi birkaç dakika sürebilir; "çalışıyor" görünene kadar: yonga-kurulum motor durum');
  return 0;
}

// ------------------------------------------------------------------ zamanlanmış görev

export type ServiceAccount = 'ag-hizmeti' | 'sistem';
export const SIDS: Record<ServiceAccount, string> = { 'ag-hizmeti': 'S-1-5-20', sistem: 'S-1-5-18' };

export async function installService(inst: Install, account: ServiceAccount, log: Log, o: { firewall?: boolean } = {}): Promise<void> {
  if (process.platform !== 'win32') throw new PackageError('Zamanlanmış görev yalnızca Windows içindir; Linux için docs/KURULUM.md içindeki systemd örneğine bakın.');
  if (!isAdmin()) throw new PackageError('Görev kurmak için komut istemini "Yönetici olarak çalıştır" ile açın.');
  const st = readState(inst);
  if (supervisorAlive(st) && !st.gorev) throw new PackageError(`Gateway şu an ön planda çalışıyor (pid ${st.pid}). Önce o pencerede Ctrl+C ile kapatın.`);
  const gs = gatewaySettings(inst);
  const p = serverPaths(inst);

  if (account === 'ag-hizmeti') {
    mkdirSync(gs.dataDir, { recursive: true });
    const r = grantModify(p.dir, SIDS[account]);
    if (!r.ok) throw new PackageError(`Klasör izni verilemedi (icacls): ${r.out}`);
    log(`İzin verildi: NETWORK SERVICE → ${p.dir}`);
    if (!gs.dataDir.startsWith(p.dir)) {
      const r2 = grantModify(gs.dataDir, SIDS[account]);
      if (!r2.ok) throw new PackageError(`Veri klasörüne izin verilemedi: ${r2.out}`);
    }
  }
  if (o.firewall !== false) {
    const fw = firewallAllow(gs.port);
    log(fw.ok ? `Güvenlik duvarı: TCP ${gs.port} gelen bağlantılara açıldı.` : `UYARI: güvenlik duvarı kuralı eklenemedi: ${fw.out}`);
  }

  const xml = taskXml({
    command: path.join(inst.root, 'yonga-sunucu.cmd'),
    args: '--gorev',
    workdir: p.dir,
    userSid: SIDS[account],
    description: `Yonga Gateway — denetleyici (kurulum: ${inst.root}). Durdurmak için: yonga-kurulum hizmet-durdur`,
  });
  const c = createTask(xml);
  if (!c.ok) throw new PackageError(`Görev oluşturulamadı: ${c.out}`);
  log(`Zamanlanmış görev oluşturuldu: "${TASK_NAME}" (açılışta, ${account === 'ag-hizmeti' ? 'NETWORK SERVICE' : 'SYSTEM'} hesabıyla)`);
  const r = runTask();
  if (!r.ok) throw new PackageError(`Görev başlatılamadı: ${r.out}`);
  const s = await waitState(inst, (s) => s.durum === 'calisiyor' && s.hazir, 60_000);
  if (!s) throw new PackageError(`Gateway 60 sn içinde hazır olmadı. Günlük: ${p.logs}\n${lastLogLines(inst)}`);
  log(`Gateway çalışıyor: sürüm ${s.surum}, port ${s.port ?? gs.port}`);
}

export async function stopSupervisor(inst: Install, log: Log): Promise<void> {
  const st = readState(inst);
  if (!supervisorAlive(st)) {
    log('Denetleyici çalışmıyor.');
    return;
  }
  sendCommand(inst, 'kapat');
  const end = Date.now() + 30_000;
  while (Date.now() < end && pidAlive(st.pid)) await sleep(300);
  if (pidAlive(st.pid)) {
    if (st.gorev) endTask();
    throw new PackageError(`Denetleyici kapanmadı (pid ${st.pid}).`);
  }
  log('Gateway ve denetleyici durduruldu.');
}

export async function uninstallService(inst: Install, log: Log): Promise<void> {
  if (!isAdmin()) throw new PackageError('Görevi kaldırmak için komut istemini "Yönetici olarak çalıştır" ile açın.');
  await stopSupervisor(inst, log).catch((err: Error) => log(`UYARI: ${err.message}`));
  if (taskExists()) {
    const d = deleteTask();
    log(d.ok ? `Görev silindi: "${TASK_NAME}"` : `UYARI: görev silinemedi: ${d.out}`);
  }
  firewallRemove();
  log('Güvenlik duvarı kuralı kaldırıldı.');
}

export async function startService(inst: Install, log: Log): Promise<void> {
  if (supervisorAlive(readState(inst))) {
    log('Zaten çalışıyor.');
    return;
  }
  if (!taskExists()) throw new PackageError('Görev kurulu değil. Ön planda çalıştırmak için: yonga-sunucu.cmd  — görev kurmak için: yonga-kurulum hizmet-kur');
  const r = runTask();
  if (!r.ok) throw new PackageError(`Görev başlatılamadı: ${r.out}`);
  const s = await waitState(inst, (s) => s.durum === 'calisiyor' && s.hazir, 60_000);
  if (!s) throw new PackageError(`Gateway 60 sn içinde hazır olmadı.\n${lastLogLines(inst)}`);
  log(`Gateway çalışıyor: sürüm ${s.surum}`);
}
