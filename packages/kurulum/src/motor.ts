// Model motorları (llama-server): denetleyicinin Gateway'in yanında çalıştırdığı süreçler.
//
//   <kök>\sunucu\motor\
//     motor.json      hangi süreçler çalışacak (kurulum katalogdan yazar; elle de düzenlenebilir)
//     modeller.ini    llama-server router ön ayarı (kurulum üretir)
//   <kök>\sunucu\gunluk\motor-<ad>-YYYYMMDD.log
//
// Her motor: başlat → sağlık ucu 200 dönene kadar "baslatiliyor" → "calisiyor". Süreç kapanırsa artan beklemeyle
// yeniden başlatılır (beklerken "hata"). Başlatma süresi içinde hazır olmazsa ya da hazır olduktan sonra art arda
// hiç yanıt vermezse (takılma) sonlandırılıp yeniden başlatılır. Sağlık ucu herhangi bir HTTP yanıtı verdiği
// sürece (503 "model yükleniyor" dahil) süreç takılmış sayılmaz: uzun bir üretim sırasında da HTTP iş parçacığı
// yanıt verir.
//
// motor.json örneği:
//   { "bicim": 1, "motorlar": [
//     { "ad": "router", "exe": "{motor}\\llama-server.exe", "port": 8800, "router": true,
//       "args": ["--models-preset", "{sunucu}\\motor\\modeller.ini", "--host", "127.0.0.1", "--port", "8800"] } ] }
// Yer tutucular: {kurulum} {sunucu} {motor} (etkin motor klasörü) {modeller}
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { PackageError } from './manifest.ts';
import { isWindows, killTree, pidAlive, processImage } from './win.ts';

export const MOTOR_DOSYASI = 'motor.json';

export interface MotorTanimi {
  /** Küçük harf, rakam, tire (günlük dosyası adında ve komutlarda kullanılır). */
  ad: string;
  exe: string;
  args: string[];
  /** Motorun dinlediği yerel port (sağlık denetimi buna yapılır). */
  port: number;
  /** llama-server router kipi (birden çok modeli isteğe göre yükler). */
  router: boolean;
  /** Sağlık ucu; varsayılan /health. */
  saglik: string;
  etkin: boolean;
  /** Bu süre içinde hazır olmazsa yeniden başlatılır (büyük model yavaş diskten dakikalarca yüklenebilir). */
  baslatmaSuresiSn: number;
  cwd?: string;
  ortam?: Record<string, string>;
}

export type MotorDurumKodu = 'calisiyor' | 'baslatiliyor' | 'durdu' | 'hata';

/** denetleyici.json → motorlar[] (Gateway'in Sunucu sekmesi okur). */
export interface MotorDurumu {
  ad: string;
  pid: number | null;
  durum: MotorDurumKodu;
  port: number;
  router: boolean;
  yenidenBaslatma: number;
  sonHata: string | null;
  /** Son başlatma zamanı (ISO). */
  baslama: string | null;
  /** Çalıştırılabilir dosyanın adı; denetleyici çökerse kalan süreci tanıyıp sonlandırmak için. */
  exe: string;
}

const AD = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** motor.json içeriğini doğrular, varsayılanları doldurur. Hatalı dosya PackageError ile reddedilir. */
export function parseMotorDosyasi(text: string, kaynak = MOTOR_DOSYASI): MotorTanimi[] {
  let j: unknown;
  try {
    j = JSON.parse(text.replace(/^﻿/, ''));
  } catch (err) {
    throw new PackageError(`${kaynak} okunamadı: ${(err as Error).message}`);
  }
  const o = j as { bicim?: unknown; motorlar?: unknown };
  if (!o || typeof o !== 'object' || o.bicim !== 1 || !Array.isArray(o.motorlar)) {
    throw new PackageError(`${kaynak}: "bicim": 1 ve "motorlar" dizisi gerekli.`);
  }
  const names = new Set<string>();
  const ports = new Map<number, string>();
  return o.motorlar.map((raw, i) => {
    const m = (raw ?? {}) as Record<string, unknown>;
    const yer = `${kaynak} motorlar[${i}]`;
    const bad = (msg: string) => new PackageError(`${yer}: ${msg}`);
    if (typeof m.ad !== 'string' || !AD.test(m.ad)) throw bad('"ad" küçük harf, rakam ve tireden oluşmalı (en çok 32).');
    if (names.has(m.ad)) throw bad(`"${m.ad}" adı iki kez kullanılmış.`);
    names.add(m.ad);
    if (typeof m.exe !== 'string' || !m.exe) throw bad('"exe" gerekli.');
    if (!Array.isArray(m.args) || m.args.some((a) => typeof a !== 'string')) throw bad('"args" metin dizisi olmalı.');
    if (!Number.isInteger(m.port) || (m.port as number) < 1 || (m.port as number) > 65535) throw bad('"port" 1–65535 arası tam sayı olmalı.');
    if (m.saglik !== undefined && (typeof m.saglik !== 'string' || !m.saglik.startsWith('/'))) throw bad('"saglik" "/" ile başlamalı.');
    if (m.cwd !== undefined && typeof m.cwd !== 'string') throw bad('"cwd" metin olmalı.');
    if (
      m.ortam !== undefined &&
      (typeof m.ortam !== 'object' || m.ortam === null || Array.isArray(m.ortam) || Object.values(m.ortam).some((v) => typeof v !== 'string'))
    ) {
      throw bad('"ortam" metin değerli nesne olmalı.');
    }
    if (m.baslatmaSuresiSn !== undefined && !(typeof m.baslatmaSuresiSn === 'number' && m.baslatmaSuresiSn > 0)) {
      throw bad('"baslatmaSuresiSn" pozitif sayı olmalı.');
    }
    const t: MotorTanimi = {
      ad: m.ad,
      exe: m.exe,
      args: m.args as string[],
      port: m.port as number,
      router: m.router === true,
      saglik: (m.saglik as string | undefined) ?? '/health',
      etkin: m.etkin !== false,
      baslatmaSuresiSn: (m.baslatmaSuresiSn as number | undefined) ?? 900,
      ...(m.cwd !== undefined ? { cwd: m.cwd as string } : {}),
      ...(m.ortam !== undefined ? { ortam: m.ortam as Record<string, string> } : {}),
    };
    if (t.etkin) {
      const other = ports.get(t.port);
      if (other) throw bad(`port ${t.port} "${other}" motoruyla çakışıyor.`);
      ports.set(t.port, t.ad);
    }
    return t;
  });
}

/** motor.json yoksa boş liste (motorsuz sunucu: model sunucuları başka makinede). */
export function readMotorDosyasi(file: string): MotorTanimi[] {
  if (!existsSync(file)) return [];
  return parseMotorDosyasi(readFileSync(file, 'utf8'), file);
}

/** {ad} yer tutucularını açar; bilinmeyenler olduğu gibi kalır (ör. JSON içeren argümanlar bozulmasın). */
export function expandVars(s: string, vars: Record<string, string>): string {
  return s.replace(/\{([a-z]+)\}/g, (all, k: string) => vars[k] ?? all);
}

export type Saglik = 'hazir' | 'yanit' | 'yok';

/** GET http://127.0.0.1:<port><yol>: 200 → hazir, başka HTTP yanıtı → yanit, bağlantı yok/zaman aşımı → yok. */
export function checkHealth(port: number, p: string, timeoutMs: number): Promise<Saglik> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (s: Saglik) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(s);
    };
    const req = http.get({ host: '127.0.0.1', port, path: p, agent: false }, (res) => {
      res.resume();
      finish(res.statusCode === 200 ? 'hazir' : 'yanit');
    });
    req.on('error', () => finish('yok'));
    const timer = setTimeout(() => {
      req.destroy();
      finish('yok');
    }, timeoutMs);
  });
}

export const RESTART_DELAYS = [1, 2, 5, 10, 30, 60];

export interface MotorSecenekleri {
  /** Motorun ham çıktısı (stdout/stderr). */
  log: (ad: string, text: string) => void;
  /** Denetleyici notu (Gateway günlüğüne yazılır). */
  note: (msg: string) => void;
  /** Durum değişti (durum dosyasını hemen yazmak için). */
  onChange?: () => void;
  /** Yer tutucu değerleri; her başlatmada yeniden okunur (motor sürümü değişmiş olabilir). */
  vars?: () => Record<string, string>;
  /** Hazır olduktan sonra sağlık denetimi aralığı (varsayılan 10 sn). */
  saglikAraligiMs?: number;
  /** Hazır olana kadar denetim aralığı (varsayılan 2 sn). */
  baslatmaAraligiMs?: number;
  saglikZamanAsimiMs?: number;
  /** Hazır olduktan sonra art arda bu kadar yanıtsız denetim → takıldı sayılır (varsayılan 6 ≈ 1 dk). */
  takilmaSayisi?: number;
  gecikmelerSn?: number[];
}

/** Tek bir motor süreci: başlatma, sağlık denetimi, takılma/çökme sonrası yeniden başlatma. */
export class Motor {
  readonly tanim: MotorTanimi;
  readonly durum: MotorDurumu;
  private readonly o: MotorSecenekleri;
  private child: ChildProcess | null = null;
  private wanted = false;
  private restarts = 0;
  private startedAt = 0;
  private fails = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private probeTimer: NodeJS.Timeout | null = null;

  constructor(tanim: MotorTanimi, o: MotorSecenekleri) {
    this.tanim = tanim;
    this.o = o;
    this.durum = {
      ad: tanim.ad,
      pid: null,
      durum: 'durdu',
      port: tanim.port,
      router: tanim.router,
      yenidenBaslatma: 0,
      sonHata: null,
      baslama: null,
      exe: path.basename(tanim.exe.replace(/\\/g, '/')),
    };
  }

  get istenen(): boolean {
    return this.wanted;
  }

  basla(): void {
    this.wanted = true;
    this.restarts = 0;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.start();
  }

  async durdur(): Promise<void> {
    this.wanted = false;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.stopProbe();
    const c = this.child;
    this.child = null;
    if (c) {
      await terminate(c);
      this.o.note(`motor ${this.tanim.ad} durduruldu`);
    }
    Object.assign(this.durum, { durum: 'durdu', pid: null });
    this.changed();
  }

  async yenidenBaslat(): Promise<void> {
    await this.durdur();
    this.basla();
  }

  private changed(): void {
    this.o.onChange?.();
  }

  private stopProbe(): void {
    if (this.probeTimer) clearTimeout(this.probeTimer);
    this.probeTimer = null;
  }

  private start(): void {
    this.restartTimer = null;
    if (this.child || !this.wanted) return;
    const t = this.tanim;
    const vars = this.o.vars?.() ?? {};
    const exe = expandVars(t.exe, vars);
    if (!existsSync(exe)) {
      this.durum.sonHata = `çalıştırılabilir dosya bulunamadı: ${exe}`;
      this.o.note(`motor ${t.ad}: ${this.durum.sonHata}`);
      return this.schedule();
    }
    const args = t.args.map((a) => expandVars(a, vars));
    let c: ChildProcess;
    try {
      c = spawn(exe, args, {
        cwd: t.cwd ? expandVars(t.cwd, vars) : path.dirname(exe),
        env: { ...process.env, ...t.ortam },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: !isWindows, // POSIX'te süreç grubu: router'ın model süreçleri de birlikte sonlandırılabilsin
      });
    } catch (err) {
      this.durum.sonHata = `başlatılamadı: ${(err as Error).message}`;
      this.o.note(`motor ${t.ad} ${this.durum.sonHata}`);
      return this.schedule();
    }
    this.child = c;
    this.startedAt = Date.now();
    this.fails = 0;
    Object.assign(this.durum, { durum: 'baslatiliyor', pid: c.pid ?? null, baslama: new Date().toISOString(), exe: path.basename(exe) });
    this.o.note(`motor ${t.ad} başlatılıyor (port ${t.port}, pid ${c.pid ?? '-'})`);
    c.stdout?.on('data', (d: Buffer) => this.o.log(t.ad, d.toString()));
    c.stderr?.on('data', (d: Buffer) => this.o.log(t.ad, d.toString()));
    c.on('error', (err) => {
      this.durum.sonHata = `başlatılamadı: ${err.message}`;
      this.o.note(`motor ${t.ad} ${this.durum.sonHata}`);
      if (this.child === c && !c.pid) {
        this.child = null;
        this.stopProbe();
        if (this.wanted) this.schedule();
      }
    });
    c.on('exit', (code, signal) => {
      if (this.child !== c) return;
      this.child = null;
      this.stopProbe();
      this.durum.pid = null;
      if (this.wanted) {
        this.durum.sonHata = `beklenmedik şekilde kapandı (kod ${code ?? signal})`;
        this.o.note(`motor ${t.ad} ${this.durum.sonHata}`);
        this.schedule();
      } else {
        this.durum.durum = 'durdu';
        this.changed();
      }
    });
    this.probeTimer = setTimeout(() => void this.probe(), this.o.baslatmaAraligiMs ?? 2000);
    this.changed();
  }

  private async probe(): Promise<void> {
    this.probeTimer = null;
    const c = this.child;
    if (!c) return;
    const t = this.tanim;
    const s = await checkHealth(t.port, t.saglik, this.o.saglikZamanAsimiMs ?? 5000);
    if (this.child !== c) return;
    const ready = this.durum.durum === 'calisiyor';
    if (s === 'hazir') {
      this.fails = 0;
      if (!ready) {
        Object.assign(this.durum, { durum: 'calisiyor', sonHata: null });
        this.o.note(`motor ${t.ad} hazır (${Math.round((Date.now() - this.startedAt) / 1000)} sn)`);
        this.changed();
      }
    } else if (ready) {
      this.fails = s === 'yok' ? this.fails + 1 : 0;
      const limit = this.o.takilmaSayisi ?? 6;
      if (this.fails >= limit) return this.restartFor(`${this.fails} sağlık denetiminde art arda yanıt vermedi (takıldı)`);
    } else if (Date.now() - this.startedAt > t.baslatmaSuresiSn * 1000) {
      return this.restartFor(`${t.baslatmaSuresiSn} sn içinde hazır olmadı`);
    }
    const next = this.durum.durum === 'calisiyor' ? (this.o.saglikAraligiMs ?? 10_000) : (this.o.baslatmaAraligiMs ?? 2000);
    this.probeTimer = setTimeout(() => void this.probe(), next);
  }

  private async restartFor(reason: string): Promise<void> {
    const c = this.child;
    this.child = null;
    this.stopProbe();
    Object.assign(this.durum, { sonHata: reason, pid: null });
    this.o.note(`motor ${this.tanim.ad} ${reason}; sonlandırılıp yeniden başlatılacak`);
    if (c) await terminate(c);
    // Bu arada durdur() ya da basla() çağrıldıysa onların kararı geçerli.
    if (this.wanted && !this.child && !this.restartTimer) this.schedule();
  }

  private schedule(): void {
    if (Date.now() - this.startedAt > 5 * 60_000) this.restarts = 0;
    const g = this.o.gecikmelerSn ?? RESTART_DELAYS;
    const delay = g[Math.min(this.restarts, g.length - 1)]!;
    this.restarts++;
    this.durum.yenidenBaslatma++;
    this.durum.durum = 'hata';
    this.o.note(`motor ${this.tanim.ad}: ${delay} sn sonra yeniden başlatılacak`);
    this.restartTimer = setTimeout(() => this.start(), delay * 1000);
    this.changed();
  }
}

/** Süreci (alt süreçleriyle) sonlandırır ve kapanmasını en çok 10 sn bekler. */
async function terminate(c: ChildProcess): Promise<void> {
  if (c.exitCode !== null || c.signalCode !== null) return;
  const exited = new Promise<void>((r) => c.once('exit', () => r()));
  if (c.pid) killTree(c.pid);
  else c.kill();
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([exited, new Promise<void>((r) => (timer = setTimeout(r, 10_000)))]);
  clearTimeout(timer);
}

/** motor.json'daki tüm motorlar. */
export class Motorlar {
  private readonly file: string;
  private readonly o: MotorSecenekleri;
  private readonly list = new Map<string, Motor>();

  constructor(file: string, o: MotorSecenekleri) {
    this.file = file;
    this.o = o;
  }

  durumlar(): MotorDurumu[] {
    return [...this.list.values()].map((m) => ({ ...m.durum }));
  }

  get(ad: string): Motor | undefined {
    return this.list.get(ad);
  }

  adlar(): string[] {
    return [...this.list.keys()];
  }

  /**
   * motor.json'u (yeniden) okur ve çalışanları ona uydurur: çıkarılan ya da değişen motor durdurulur, yeni ya da
   * değişen etkin motor başlatılır, değişmeyene dokunulmaz. Dosya hatalıysa hiçbir şey değişmez.
   */
  async yukle(): Promise<{ eklenen: string[]; cikarilan: string[]; degisen: string[] }> {
    let defs: MotorTanimi[];
    try {
      defs = readMotorDosyasi(this.file);
    } catch (err) {
      this.o.note(`motor tanımları okunamadı, değişiklik yapılmadı: ${(err as Error).message}`);
      throw err;
    }
    const want = new Map(defs.map((d) => [d.ad, d]));
    const eklenen: string[] = [];
    const cikarilan: string[] = [];
    const degisen: string[] = [];
    for (const [ad, m] of this.list) {
      const d = want.get(ad);
      if (!d) {
        await m.durdur();
        this.list.delete(ad);
        cikarilan.push(ad);
      } else if (JSON.stringify(d) !== JSON.stringify(m.tanim)) {
        await m.durdur();
        this.list.delete(ad);
        degisen.push(ad);
      }
    }
    for (const d of defs) {
      if (this.list.has(d.ad)) continue;
      const m = new Motor(d, this.o);
      if (!degisen.includes(d.ad)) eklenen.push(d.ad);
      this.list.set(d.ad, m);
      if (d.etkin) m.basla();
    }
    this.o.onChange?.();
    return { eklenen, cikarilan, degisen };
  }

  /** ad verilmezse tümü. Bilinmeyen ad → PackageError. */
  private pick(ad?: string): Motor[] {
    if (!ad) return [...this.list.values()];
    const m = this.list.get(ad);
    if (!m) throw new PackageError(`"${ad}" adlı motor yok (motorlar: ${this.adlar().join(', ') || 'yok'}).`);
    return [m];
  }

  basla(ad?: string): void {
    for (const m of this.pick(ad)) if (m.tanim.etkin) m.basla();
  }

  async durdur(ad?: string): Promise<void> {
    await Promise.all(this.pick(ad).map((m) => m.durdur()));
  }

  async yenidenBaslat(ad?: string): Promise<void> {
    const ms = this.pick(ad).filter((m) => m.tanim.etkin);
    await Promise.all(ms.map((m) => m.durdur()));
    for (const m of ms) m.basla();
  }
}

/**
 * Denetleyici zorla kapatıldıysa (görev sonlandırma, elektrik kesintisi değil — o zaman süreç de gider) motor
 * süreçleri artakalır ve yeni denetleyicinin motorları portu dolu bulur. Önceki durum dosyasındaki PID'ler hâlâ
 * yaşıyor ve aynı programı çalıştırıyorsa sonlandırılır. Sonlandırılan PID'leri döner.
 */
export function cleanupOrphans(prev: MotorDurumu[] | undefined, note: (msg: string) => void): number[] {
  const killed: number[] = [];
  for (const m of prev ?? []) {
    if (!m.pid || m.pid === process.pid || !m.exe || !pidAlive(m.pid)) continue;
    const img = processImage(m.pid);
    if (!img || img.toLowerCase() !== m.exe.toLowerCase()) continue;
    note(`önceki denetleyiciden kalan motor süreci sonlandırılıyor: ${m.ad} (pid ${m.pid})`);
    killTree(m.pid);
    killed.push(m.pid);
  }
  return killed;
}
