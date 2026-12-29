// Yönetim → İzleme: sunucunun canlı ölçümleri (CPU/GPU kullanımı, sıcaklık, güç, bellek).
//
// GPU değerleri nvidia-smi'den, CPU kullanımı Node'dan gelir. CPU'nun anlık gücü (RAPL) ve ısıl bölge sıcaklıkları
// Windows sayaçlarındadır; sorgu yaklaşık 1 sn sürdüğü için arka planda tek bir PowerShell süreci okur, izleyen
// kalmayınca (30 sn) kapanır.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import type { CanliOlcum, GpuOlcumu } from '@yonga/protocol';
import { diskBilgisi } from './sunucu.ts';

export const GPU_ALANLARI =
  'name,memory.used,memory.total,temperature.gpu,utilization.gpu,uuid,power.draw,power.limit,enforced.power.limit,power.min_limit,power.max_limit,power.default_limit,fan.speed,clocks.sm,clocks.max.sm';

const sayi = (s: string | undefined): number | null => {
  const t = (s ?? '').trim();
  const n = Number(t);
  return t !== '' && Number.isFinite(n) ? n : null;
};

/** `nvidia-smi --query-gpu=GPU_ALANLARI --format=csv,noheader,nounits`; desteklenmeyen alanlar "[N/A]" gelir → null. */
export function gpuOlcumleri(csv: string): GpuOlcumu[] {
  return csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const a = l.split(',').map((x) => x.trim());
      return {
        ad: a[0] ?? '?',
        bellekKullanilanMiB: sayi(a[1]),
        bellekToplamMiB: sayi(a[2]),
        sicaklikC: sayi(a[3]),
        kullanimYuzde: sayi(a[4]),
        uuid: a[5] ?? '',
        gucW: sayi(a[6]),
        gucSiniriW: sayi(a[7]),
        gucUygulananW: sayi(a[8]),
        gucEnAzW: sayi(a[9]),
        gucEnCokW: sayi(a[10]),
        gucVarsayilanW: sayi(a[11]),
        fanYuzde: sayi(a[12]),
        saatMHz: sayi(a[13]),
        saatEnCokMHz: sayi(a[14]),
      };
    });
}

/**
 * Isıl bölge sıcaklıkları birçok bilgisayarda sabit bir sayıdır (gerçek algılayıcıya bağlı değil). Bir bölge ancak
 * değeri değiştiyse sıcaklık sayılır; yanlış bir "28 °C" göstermektense değer verilmez.
 */
export class SicaklikSecici {
  private readonly ilk = new Map<string, number>();
  private readonly canli = new Set<string>();
  private baslangic: number | null = null;

  ekle(bolgeler: { ad: string; c: number }[], simdi: number): { c: number | null; not: string | null } {
    this.baslangic ??= simdi;
    let enSicak: number | null = null;
    for (const b of bolgeler) {
      if (!Number.isFinite(b.c)) continue;
      const ilk = this.ilk.get(b.ad);
      if (ilk === undefined) this.ilk.set(b.ad, b.c);
      else if (Math.abs(b.c - ilk) >= 1) this.canli.add(b.ad);
      if (this.canli.has(b.ad) && b.c >= 15 && b.c <= 115) enSicak = Math.max(enSicak ?? 0, b.c);
    }
    if (enSicak !== null) return { c: Math.round(enSicak * 10) / 10, not: null };
    return { c: null, not: bolgeler.length && simdi - this.baslangic < 60_000 ? 'ölçülüyor' : 'bu bilgisayar bildirmiyor' };
  }
}

const SAYAC_BETIGI = `$ErrorActionPreference='SilentlyContinue'
$ebeveyn=[int]$env:YONGA_EBEVEYN
while ($true) {
  $g=@(Get-CimInstance Win32_PerfFormattedData_PowerMeterCounter_EnergyMeter | Where-Object { $_.Name -match '_PKG$' } | ForEach-Object { [double]$_.Power })
  $t=@(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation | ForEach-Object { @{ ad=[string]$_.Name; k=[double]$_.HighPrecisionTemperature } })
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 3 @{ guc=$g; isi=$t }))
  if (-not (Get-Process -Id $ebeveyn)) { exit }
  Start-Sleep -Milliseconds 1200
}`;

class CpuSayaclari {
  private surec: ChildProcess | null = null;
  private durdurucu: NodeJS.Timeout | null = null;
  private readonly secici = new SicaklikSecici();
  private son: { zaman: number; gucW: number | null; sicaklik: { c: number | null; not: string | null } } | null = null;
  private hata: string | null = null;
  private yenidenZamani = 0;

  oku(): { gucW: number | null; gucNotu: string | null; sicaklikC: number | null; sicaklikNotu: string | null } {
    if (process.platform !== 'win32') return { gucW: null, gucNotu: 'yalnızca Windows', sicaklikC: null, sicaklikNotu: 'yalnızca Windows' };
    this.baslat();
    if (this.durdurucu) clearTimeout(this.durdurucu);
    this.durdurucu = setTimeout(() => this.kapat(), 30_000);
    this.durdurucu.unref();
    const taze = this.son && Date.now() - this.son.zaman < 15_000 ? this.son : null;
    if (!taze) {
      const not = this.hata ?? 'ölçülüyor';
      return { gucW: null, gucNotu: not, sicaklikC: null, sicaklikNotu: not };
    }
    return { gucW: taze.gucW, gucNotu: taze.gucW === null ? 'bu işlemci güç ölçümü bildirmiyor' : null, sicaklikC: taze.sicaklik.c, sicaklikNotu: taze.sicaklik.not };
  }

  private baslat(): void {
    if (this.surec || Date.now() < this.yenidenZamani) return;
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SAYAC_BETIGI, 'utf16le').toString('base64')], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, YONGA_EBEVEYN: String(process.pid) },
    });
    this.surec = c;
    let tampon = '';
    c.stdout!.setEncoding('utf8');
    c.stdout!.on('data', (d: string) => {
      tampon += d;
      let i: number;
      while ((i = tampon.indexOf('\n')) >= 0) {
        this.satir(tampon.slice(0, i));
        tampon = tampon.slice(i + 1);
      }
    });
    const bitti = (neden: string) => {
      if (this.surec !== c) return;
      this.surec = null;
      this.hata = neden;
      this.yenidenZamani = Date.now() + 30_000;
    };
    c.on('error', () => bitti('sayaçlar okunamadı'));
    c.on('exit', () => bitti('sayaçlar okunamadı'));
  }

  private satir(s: string): void {
    try {
      const j = JSON.parse(s) as { guc?: unknown; isi?: unknown };
      const dizi = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]);
      const guc = dizi(j.guc).filter((x): x is number => typeof x === 'number');
      const isi = dizi(j.isi).map((x) => {
        const o = x as { ad?: string; k?: number };
        return { ad: String(o.ad), c: Number(o.k) / 10 - 273.15 };
      });
      const topla = guc.reduce((a, b) => a + b, 0) / 1000;
      this.son = { zaman: Date.now(), gucW: guc.length && topla > 0 ? Math.round(topla * 10) / 10 : null, sicaklik: this.secici.ekle(isi, Date.now()) };
      this.hata = null;
    } catch {
      /* yarım satır */
    }
  }

  kapat(): void {
    if (this.durdurucu) clearTimeout(this.durdurucu);
    this.durdurucu = null;
    const c = this.surec;
    this.surec = null;
    this.son = null;
    c?.kill();
  }
}

/** İki `os.cpus()` örneği arasındaki toplam kullanım (%). */
export function cpuKullanimi(once: os.CpuInfo[], sonra: os.CpuInfo[]): number | null {
  let bos = 0;
  let toplam = 0;
  sonra.forEach((c, i) => {
    const o = once[i]?.times;
    if (!o) return;
    const t = c.times;
    bos += t.idle - o.idle;
    toplam += t.user + t.nice + t.sys + t.idle + t.irq - (o.user + o.nice + o.sys + o.idle + o.irq);
  });
  return toplam > 0 ? Math.min(100, Math.max(0, Math.round((1 - bos / toplam) * 100))) : null;
}

export class Izleme {
  private readonly o: { nvidiaSmi: string; diskPath: string };
  private readonly sayac = new CpuSayaclari();
  private cpuOnce: { zaman: number; cpus: os.CpuInfo[] } | null = null;
  private onbellek: { zaman: number; deger: Promise<Omit<CanliOlcum, 'guc'>> } | null = null;

  constructor(o: { nvidiaSmi: string; diskPath: string }) {
    this.o = o;
  }

  /** Aynı anda izleyen birkaç kişi ölçümü çoğaltmaz (1 sn önbellek). */
  oku(): Promise<Omit<CanliOlcum, 'guc'>> {
    if (!this.onbellek || Date.now() - this.onbellek.zaman > 1000) this.onbellek = { zaman: Date.now(), deger: this.olc() };
    return this.onbellek.deger;
  }

  gpular(): Promise<{ gpular: GpuOlcumu[]; hata: string | null }> {
    return new Promise((resolve) => {
      execFile(this.o.nvidiaSmi, [`--query-gpu=${GPU_ALANLARI}`, '--format=csv,noheader,nounits'], { timeout: 4000, windowsHide: true, encoding: 'utf8' }, (err, out) => {
        const gpular = err ? [] : gpuOlcumleri(out);
        resolve({ gpular, hata: gpular.length ? null : 'NVIDIA ekran kartı bulunamadı' });
      });
    });
  }

  private async kullanim(): Promise<number | null> {
    // İlk istekte (ya da uzun aradan sonra) kısa bir aralık ölçülür; sonrakilerde iki istek arası ortalama.
    if (!this.cpuOnce || Date.now() - this.cpuOnce.zaman > 10_000) {
      this.cpuOnce = { zaman: Date.now(), cpus: os.cpus() };
      await new Promise((r) => setTimeout(r, 300));
    }
    const simdi = os.cpus();
    const v = cpuKullanimi(this.cpuOnce.cpus, simdi);
    this.cpuOnce = { zaman: Date.now(), cpus: simdi };
    return v;
  }

  private async olc(): Promise<Omit<CanliOlcum, 'guc'>> {
    const [gpu, kullanimYuzde] = await Promise.all([this.gpular(), this.kullanim()]);
    const cpus = os.cpus();
    return {
      zaman: new Date().toISOString(),
      cpu: { ad: cpus[0]?.model.trim() ?? 'bilinmiyor', izlek: cpus.length, kullanimYuzde, ...this.sayac.oku() },
      ramToplamMiB: Math.floor(os.totalmem() / 1048576),
      ramBosMiB: Math.floor(os.freemem() / 1048576),
      gpular: gpu.gpular,
      gpuHata: gpu.hata,
      disk: diskBilgisi(this.o.diskPath),
      sistemCalismaSn: Math.floor(os.uptime()),
      gatewayCalismaSn: Math.floor(process.uptime()),
    };
  }

  kapat(): void {
    this.sayac.kapat();
  }
}
