// Yönetim → Sunucu sekmesinin verileri: donanım (GPU/RAM/disk), denetleyici durumu ve günlükleri.
//
// Denetleyici sözleşmesi (kurulum paketi yazar, Gateway okur) — klasör = config.supervisorDir:
//   denetleyici.json   {pid, durum, surum, hazir, cocukPid, port, baslangic, yenidenBaslatma, sonHata, guncelleme,
//                       motorlar: [{ad, pid, durum, port, router, yenidenBaslatma, sonHata, baslama}], motorHatasi}
//   komut              tek satır, atomik yazılır (.tmp + rename): "yeniden-baslat" | "motor-yeniden-baslat <ad>"
//   gunluk\*.log       gateway-YYYYMMDD.log, motor-<ad>-YYYYMMDD.log
import { execFile } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, renameSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DenetleyiciBilgisi, GpuBilgisi, GunlukDosyasi, MotorBilgisi, MotorDurumKodu, SunucuSistemi } from '@yonga/protocol';

// ---------------------------------------------------------------- GPU

const numOrNull = (s: string | undefined): number | null => {
  const n = Number((s ?? '').trim());
  return s !== undefined && s.trim() !== '' && Number.isFinite(n) ? n : null;
};

/** `nvidia-smi --query-gpu=name,memory.used,memory.total,temperature.gpu,utilization.gpu --format=csv,noheader,nounits` */
export function parseNvidiaSmi(text: string): GpuBilgisi[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [ad, used, total, temp, util] = l.split(',').map((x) => x.trim());
      return {
        ad: ad ?? '?',
        bellekKullanilanMiB: numOrNull(used),
        bellekToplamMiB: numOrNull(total),
        sicaklikC: numOrNull(temp),
        kullanimYuzde: numOrNull(util),
      };
    });
}

let gpuCache: { zaman: number; komut: string; deger: { gpular: GpuBilgisi[]; hata: string | null } } | null = null;

/** nvidia-smi: 3 sn zaman aşımı, 5 sn önbellek. Program yoksa ya da hata verirse "GPU bulunamadı". */
export async function readGpus(command: string): Promise<{ gpular: GpuBilgisi[]; hata: string | null }> {
  if (gpuCache && gpuCache.komut === command && Date.now() - gpuCache.zaman < 5000) return gpuCache.deger;
  const deger = await new Promise<{ gpular: GpuBilgisi[]; hata: string | null }>((resolve) => {
    execFile(
      command,
      ['--query-gpu=name,memory.used,memory.total,temperature.gpu,utilization.gpu', '--format=csv,noheader,nounits'],
      { timeout: 3000, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => {
        if (err) return resolve({ gpular: [], hata: 'GPU bulunamadı' });
        const gpular = parseNvidiaSmi(stdout);
        resolve(gpular.length ? { gpular, hata: null } : { gpular: [], hata: 'GPU bulunamadı' });
      },
    );
  });
  gpuCache = { zaman: Date.now(), komut: command, deger };
  return deger;
}

export function diskBilgisi(yol: string): SunucuSistemi['disk'] {
  try {
    const s = statfsSync(yol);
    return { yol, bosMiB: Math.floor((s.bavail * s.bsize) / 1048576), toplamMiB: Math.floor((s.blocks * s.bsize) / 1048576) };
  } catch {
    return null; // disk okunamadı
  }
}

export async function systemInfo(o: { nvidiaSmi: string; diskPath: string }): Promise<SunucuSistemi> {
  const gpu = await readGpus(o.nvidiaSmi);
  return {
    gpular: gpu.gpular,
    gpuHata: gpu.hata,
    cpu: os.cpus()[0]?.model.trim() ?? 'bilinmiyor',
    ramToplamMiB: Math.floor(os.totalmem() / 1048576),
    ramBosMiB: Math.floor(os.freemem() / 1048576),
    disk: diskBilgisi(o.diskPath),
    sistemCalismaSn: Math.floor(os.uptime()),
    gatewayCalismaSn: Math.floor(process.uptime()),
  };
}

// ---------------------------------------------------------------- denetleyici

export const STATE_FILE = 'denetleyici.json';
export const COMMAND_FILE = 'komut';
export const LOG_DIR = 'gunluk';

function pidAlive(pid: number | null): boolean {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const DURUMLAR: MotorDurumKodu[] = ['calisiyor', 'baslatiliyor', 'durdu', 'hata'];

function toMotor(m: unknown): MotorBilgisi | null {
  const o = m as Record<string, unknown> | null;
  if (!o || typeof o.ad !== 'string') return null;
  return {
    ad: o.ad,
    pid: int(o.pid),
    durum: DURUMLAR.includes(o.durum as MotorDurumKodu) ? (o.durum as MotorDurumKodu) : 'hata',
    port: int(o.port) ?? 0,
    router: o.router === true,
    yenidenBaslatma: int(o.yenidenBaslatma) ?? 0,
    sonHata: str(o.sonHata),
    baslama: str(o.baslama),
  };
}

/** denetleyici.json'u okur; dosya yoksa null. Bozuksa çalışmıyor sayılır. */
export function readSupervisor(dir: string): DenetleyiciBilgisi | null {
  const file = path.join(dir, STATE_FILE);
  if (!existsSync(file)) return null;
  let o: Record<string, unknown> = {};
  try {
    o = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) as Record<string, unknown>;
  } catch {
    o = { sonHata: 'denetleyici.json okunamadı' };
  }
  const pid = int(o.pid);
  const guncelleme = str(o.guncelleme);
  const fresh = guncelleme !== null && Date.now() - Date.parse(guncelleme) < 15_000;
  return {
    calisiyor: pidAlive(pid) && fresh,
    pid,
    durum: str(o.durum),
    surum: str(o.surum),
    hazir: o.hazir === true,
    cocukPid: int(o.cocukPid),
    port: int(o.port),
    baslangic: str(o.baslangic),
    yenidenBaslatma: int(o.yenidenBaslatma) ?? 0,
    sonHata: str(o.sonHata),
    guncelleme,
    motorlar: (Array.isArray(o.motorlar) ? o.motorlar : []).map(toMotor).filter((m): m is MotorBilgisi => m !== null),
    motorHatasi: str(o.motorHatasi),
  };
}

/** Komutu denetleyiciye iletir (atomik). Önceki komut henüz alınmadıysa hata. */
export function writeCommand(dir: string, line: string): void {
  const file = path.join(dir, COMMAND_FILE);
  if (existsSync(file)) {
    const age = Date.now() - statSync(file).mtimeMs;
    if (age < 10_000) throw new Error('Denetleyici önceki komutu henüz işlemedi; birkaç saniye sonra tekrar deneyin.');
  }
  writeFileSync(`${file}.tmp`, line);
  renameSync(`${file}.tmp`, file);
}

// ---------------------------------------------------------------- günlükler

const LOG_NAME = /^[\w.-]+\.log$/;

export function listLogs(dir: string): GunlukDosyasi[] {
  const logDir = path.join(dir, LOG_DIR);
  if (!existsSync(logDir)) return [];
  const out: GunlukDosyasi[] = [];
  for (const ad of readdirSync(logDir)) {
    if (!LOG_NAME.test(ad)) continue;
    try {
      const s = statSync(path.join(logDir, ad));
      if (s.isFile()) out.push({ ad, boyut: s.size, degisme: s.mtime.toISOString() });
    } catch {
      /* silinmiş olabilir */
    }
  }
  return out.sort((a, b) => b.degisme.localeCompare(a.degisme)).slice(0, 100);
}

/** Günlüğün son `n` satırı (dosyanın en fazla son 1 MB'ı okunur). Ad listede yoksa null. */
export function tailLog(dir: string, ad: string, n: number): string[] | null {
  if (!LOG_NAME.test(ad)) return null;
  const file = path.join(dir, LOG_DIR, ad);
  if (!existsSync(file)) return null;
  const size = statSync(file).size;
  const len = Math.min(size, 1024 * 1024);
  const buf = Buffer.alloc(len);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buf, 0, len, size - len);
  } finally {
    closeSync(fd);
  }
  const lines = buf.toString('utf8').replace(/\r/g, '').split('\n');
  if (len < size) lines.shift(); // yarım ilk satır
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.slice(-n);
}
