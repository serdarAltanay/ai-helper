// Ölçüm ortamı: güç kaynağı (priz/pil), güç planı ve NVIDIA GPU durumu (saat, güç, bellek).
// P1 ölçümü: aynı dizüstünde pildeyken üretim ~30 tok/s, prizdeyken ~41 tok/s — hız sonuçları bu bilgi olmadan
// karşılaştırılamaz. Hepsi "en iyi çaba": araç yoksa ya da hata verirse null döner, ölçüm sürer.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const WIN = process.platform === 'win32';

function calistir(dosya: string, args: string[], zamanAsimiMs = 8000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(dosya, args, { timeout: zamanAsimiMs, windowsHide: true, encoding: 'utf8', maxBuffer: 1 << 20 }, (err, stdout) => resolve(err ? null : stdout));
  });
}

// ---------------------------------------------------------------- güç

export interface GucDurumu {
  /** priz | pil | pil-yok (masaüstü) | bilinmiyor */
  kaynak: 'priz' | 'pil' | 'pil-yok' | 'bilinmiyor';
  pilYuzde: number | null;
  /** Etkin güç planı adı (Windows powercfg). */
  plan: string | null;
  /** Win32_Battery.BatteryStatus ham değeri. */
  pilDurumu: number | null;
}

/**
 * Win32_Battery.BatteryStatus: 1 = deşarj (pilde), 2 = AC'de, 3 = tam dolu, 4/5 = düşük/kritik (deşarj),
 * 6–9 = şarj oluyor, 11 = kısmen dolu (AC). Pil yoksa sınıf boş döner.
 */
export function pilDurumuKaynak(durum: number | null): GucDurumu['kaynak'] {
  if (durum === null) return 'bilinmiyor';
  if ([1, 4, 5].includes(durum)) return 'pil';
  if ([2, 3, 6, 7, 8, 9, 11].includes(durum)) return 'priz';
  return 'bilinmiyor';
}

export async function gucDurumu(): Promise<GucDurumu> {
  if (WIN) {
    const [pil, plan] = await Promise.all([
      calistir('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance -ClassName Win32_Battery | Select-Object BatteryStatus,EstimatedChargeRemaining | ConvertTo-Json -Compress']),
      calistir('powercfg.exe', ['/getactivescheme']),
    ]);
    const planAdi = plan ? (/\(([^()]+)\)\s*$/.exec(plan.trim())?.[1] ?? null) : null;
    if (pil === null) return { kaynak: 'bilinmiyor', pilYuzde: null, plan: planAdi, pilDurumu: null };
    if (!pil.trim()) return { kaynak: 'pil-yok', pilYuzde: null, plan: planAdi, pilDurumu: null };
    try {
      const j = JSON.parse(pil) as { BatteryStatus?: number; EstimatedChargeRemaining?: number } | { BatteryStatus?: number; EstimatedChargeRemaining?: number }[];
      const b = Array.isArray(j) ? j[0] : j;
      const d = typeof b?.BatteryStatus === 'number' ? b.BatteryStatus : null;
      return { kaynak: pilDurumuKaynak(d), pilYuzde: typeof b?.EstimatedChargeRemaining === 'number' ? b.EstimatedChargeRemaining : null, plan: planAdi, pilDurumu: d };
    } catch {
      return { kaynak: 'bilinmiyor', pilYuzde: null, plan: planAdi, pilDurumu: null };
    }
  }
  // Linux: /sys/class/power_supply
  const kok = '/sys/class/power_supply';
  if (!existsSync(kok)) return { kaynak: 'bilinmiyor', pilYuzde: null, plan: null, pilDurumu: null };
  let ac: boolean | null = null;
  let pilVar = false;
  let yuzde: number | null = null;
  for (const n of readdirSync(kok)) {
    const oku = (f: string) => {
      try {
        return readFileSync(path.join(kok, n, f), 'utf8').trim();
      } catch {
        return '';
      }
    };
    const tur = oku('type');
    if (tur === 'Mains') ac = (ac ?? false) || oku('online') === '1';
    if (tur === 'Battery') {
      pilVar = true;
      const c = Number(oku('capacity'));
      if (Number.isFinite(c)) yuzde = c;
    }
  }
  return { kaynak: !pilVar ? 'pil-yok' : ac === null ? 'bilinmiyor' : ac ? 'priz' : 'pil', pilYuzde: yuzde, plan: null, pilDurumu: null };
}

export function gucMetni(g: GucDurumu | null): string {
  if (!g) return 'bilinmiyor';
  const k = { priz: 'prizde', pil: 'PİLDE', 'pil-yok': 'pil yok (masaüstü)', bilinmiyor: 'bilinmiyor' }[g.kaynak];
  return `${k}${g.pilYuzde !== null ? `, pil %${g.pilYuzde}` : ''}${g.plan ? `, güç planı: ${g.plan}` : ''}`;
}

// ---------------------------------------------------------------- GPU (nvidia-smi)

export interface GpuAnlik {
  indeks: number;
  ad: string;
  surucu: string;
  bellekToplamMb: number | null;
  bellekKullanilanMb: number | null;
  smMhz: number | null;
  smMaksMhz: number | null;
  bellekMhz: number | null;
  gucW: number | null;
  gucSiniriW: number | null;
  sicaklikC: number | null;
  pDurumu: string | null;
  kullanimYuzde: number | null;
}

const ALANLAR = 'index,name,driver_version,memory.total,memory.used,clocks.sm,clocks.max.sm,clocks.mem,power.draw,power.limit,temperature.gpu,pstate,utilization.gpu';

let smiYolu: string | null | undefined;

async function nvidiaSmi(): Promise<string | null> {
  if (smiYolu !== undefined) return smiYolu;
  const adaylar = ['nvidia-smi'];
  if (WIN) adaylar.push(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'nvidia-smi.exe'), 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe');
  for (const a of adaylar) {
    if (a.includes('\\') && !existsSync(a)) continue;
    if ((await calistir(a, ['--version'], 5000)) !== null) return (smiYolu = a);
  }
  return (smiYolu = null);
}

const sayi = (s: string | undefined): number | null => {
  const n = Number((s ?? '').trim());
  return s === undefined || !(s ?? '').trim() || !Number.isFinite(n) ? null : n;
};

export function gpuSatirlariniAyristir(csv: string): GpuAnlik[] {
  return csv
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const p = s.split(',').map((x) => x.trim());
      return {
        indeks: sayi(p[0]) ?? 0,
        ad: p[1] ?? '?',
        surucu: p[2] ?? '?',
        bellekToplamMb: sayi(p[3]),
        bellekKullanilanMb: sayi(p[4]),
        smMhz: sayi(p[5]),
        smMaksMhz: sayi(p[6]),
        bellekMhz: sayi(p[7]),
        gucW: sayi(p[8]),
        gucSiniriW: sayi(p[9]),
        sicaklikC: sayi(p[10]),
        pDurumu: p[11] && !/N\/A/.test(p[11]) ? p[11] : null,
        kullanimYuzde: sayi(p[12]),
      };
    });
}

/** NVIDIA GPU anlık durumu; nvidia-smi yoksa null. */
export async function gpuAnlik(): Promise<GpuAnlik[] | null> {
  const smi = await nvidiaSmi();
  if (!smi) return null;
  const out = await calistir(smi, [`--query-gpu=${ALANLAR}`, '--format=csv,noheader,nounits']);
  return out === null ? null : gpuSatirlariniAyristir(out);
}

export interface GpuOzeti {
  indeks: number;
  ad: string;
  surucu: string;
  ornek: number;
  bellekToplamMb: number | null;
  bellekKullanilanMaksMb: number | null;
  smMhz: { min: number | null; ortanca: number | null; maks: number | null };
  smMaksMhz: number | null;
  gucW: { ortanca: number | null; maks: number | null };
  gucSiniriW: number | null;
  sicaklikMaksC: number | null;
  kullanimOrtancaYuzde: number | null;
  pDurumlari: string[];
}

function ortancaS(a: number[]): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function gpuOzetle(ornekler: GpuAnlik[][]): GpuOzeti[] {
  const m = new Map<number, GpuAnlik[]>();
  for (const o of ornekler) for (const g of o) m.set(g.indeks, [...(m.get(g.indeks) ?? []), g]);
  return [...m.entries()].map(([indeks, a]) => {
    const sayilar = (f: (g: GpuAnlik) => number | null) => a.map(f).filter((x): x is number => x !== null);
    const sm = sayilar((g) => g.smMhz);
    const guc = sayilar((g) => g.gucW);
    return {
      indeks,
      ad: a[0]!.ad,
      surucu: a[0]!.surucu,
      ornek: a.length,
      bellekToplamMb: a[0]!.bellekToplamMb,
      bellekKullanilanMaksMb: sayilar((g) => g.bellekKullanilanMb).reduce<number | null>((x, y) => (x === null ? y : Math.max(x, y)), null),
      smMhz: { min: sm.length ? Math.min(...sm) : null, ortanca: ortancaS(sm), maks: sm.length ? Math.max(...sm) : null },
      smMaksMhz: a[0]!.smMaksMhz,
      gucW: { ortanca: ortancaS(guc), maks: guc.length ? Math.max(...guc) : null },
      gucSiniriW: a[0]!.gucSiniriW,
      sicaklikMaksC: sayilar((g) => g.sicaklikC).reduce<number | null>((x, y) => (x === null ? y : Math.max(x, y)), null),
      kullanimOrtancaYuzde: ortancaS(sayilar((g) => g.kullanimYuzde)),
      pDurumlari: [...new Set(a.map((g) => g.pDurumu).filter((x): x is string => !!x))],
    };
  });
}

/** Ölçüm boyunca GPU'yu aralıklarla örnekler (nvidia-smi yoksa hiçbir şey yapmaz). */
export class GpuOrnekleyici {
  private readonly ornekler: GpuAnlik[][] = [];
  private zamanlayici: NodeJS.Timeout | null = null;
  private bekleyen: Promise<void> | null = null;

  baslat(araMs = 2000): void {
    const al = () => {
      if (this.bekleyen) return;
      this.bekleyen = gpuAnlik().then((g) => {
        if (g?.length) this.ornekler.push(g);
        this.bekleyen = null;
      });
    };
    al();
    this.zamanlayici = setInterval(al, araMs);
    this.zamanlayici.unref();
  }

  async durdur(): Promise<GpuOzeti[] | null> {
    if (this.zamanlayici) clearInterval(this.zamanlayici);
    this.zamanlayici = null;
    await this.bekleyen;
    return this.ornekler.length ? gpuOzetle(this.ornekler) : null;
  }
}

export function gpuMetni(g: GpuOzeti): string {
  const mb = (n: number | null) => (n === null ? '?' : `${(n / 1024).toFixed(1)} GB`);
  const p = [
    `${g.ad} (sürücü ${g.surucu})`,
    `bellek ${mb(g.bellekKullanilanMaksMb)} / ${mb(g.bellekToplamMb)}`,
    g.smMhz.ortanca !== null ? `SM saati ortanca ${Math.round(g.smMhz.ortanca)} MHz (min ${g.smMhz.min}, maks ${g.smMhz.maks}${g.smMaksMhz ? `, sınır ${g.smMaksMhz}` : ''})` : null,
    g.gucW.ortanca !== null ? `güç ortanca ${g.gucW.ortanca.toFixed(0)} W, maks ${g.gucW.maks!.toFixed(0)} W${g.gucSiniriW ? ` (sınır ${g.gucSiniriW.toFixed(0)} W)` : ''}` : 'güç okunamadı',
    g.sicaklikMaksC !== null ? `en yüksek ${g.sicaklikMaksC} °C` : null,
    g.kullanimOrtancaYuzde !== null ? `kullanım ortanca %${g.kullanimOrtancaYuzde}` : null,
    g.pDurumlari.length ? `P-durumu ${g.pDurumlari.join('/')}` : null,
    `${g.ornek} örnek`,
  ];
  return p.filter(Boolean).join(', ');
}
