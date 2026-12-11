// Donanım algılama: NVIDIA GPU'lar (nvidia-smi), RAM, işlemci, disk. Kurulum katman önerisi ve denetleyicinin
// Sunucu sekmesi için yazdığı anlık görüntü buradan gelir. Ek program gerekmez: nvidia-smi sürücüyle gelir
// (Windows'ta System32 içinde); yoksa GPU listesi boş döner.
import { execFile, spawnSync } from 'node:child_process';
import { statfsSync } from 'node:fs';
import os from 'node:os';

export interface Gpu {
  sira: number;
  ad: string;
  vramMiB: number;
  kullanilanMiB: number | null;
  surucu: string | null;
  sicaklikC: number | null;
  kullanimYuzde: number | null;
  gucW: number | null;
}

export interface Donanim {
  gpular: Gpu[];
  /** Sürücünün desteklediği en yüksek CUDA sürümü (ör. "13.3"); NVIDIA sürücüsü yoksa null. */
  cuda: string | null;
  ramMiB: number;
  ramBosMiB: number;
  cpu: { ad: string; mantiksal: number };
  disk: { yol: string; bosMiB: number; toplamMiB: number } | null;
}

const QUERY = 'index,name,memory.total,memory.used,driver_version,temperature.gpu,utilization.gpu,power.draw';

const num = (s: string | undefined): number | null => {
  if (s === undefined) return null;
  const n = Number(s.trim());
  return s.trim() === '' || !Number.isFinite(n) ? null : n; // "[N/A]", "[Not Supported]" → null
};

/** `nvidia-smi --query-gpu=<QUERY> --format=csv,noheader,nounits` çıktısı. Ad virgül içerse de doğru ayrılır. */
export function parseNvidiaSmi(csv: string): Gpu[] {
  const out: Gpu[] = [];
  for (const line of csv.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const f = line.split(',').map((s) => s.trim());
    if (f.length < 8) continue;
    const tail = f.slice(-6); // memory.total … power.draw
    const name = f.slice(1, f.length - 6).join(', ');
    const sira = num(f[0]);
    const vram = num(tail[0]);
    if (sira === null || vram === null) continue;
    out.push({
      sira,
      ad: name,
      vramMiB: vram,
      kullanilanMiB: num(tail[1]),
      surucu: tail[2] && !tail[2].startsWith('[') ? tail[2] : null,
      sicaklikC: num(tail[3]),
      kullanimYuzde: num(tail[4]),
      gucW: num(tail[5]),
    });
  }
  return out;
}

/** nvidia-smi başlığındaki "CUDA Version: 12.4" ya da yeni sürücülerdeki "CUDA UMD Version: 13.3". */
export function parseCudaVersion(text: string): string | null {
  return /CUDA (?:UMD )?Version:\s*([\d.]+)/.exec(text)?.[1] ?? null;
}

function smi(args: string[]): string | null {
  const r = spawnSync('nvidia-smi', args, { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  return r.status === 0 ? r.stdout : null;
}

/** Yalnızca GPU'ların anlık durumu (sık çağrılır: denetleyici 15 sn'de bir). */
export function readGpus(): Gpu[] {
  const out = smi([`--query-gpu=${QUERY}`, '--format=csv,noheader,nounits']);
  return out ? parseNvidiaSmi(out) : [];
}

/** readGpus'un olay döngüsünü bekletmeyen hâli (denetleyici için). */
export function readGpusAsync(): Promise<Gpu[]> {
  return new Promise((resolve) => {
    execFile('nvidia-smi', [`--query-gpu=${QUERY}`, '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 15_000 }, (err, stdout) =>
      resolve(err ? [] : parseNvidiaSmi(stdout)),
    );
  });
}

/** denetleyici.json → sistem (Yönetim → Sunucu sekmesi). */
export interface SistemDurumu {
  gpular: Gpu[];
  ramMiB: number;
  ramBosMiB: number;
  cpu: string;
  disk: Donanim['disk'];
  calismaSn: number;
  guncelleme: string;
}

export async function systemSnapshot(diskPath: string): Promise<SistemDurumu> {
  return {
    gpular: await readGpusAsync(),
    ramMiB: Math.floor(os.totalmem() / 1048576),
    ramBosMiB: Math.floor(os.freemem() / 1048576),
    cpu: os.cpus()[0]?.model.trim() ?? 'bilinmiyor',
    disk: diskInfo(diskPath),
    calismaSn: Math.floor(os.uptime()),
    guncelleme: new Date().toISOString(),
  };
}

export function diskInfo(p: string): Donanim['disk'] {
  try {
    const s = statfsSync(p);
    return { yol: p, bosMiB: Math.floor((s.bavail * s.bsize) / 1048576), toplamMiB: Math.floor((s.blocks * s.bsize) / 1048576) };
  } catch {
    return null;
  }
}

export function detectHardware(diskPath?: string): Donanim {
  const gpular = readGpus();
  const cpus = os.cpus();
  return {
    gpular,
    cuda: gpular.length ? parseCudaVersion(smi([]) ?? '') : null,
    ramMiB: Math.floor(os.totalmem() / 1048576),
    ramBosMiB: Math.floor(os.freemem() / 1048576),
    cpu: { ad: cpus[0]?.model.trim() ?? 'bilinmiyor', mantiksal: os.availableParallelism() },
    disk: diskPath ? diskInfo(diskPath) : null,
  };
}

/** "13.3" >= "12.4" */
export function cudaAtLeast(have: string | null, need: string): boolean {
  if (!have) return false;
  const a = have.split('.').map(Number);
  const b = need.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return true;
}

const gib = (mib: number) => `${(mib / 1024).toFixed(mib < 10_240 ? 1 : 0)} GB`;

export function hardwareLines(h: Donanim): string[] {
  const lines: string[] = [];
  if (!h.gpular.length) lines.push('GPU:    NVIDIA GPU bulunamadı (nvidia-smi yok ya da sürücü kurulu değil)');
  for (const g of h.gpular) {
    lines.push(`GPU ${g.sira}:  ${g.ad} — ${gib(g.vramMiB)}${g.kullanilanMiB !== null ? ` (${gib(g.kullanilanMiB)} kullanımda)` : ''}${g.surucu ? `, sürücü ${g.surucu}` : ''}`);
  }
  if (h.cuda) lines.push(`CUDA:   ${h.cuda} (sürücünün desteklediği en yüksek)`);
  lines.push(`RAM:    ${gib(h.ramMiB)} (${gib(h.ramBosMiB)} boş)`);
  lines.push(`CPU:    ${h.cpu.ad} — ${h.cpu.mantiksal} mantıksal çekirdek`);
  if (h.disk) lines.push(`Disk:   ${h.disk.yol} — ${gib(h.disk.bosMiB)} boş / ${gib(h.disk.toplamMiB)}`);
  return lines;
}
