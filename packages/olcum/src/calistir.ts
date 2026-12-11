// Süreç çalıştırma: zaman aşımı, süreç ağacını öldürme, çıktı toplama.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';

const WIN = process.platform === 'win32';

export interface KomutSonucu {
  /** Çıkış kodu; sinyalle/zaman aşımıyla öldüyse null. */
  cikis: number | null;
  /** stdout + stderr (geliş sırasıyla), en fazla maksCikti karakter (sondan). */
  cikti: string;
  sureMs: number;
  zamanAsimi: boolean;
  /** Başlatılamadıysa nedeni. */
  hata?: string;
}

/** Süreci ve bütün alt süreçlerini öldürür (Windows'ta taskkill /t). */
export function agaciOldur(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (WIN) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        /* zaten bitti */
      }
    }
  }
}

/**
 * Windows'ta cmd.exe "./prog.exe" biçimini tanımaz. Görev komutları POSIX'e uygun yazılabilsin diye sözcük başındaki
 * "./yol/dosya" → ".\yol\dosya" çevrilir.
 */
export function windowsKomutu(komut: string): string {
  if (!WIN) return komut;
  return komut.replace(/(^|[\s&|;(<>])\.\/([^\s"&|;()<>]*)/g, (_m, on: string, yol: string) => `${on}.\\${yol.replace(/\//g, '\\')}`);
}

/** Alt süreç ortamı: ek PATH klasörleri önde; Claude Code gibi araçların koyduğu "geçerli klasörde arama" yasağı kaldırılır. */
export function surecOrtami(ek: Record<string, string | undefined> = {}, pathOnu: string[] = []): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NoDefaultCurrentDirectoryInExePath;
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  if (pathOnu.length) env[pathKey] = [...pathOnu, env[pathKey] ?? ''].filter(Boolean).join(WIN ? ';' : ':');
  for (const [k, v] of Object.entries(ek)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

class CiktiTamponu {
  private parcalar: string[] = [];
  private boy = 0;
  private readonly maks: number;
  kesildi = false;
  constructor(maks: number) {
    this.maks = maks;
  }
  ekle(s: string): void {
    this.parcalar.push(s);
    this.boy += s.length;
    while (this.boy > this.maks && this.parcalar.length > 1) {
      this.boy -= this.parcalar.shift()!.length;
      this.kesildi = true;
    }
  }
  metin(): string {
    let s = this.parcalar.join('');
    if (s.length > this.maks) {
      s = s.slice(s.length - this.maks);
      this.kesildi = true;
    }
    return this.kesildi ? `[… çıktının başı kesildi]\n${s}` : s;
  }
}

/** Kabuk işleçleri: komutta tırnak dışında tek başına geçerse komut kabukla çalıştırılır. */
export const KABUK_ISLECLERI = new Set(['&&', '||', '|', ';', '>', '>>', '<', '2>', '2>&1', '&']);

/** Komutu boşluklardan böler; çift ya da tek tırnak içi bir belirteçtir (tırnaklar atılır). Ters bölü kaçış sayılmaz (Windows yolları). */
export function komutBol(komut: string): string[] {
  const out: string[] = [];
  let cur = '';
  let has = false;
  let q: '"' | "'" | null = null;
  for (const c of komut) {
    if (q) {
      if (c === q) q = null;
      else cur += c;
    } else if (c === '"' || c === "'") {
      q = c;
      has = true;
    } else if (/\s/.test(c)) {
      if (has || cur) out.push(cur);
      cur = '';
      has = false;
    } else cur += c;
  }
  if (has || cur) out.push(cur);
  return out;
}

export interface KomutSecenekleri {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  zamanAsimiMs: number;
  /** Saklanacak en fazla çıktı (karakter, sondan). Varsayılan 1 MB. */
  maksCikti?: number;
  girdi?: string;
}

/**
 * Komut çalıştırır. Dizi verilirse kabuksuz: spawn(argv[0], argv.slice(1)) — görev adımlarının olağan yolu
 * ("./test.exe" de çalışır). Metin verilirse kabukla (Windows: cmd.exe, diğerleri: /bin/sh).
 */
export function komutCalistir(komut: string | string[], o: KomutSecenekleri): Promise<KomutSonucu> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tampon = new CiktiTamponu(o.maksCikti ?? 1_000_000);
    let child: ChildProcess;
    try {
      const ortak = {
        cwd: o.cwd,
        env: o.env ?? surecOrtami(),
        windowsHide: true,
        detached: !WIN,
        stdio: [o.girdi === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] as ('ignore' | 'pipe')[],
      };
      if (Array.isArray(komut)) {
        if (!komut.length) throw new Error('boş komut');
        // Göreli program yolu çalışma klasörüne göre çözülür ("./a.exe", "build/a.exe").
        const prog = /[\\/]/.test(komut[0]!) && !path.isAbsolute(komut[0]!) ? path.resolve(o.cwd, komut[0]!) : komut[0]!;
        child = spawn(prog, komut.slice(1), { ...ortak, shell: false });
      } else child = spawn(windowsKomutu(komut), { ...ortak, shell: true });
    } catch (err) {
      resolve({ cikis: null, cikti: '', sureMs: 0, zamanAsimi: false, hata: (err as Error).message });
      return;
    }
    let zamanAsimi = false;
    const timer = setTimeout(() => {
      zamanAsimi = true;
      agaciOldur(child);
    }, o.zamanAsimiMs);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => tampon.ekle(d));
    child.stderr?.on('data', (d: string) => tampon.ekle(d));
    if (o.girdi !== undefined) child.stdin?.end(o.girdi);
    let bitti = false;
    const bitir = (cikis: number | null, hata?: string) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(timer);
      resolve({ cikis: zamanAsimi ? null : cikis, cikti: tampon.metin(), sureMs: Math.round(performance.now() - t0), zamanAsimi, ...(hata ? { hata } : {}) });
    };
    child.on('error', (err) => bitir(null, err.message));
    child.on('close', (code) => bitir(code));
  });
}

export interface SurecSecenekleri {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  zamanAsimiMs: number;
  /** stdout her satırı için (satır sonu olmadan). */
  satir?: (s: string) => void;
  /** stderr parçaları için. */
  hataCiktisi?: (s: string) => void;
  girdi?: string;
  /** true ise kabuk üzerinden çalıştırılır (Windows .cmd betikleri için). */
  kabuk?: boolean;
}

export interface SurecSonucu {
  cikis: number | null;
  sureMs: number;
  zamanAsimi: boolean;
  hata?: string;
}

/** Program çalıştırır (kabuksuz); stdout satır satır okunur. */
export function surecCalistir(dosya: string, args: string[], o: SurecSecenekleri): Promise<SurecSonucu> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let child: ChildProcess;
    try {
      child = spawn(dosya, args, {
        cwd: o.cwd,
        env: o.env ?? surecOrtami(),
        windowsHide: true,
        detached: !WIN,
        shell: o.kabuk ?? false,
        stdio: [o.girdi === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolve({ cikis: null, sureMs: 0, zamanAsimi: false, hata: (err as Error).message });
      return;
    }
    let zamanAsimi = false;
    const timer = setTimeout(() => {
      zamanAsimi = true;
      agaciOldur(child);
    }, o.zamanAsimiMs);
    let kalan = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => {
      kalan += d;
      let i: number;
      while ((i = kalan.indexOf('\n')) >= 0) {
        const s = kalan.slice(0, i).replace(/\r$/, '');
        kalan = kalan.slice(i + 1);
        o.satir?.(s);
      }
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (d: string) => o.hataCiktisi?.(d));
    if (o.girdi !== undefined) child.stdin?.end(o.girdi);
    let bitti = false;
    const bitir = (cikis: number | null, hata?: string) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(timer);
      if (kalan) o.satir?.(kalan.replace(/\r$/, ''));
      resolve({ cikis: zamanAsimi ? null : cikis, sureMs: Math.round(performance.now() - t0), zamanAsimi, ...(hata ? { hata } : {}) });
    };
    child.on('error', (err) => bitir(null, err.message));
    child.on('close', (code) => bitir(code));
  });
}
