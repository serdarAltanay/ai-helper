// İsteğe bağlı güç sınırı (Yönetim → İzleme). Kurulumda kapalıdır; yönetici kaydırıcıyı çekene kadar hiçbir şey
// değiştirilmez.
//
//   CPU  Windows güç planının "en yüksek işlemci durumu" (%). Watt sınırı Windows'ta sürücüsüz verilemez; ölçülen watt
//        yanında gösterilir. %100'ün altında turbo kapanır.
//   GPU  nvidia-smi -pl (watt), sürücünün bildirdiği en az–en çok aralığında.
//
// Önceki değerler ilk değişiklikte saklanır, sınır kaldırılınca geri yazılır. GPU sınırı bilgisayar yeniden başlayınca
// sıfırlandığından etkin sınır Gateway açılışında yeniden uygulanır. Her değişiklik okunarak doğrulanır.
//
// Hizmet hesabı (NETWORK SERVICE) bu ayarlara yetkili olmayabilir. Yönetici `yonga-kurulum guc-yetkisi` ile dar yetkili
// bir yardımcı görev kurduysa istek ona iletilir (packages/kurulum/src/guc.ts); yoksa hangi komutun gerektiği söylenir.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GpuOlcumu, GucDurumu, GucSiniri } from '@yonga/protocol';
import { getSetting, setSetting, type Db } from './db.ts';

export const GUC_GOREVI = 'Yonga Guc';
export const GUC_ISTEGI = 'guc-istek.json';
const AYAR = 'guc';
const CPU_EN_AZ = 30;

interface CpuDegerleri {
  plan: string;
  ac: number;
  dc: number;
  /** Verimlilik sınıfı 1 (hibrit işlemciler); yoksa null. */
  ac1: number | null;
  dc1: number | null;
}
interface Kayit {
  cpu: { yuzde: number; onceki: CpuDegerleri } | null;
  gpu: Record<string, { watt: number; onceki: number }>;
}
export type Calistir = (dosya: string, args: string[]) => Promise<{ ok: boolean; cikti: string }>;

const sistem = (ad: string) => path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ad);
const calistirici: Calistir = (dosya, args) =>
  new Promise((resolve) => {
    execFile(dosya, args, { timeout: 10_000, windowsHide: true, encoding: 'utf8' }, (err, out, hata) => resolve({ ok: !err, cikti: `${out}${hata}`.trim() }));
  });

export class GucHatasi extends Error {}

/** `powercfg /qh` çıktısı dile göre değişir; son iki onaltılık değer AC ve DC ayarıdır. */
export function powercfgDegerleri(cikti: string): { ac: number; dc: number } | null {
  const v = [...cikti.matchAll(/0x([0-9a-f]{8})/gi)].map((m) => Number.parseInt(m[1]!, 16));
  return v.length >= 5 ? { ac: v.at(-2)!, dc: v.at(-1)! } : null;
}

export class GucYonetimi {
  private readonly db: Db;
  private readonly o: { nvidiaSmi: string; supervisorDir: string; gpular: () => Promise<{ gpular: GpuOlcumu[] }>; calistir?: Calistir; beklemeMs?: number };
  private readonly calistir: Calistir;
  private sira: Promise<unknown> = Promise.resolve();
  private cpuOnbellek: { zaman: number; deger: CpuDegerleri | null } | null = null;

  constructor(db: Db, o: GucYonetimi['o']) {
    this.db = db;
    this.o = o;
    this.calistir = o.calistir ?? calistirici;
  }

  private kayit(): Kayit {
    try {
      const k = JSON.parse(getSetting(this.db, AYAR) ?? '') as Kayit;
      return { cpu: k.cpu ?? null, gpu: k.gpu ?? {} };
    } catch {
      return { cpu: null, gpu: {} };
    }
  }

  private kaydet(k: Kayit): void {
    setSetting(this.db, AYAR, JSON.stringify(k));
  }

  private async cpuOku(taze = false): Promise<CpuDegerleri | null> {
    if (!taze && this.cpuOnbellek && Date.now() - this.cpuOnbellek.zaman < 15_000) return this.cpuOnbellek.deger;
    const pc = sistem('powercfg.exe');
    const [plan, bir, iki] = await Promise.all([
      this.calistir(pc, ['/getactivescheme']),
      this.calistir(pc, ['/qh', 'SCHEME_CURRENT', 'SUB_PROCESSOR', 'PROCTHROTTLEMAX']),
      this.calistir(pc, ['/qh', 'SCHEME_CURRENT', 'SUB_PROCESSOR', 'PROCTHROTTLEMAX1']),
    ]);
    const kimlik = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(plan.cikti)?.[0];
    const a = bir.ok ? powercfgDegerleri(bir.cikti) : null;
    const b = iki.ok ? powercfgDegerleri(iki.cikti) : null;
    const deger = kimlik && a ? { plan: kimlik.toLowerCase(), ...a, ac1: b?.ac ?? null, dc1: b?.dc ?? null } : null;
    this.cpuOnbellek = { zaman: Date.now(), deger };
    return deger;
  }

  async durum(gpular: GpuOlcumu[]): Promise<GucDurumu> {
    const k = this.kayit();
    const c = process.platform === 'win32' || this.o.calistir ? await this.cpuOku() : null;
    const cpu: GucSiniri = {
      destek: c !== null,
      neden: c ? null : 'Windows güç planı okunamadı.',
      aktif: k.cpu !== null,
      deger: k.cpu?.yuzde ?? null,
      simdiki: c?.ac ?? null,
      enAz: CPU_EN_AZ,
      enCok: 100,
      varsayilan: k.cpu?.onceki.ac ?? c?.ac ?? 100,
      birim: '%',
    };
    const gpu: Record<string, GucSiniri> = {};
    for (const g of gpular) {
      const destek = g.gucSiniriW !== null && g.gucEnAzW !== null && g.gucEnCokW !== null && g.gucEnCokW > g.gucEnAzW;
      const s = k.gpu[g.uuid];
      gpu[g.uuid] = {
        destek,
        neden: destek ? null : 'Bu ekran kartının sürücüsü güç sınırı değiştirmeyi desteklemiyor (dizüstü GPU’larda olağandır).',
        aktif: s !== undefined,
        deger: s?.watt ?? null,
        simdiki: g.gucSiniriW,
        enAz: Math.ceil(g.gucEnAzW ?? 0),
        enCok: Math.floor(g.gucEnCokW ?? 0),
        varsayilan: Math.round(s?.onceki ?? g.gucVarsayilanW ?? g.gucEnCokW ?? 0),
        birim: 'W',
      };
    }
    return { cpu, gpu };
  }

  /** Değişiklikler sırayla uygulanır. */
  private sirala<T>(f: () => Promise<T>): Promise<T> {
    const p = this.sira.then(f, f);
    this.sira = p.catch(() => {});
    return p;
  }

  /** `yuzde` null: sınırı kaldır, önceki değerlere dön. */
  cpuAyarla(yuzde: number | null): Promise<void> {
    return this.sirala(async () => {
      const k = this.kayit();
      const simdiki = await this.cpuOku(true);
      if (!simdiki) throw new GucHatasi('Windows güç planı okunamadı.');
      if (yuzde === null) {
        if (!k.cpu) return;
        await this.cpuYaz(k.cpu.onceki);
        this.kaydet({ ...k, cpu: null });
        return;
      }
      if (!Number.isInteger(yuzde) || yuzde < CPU_EN_AZ || yuzde > 100) throw new GucHatasi(`CPU sınırı %${CPU_EN_AZ}–100 arasında olmalı.`);
      const onceki = k.cpu?.onceki ?? simdiki;
      // Önce kayıt: yazma sırasında Gateway kapanırsa önceki değer kaybolmasın.
      this.kaydet({ ...k, cpu: { yuzde, onceki } });
      try {
        await this.cpuYaz(sinirla(simdiki, yuzde));
      } catch (err) {
        this.kaydet(k);
        throw err;
      }
    });
  }

  gpuAyarla(uuid: string, watt: number | null): Promise<void> {
    return this.sirala(async () => {
      const k = this.kayit();
      const g = (await this.o.gpular()).gpular.find((x) => x.uuid === uuid);
      if (!g) throw new GucHatasi('Ekran kartı bulunamadı.');
      if (g.gucSiniriW === null || g.gucEnAzW === null || g.gucEnCokW === null) throw new GucHatasi('Bu ekran kartının sürücüsü güç sınırı değiştirmeyi desteklemiyor.');
      const { [uuid]: eski, ...digerleri } = k.gpu;
      if (watt === null) {
        if (!eski) return;
        await this.gpuYaz(uuid, eski.onceki);
        this.kaydet({ ...k, gpu: digerleri });
        return;
      }
      if (!Number.isInteger(watt) || watt < g.gucEnAzW || watt > g.gucEnCokW) throw new GucHatasi(`GPU sınırı ${Math.ceil(g.gucEnAzW)}–${Math.floor(g.gucEnCokW)} W arasında olmalı.`);
      this.kaydet({ ...k, gpu: { ...k.gpu, [uuid]: { watt, onceki: eski?.onceki ?? Math.round(g.gucSiniriW) } } });
      try {
        await this.gpuYaz(uuid, watt);
      } catch (err) {
        this.kaydet(k);
        throw err;
      }
    });
  }

  /** Gateway açılışı: yalnızca yöneticinin etkinleştirdiği sınırlar yeniden uygulanır. */
  async acilista(gunluk: (s: string) => void): Promise<void> {
    const k = this.kayit();
    const dene = async (ad: string, f: () => Promise<void>) => {
      try {
        await f();
        gunluk(`güç sınırı yeniden uygulandı: ${ad}`);
      } catch (err) {
        gunluk(`güç sınırı uygulanamadı (${ad}): ${(err as Error).message}`);
      }
    };
    if (k.cpu) {
      const c = await this.cpuOku(true);
      if (c && c.ac !== k.cpu.yuzde) await dene(`CPU %${k.cpu.yuzde}`, () => this.sirala(() => this.cpuYaz(sinirla(c, k.cpu!.yuzde))));
    }
    if (Object.keys(k.gpu).length) {
      for (const g of (await this.o.gpular()).gpular) {
        const s = k.gpu[g.uuid];
        if (s && g.gucSiniriW !== null && Math.round(g.gucSiniriW) !== s.watt) await dene(`${g.ad} ${s.watt} W`, () => this.sirala(() => this.gpuYaz(g.uuid, s.watt)));
      }
    }
  }

  // ---------------------------------------------------------------- yazma ve doğrulama

  private async cpuYaz(d: CpuDegerleri): Promise<void> {
    const oldu = async () => {
      const c = await this.cpuOku(true);
      // Etkin plan arada değiştiyse yazılan plan etkin değildir; yazma çıkış koduyla değerlendirilir.
      return c !== null && (c.plan !== d.plan || (c.ac === d.ac && c.dc === d.dc));
    };
    const pc = sistem('powercfg.exe');
    const yaz = (tur: 'ac' | 'dc', ayar: string, v: number) => this.calistir(pc, [`/set${tur}valueindex`, d.plan, 'SUB_PROCESSOR', ayar, String(v)]);
    const etkinPlan = (await this.cpuOku(true))?.plan;
    const r = [await yaz('ac', 'PROCTHROTTLEMAX', d.ac), await yaz('dc', 'PROCTHROTTLEMAX', d.dc)];
    if (d.ac1 !== null) await yaz('ac', 'PROCTHROTTLEMAX1', d.ac1);
    if (d.dc1 !== null) await yaz('dc', 'PROCTHROTTLEMAX1', d.dc1);
    if (etkinPlan === d.plan) r.push(await this.calistir(pc, ['/setactive', d.plan]));
    if (r.every((x) => x.ok) && (await oldu())) return;
    await this.yardimciyla({ cpu: d }, oldu, r.find((x) => !x.ok)?.cikti ?? '');
  }

  private async gpuYaz(uuid: string, watt: number): Promise<void> {
    const oldu = async () => {
      const g = (await this.o.gpular()).gpular.find((x) => x.uuid === uuid);
      return g?.gucSiniriW !== null && g !== undefined && Math.round(g.gucSiniriW) === watt;
    };
    const r = await this.calistir(this.o.nvidiaSmi, ['-i', uuid, '-pl', String(watt)]);
    if (r.ok && (await oldu())) return;
    await this.yardimciyla({ gpu: { uuid, watt } }, oldu, r.cikti);
  }

  /** Doğrudan yazılamadı: yönetici yardımcı görevi kurduysa istek dosyası bırakılıp görev çalıştırılır. */
  private async yardimciyla(istek: { cpu?: CpuDegerleri; gpu?: { uuid: string; watt: number } }, oldu: () => Promise<boolean>, neden: string): Promise<void> {
    const st = sistem('schtasks.exe');
    if ((await this.calistir(st, ['/query', '/tn', GUC_GOREVI])).ok) {
      const dosya = path.join(this.o.supervisorDir, GUC_ISTEGI);
      writeFileSync(`${dosya}.tmp`, JSON.stringify({ kimlik: randomBytes(6).toString('hex'), ...istek }));
      renameSync(`${dosya}.tmp`, dosya);
      const r = await this.calistir(st, ['/run', '/tn', GUC_GOREVI]);
      if (r.ok) {
        const son = Date.now() + (this.o.beklemeMs ?? 12_000);
        while (Date.now() < son) {
          await new Promise((c) => setTimeout(c, 400));
          if (await oldu()) return;
        }
        throw new GucHatasi('Yardımcı görev çalıştı ama sınır değişmedi. Sunucuda "yonga-kurulum guc-yetkisi" ile görevi yenileyin.');
      }
      throw new GucHatasi(`Yardımcı görev başlatılamadı: ${r.cikti.slice(0, 200)}`);
    }
    throw new GucHatasi(
      `Gateway hizmetinin güç ayarını değiştirme yetkisi yok${neden ? ` (${neden.replace(/\s+/g, ' ').slice(0, 160)})` : ''}. Sunucuda yönetici olarak bir kez "yonga-kurulum guc-yetkisi" çalıştırın.`,
    );
  }
}

const sinirla = (c: CpuDegerleri, yuzde: number): CpuDegerleri => ({ plan: c.plan, ac: yuzde, dc: yuzde, ac1: c.ac1 === null ? null : yuzde, dc1: c.dc1 === null ? null : yuzde });
