// Görsel üretimi (metinden görsel): stable-diffusion.cpp'nin sd-cli programı her istekte ayrı süreç olarak çalışır.
//
// Plan: kurulumun yazdığı sunucu\motor\plan.json'daki "gorsel" bölümü (cfg.gorselPlan):
//   { modelId, modelAdi, program: "${motor}\\gorsel\\sd-cli.exe", dosyalar: { model, metinKodlayici, vae },
//     varsayilan: { adim, cfg, genislik, yukseklik }, gerekenVramMiB, ek: [ek argümanlar] }
// ${motor} = kurulu motor klasörü (denetleyici YONGA_MOTOR_DIR ile verir). Dosyalar yoksa görsel üretimi kapalıdır;
// sohbet bundan etkilenmez.
//
// GPU paylaşımı: dil modeli (llama.cpp router) GPU'yu doldurur (8 GB kartta ~7.7 GB). Boş bellek görsel modeline
// yetmiyorsa aynı bilgisayardaki router'ların kuyruğunda "özel" yer alınır (çalışan sohbet istekleri biter, yenileri
// bekler), router'daki modeller boşaltılır, görsel üretilir, sonra modeller arka planda yeniden yüklenir.
// Aynı anda tek görsel üretilir; sıradakiler bekler.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GorselAsamasi, GorselBoyutu, GorselUretimDurumu } from '@yonga/protocol';
import type { GatewayConfig } from './config.ts';
import type { BackendRegistry, BackendRow } from './backends.ts';
import { headersFor } from './backends.ts';
import type { IstekKimligi } from './kuyruk.ts';
import { loadedModels, rootOf } from './baglam.ts';

export interface GorselPlani {
  modelId: string;
  modelAdi: string;
  program: string;
  dosyalar: { model: string; metinKodlayici?: string | null; vae?: string | null };
  varsayilan?: { adim?: number; cfg?: number; genislik?: number; yukseklik?: number };
  gerekenVramMiB?: number;
  ek?: string[];
  /** Programdan hemen sonra verilecek argümanlar (ör. program node.exe ise betik yolu; testlerde sahte sd-cli). */
  onArgumanlar?: string[];
}

export const BOYUTLAR: GorselBoyutu[] = [
  { ad: 'kare', etiket: 'Kare 1024×1024', genislik: 1024, yukseklik: 1024 },
  { ad: 'yatay', etiket: 'Yatay 1216×832', genislik: 1216, yukseklik: 832 },
  { ad: 'dikey', etiket: 'Dikey 832×1216', genislik: 832, yukseklik: 1216 },
  { ad: 'genis', etiket: 'Geniş 1344×768', genislik: 1344, yukseklik: 768 },
  { ad: 'kucuk', etiket: 'Küçük 768×768 (hızlı)', genislik: 768, yukseklik: 768 },
];

export interface GorselIlerleme {
  asama: GorselAsamasi;
  mesaj: string;
  adim: number | null;
  toplam: number | null;
}

export interface UretimIstegi {
  istem: string;
  genislik: number;
  yukseklik: number;
  adim?: number;
  tohum?: number;
  kim?: IstekKimligi;
}

export interface UretimSonucu {
  png: Buffer;
  tohum: number;
  adim: number;
  sureMs: number;
  cihaz: string;
}

export class GorselHatasi extends Error {}

const LOCAL = /^https?:\/\/(127\.\d+\.\d+\.\d+|localhost|\[::1\])(:\d+)?/i;

/** sd-cli --list-devices çıktısından kullanılacak cihaz: ayrık GPU (NVIDIA/AMD) önce, yoksa ilk GPU, yoksa CPU. */
export function cihazSec(listeMetni: string): string | null {
  const cihazlar = listeMetni
    .split(/\r?\n/)
    .map((l) => l.split('\t'))
    .filter((p) => p.length >= 2 && /^[A-Za-z]+\d*$/.test(p[0]!.trim()))
    .map((p) => ({ ad: p[0]!.trim(), aciklama: p.slice(1).join(' ').trim() }));
  const gpu = cihazlar.filter((c) => !/^cpu$/i.test(c.ad));
  return (
    gpu.find((c) => /nvidia|geforce|rtx|quadro/i.test(c.aciklama))?.ad ??
    gpu.find((c) => /amd|radeon/i.test(c.aciklama))?.ad ??
    gpu.find((c) => !/intel|uhd|iris|llvmpipe|microsoft basic/i.test(c.aciklama))?.ad ??
    gpu[0]?.ad ??
    null
  );
}

/** sd-cli çıktı satırından ilerleme. */
export function ilerlemeOku(satir: string): GorselIlerleme | null {
  const adim = /\|\s*(\d+)\/(\d+)\s*-\s*[\d.]+\s*(?:s\/it|it\/s)/.exec(satir) ?? /(?:^|\s)(\d+)\/(\d+)\s*-\s*[\d.]+(?:s\/it|it\/s)/.exec(satir);
  if (adim) {
    const n = Number(adim[1]);
    const t = Number(adim[2]);
    if (t > 0 && n <= t) return { asama: 'uretim', mesaj: `Görsel oluşturuluyor: adım ${n}/${t}`, adim: n, toplam: t };
  }
  if (/decod(e|ing)\b.*latent|vae.*decod|decode_first_stage|computing vae decode/i.test(satir)) {
    return { asama: 'cozme', mesaj: 'Görsel çözülüyor (VAE)…', adim: null, toplam: null };
  }
  if (/get_learned_condition|text encod|conditioner|encode_prompt|computing condition/i.test(satir)) {
    return { asama: 'hazirlik', mesaj: 'İstem kodlanıyor…', adim: null, toplam: null };
  }
  if (/loading|load model|loaded|alloc/i.test(satir)) return { asama: 'hazirlik', mesaj: 'Görsel modeli yükleniyor…', adim: null, toplam: null };
  return null;
}

function bosVramMiB(nvidiaSmi: string): Promise<number | null> {
  return new Promise((resolve) => {
    execFile(nvidiaSmi, ['--query-gpu=memory.free', '--format=csv,noheader,nounits'], { timeout: 3000, windowsHide: true, encoding: 'utf8' }, (err, out) => {
      if (err) return resolve(null);
      const n = out
        .split(/\r?\n/)
        .map((l) => Number(l.trim()))
        .filter((x) => Number.isFinite(x) && x > 0);
      resolve(n.length ? Math.max(...n) : null);
    });
  });
}

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class GorselUretici {
  private readonly cfg: GatewayConfig;
  private readonly registry: BackendRegistry;
  private readonly log: (m: string) => void;
  private planOnbellek: { anahtar: string; zaman: number; plan: GorselPlani | null; neden: string | null } | null = null;
  private cihaz: { program: string; ad: string | null } | null = null;
  /** Sıra: aynı anda tek üretim. */
  private zincir: Promise<void> = Promise.resolve();
  private bekleyen = 0;
  private calisan: ChildProcess | null = null;
  private calisiyor = false;

  constructor(cfg: GatewayConfig, registry: BackendRegistry, log: (m: string) => void = () => {}) {
    this.cfg = cfg;
    this.registry = registry;
    this.log = log;
  }

  /**
   * Kurulu motor klasörü: denetleyicinin verdiği YONGA_MOTOR_DIR; yoksa (eski denetleyici, elle başlatma) kurulum
   * düzeninden <kök>\motor\aktif okunur. Motor güncellenince yeni klasör de böyle bulunur.
   */
  private motorKlasoru(): string {
    if (this.cfg.motorDir) return this.cfg.motorDir;
    const kok = path.join(path.dirname(this.cfg.supervisorDir), 'motor');
    try {
      const v = readFileSync(path.join(kok, 'aktif'), 'utf8').trim();
      if (v && !/[\\/]|\.\./.test(v)) return path.join(kok, v);
    } catch {
      /* motor kurulu değil */
    }
    return path.join(kok, '(motor klasörü bilinmiyor)');
  }

  private coz(s: string, motor: string): string {
    return s.replace(/\$\{motor\}/g, motor);
  }

  /** Planı okur (dosya değişince ya da 30 sn'de bir yeniden: model dosyaları sonradan eklenebilir/silinebilir), dosyaları denetler. */
  plan(): { plan: GorselPlani | null; neden: string | null } {
    const f = this.cfg.gorselPlan;
    const motor = this.motorKlasoru();
    let anahtar = 'yok';
    try {
      const st = statSync(f);
      anahtar = `${st.mtimeMs}:${st.size}:${motor}`;
    } catch {
      /* plan yok */
    }
    if (this.planOnbellek?.anahtar === anahtar && Date.now() - this.planOnbellek.zaman < 30_000) return this.planOnbellek;
    let sonuc: { plan: GorselPlani | null; neden: string | null };
    if (anahtar === 'yok') {
      sonuc = { plan: null, neden: 'Görsel üretimi kurulu değil (model planı bulunamadı).' };
    } else {
      try {
        const j = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) as { gorsel?: GorselPlani | null; gorselEksik?: string[] };
        const g = j.gorsel;
        if (!g || typeof g.program !== 'string' || !g.dosyalar?.model) {
          const eksik = Array.isArray(j.gorselEksik) && j.gorselEksik.length ? ` Eksik dosyalar: ${j.gorselEksik.join(', ')}.` : '';
          sonuc = { plan: null, neden: `Görsel üretimi modeli kurulu değil.${eksik}` };
        } else {
          const plan: GorselPlani = {
            ...g,
            program: this.coz(g.program, motor),
            dosyalar: {
              model: this.coz(g.dosyalar.model, motor),
              metinKodlayici: g.dosyalar.metinKodlayici ? this.coz(g.dosyalar.metinKodlayici, motor) : null,
              vae: g.dosyalar.vae ? this.coz(g.dosyalar.vae, motor) : null,
            },
          };
          const yok = [plan.program, plan.dosyalar.model, plan.dosyalar.metinKodlayici, plan.dosyalar.vae].filter((x): x is string => !!x && !existsSync(x));
          sonuc = yok.length
            ? { plan: null, neden: `Görsel üretimi için gereken dosyalar bulunamadı: ${yok.map((y) => path.basename(y)).join(', ')}.` }
            : { plan, neden: null };
        }
      } catch (err) {
        sonuc = { plan: null, neden: `Görsel üretimi planı okunamadı: ${(err as Error).message}` };
      }
    }
    this.planOnbellek = { anahtar, zaman: Date.now(), ...sonuc };
    return sonuc;
  }

  durum(): GorselUretimDurumu {
    const { plan, neden } = this.plan();
    return {
      kullanilabilir: plan !== null,
      neden,
      model: plan?.modelAdi ?? null,
      boyutlar: BOYUTLAR,
      varsayilanAdim: plan?.varsayilan?.adim ?? 8,
      mesgul: this.calisiyor || this.bekleyen > 0,
    };
  }

  /** sd-cli'nin göreceği cihazlardan kullanılacak olan (bir kez sorulur). */
  private async cihazBul(program: string): Promise<string | null> {
    if (this.cihaz?.program === program) return this.cihaz.ad;
    const ad = await new Promise<string | null>((resolve) => {
      execFile(program, [...(this.planOnbellek?.plan?.onArgumanlar ?? []), '--list-devices'], { timeout: 30_000, windowsHide: true, encoding: 'utf8', cwd: path.dirname(program) }, (err, out, errOut) => {
        resolve(cihazSec(`${out ?? ''}\n${errOut ?? ''}`));
      });
    });
    this.cihaz = { program, ad };
    return ad;
  }

  /** Aynı bilgisayardaki router'lar (GPU'yu paylaşanlar): kök → anahtar. */
  private yerelRouterlar(): Map<string, BackendRow> {
    const out = new Map<string, BackendRow>();
    for (const r of this.registry.rows()) {
      if (!r.enabled || !LOCAL.test(r.base_url)) continue;
      const kok = rootOf(r.base_url);
      if (!out.has(kok)) out.set(kok, r);
    }
    return out;
  }

  /**
   * Görsel üretir. ilerleme: aşama bildirimleri. signal iptal edilirse süreç sonlandırılır.
   * Hata: GorselHatasi (kullanıcıya gösterilecek ileti).
   */
  async uret(istek: UretimIstegi, signal: AbortSignal, ilerleme: (i: GorselIlerleme) => void): Promise<UretimSonucu> {
    const { plan, neden } = this.plan();
    if (!plan) throw new GorselHatasi(neden ?? 'Görsel üretimi kullanılamıyor.');
    // Sıra
    this.bekleyen++;
    const onceki = this.zincir;
    let bitti!: () => void;
    this.zincir = new Promise<void>((r) => (bitti = r));
    try {
      if (this.calisiyor || this.bekleyen > 1) ilerleme({ asama: 'sira', mesaj: 'Sırada bekleniyor: başka bir görsel üretiliyor.', adim: null, toplam: null });
      await Promise.race([
        onceki,
        new Promise<void>((_, rej) => {
          if (signal.aborted) rej(signal.reason);
          signal.addEventListener('abort', () => rej(signal.reason ?? new Error('iptal')), { once: true });
        }),
      ]);
    } catch (err) {
      this.bekleyen--;
      // Sıradaki bizi beklemesin: öncekinin bitişine bağlan.
      void onceki.then(bitti);
      throw err;
    }
    this.bekleyen--;
    this.calisiyor = true;
    try {
      return await this.calistir(plan, istek, signal, ilerleme);
    } finally {
      this.calisiyor = false;
      bitti();
    }
  }

  private async calistir(plan: GorselPlani, istek: UretimIstegi, signal: AbortSignal, ilerleme: (i: GorselIlerleme) => void): Promise<UretimSonucu> {
    const t0 = Date.now();
    const adim = Math.min(50, Math.max(1, Math.round(istek.adim ?? plan.varsayilan?.adim ?? 8)));
    const tohum = istek.tohum !== undefined && Number.isInteger(istek.tohum) && istek.tohum >= 0 ? istek.tohum : Math.floor(Math.random() * 2_147_483_647);
    ilerleme({ asama: 'hazirlik', mesaj: 'Görsel üretimi hazırlanıyor…', adim: null, toplam: null });
    const cihaz = await this.cihazBul(plan.program);

    // GPU'da yer: gerekiyorsa aynı bilgisayardaki router'ların modelleri boşaltılır.
    const gereken = plan.gerekenVramMiB ?? 6500;
    const birakicilar: (() => void)[] = [];
    const yenidenYukle: { kok: string; r: BackendRow; model: string }[] = [];
    try {
      const bos = await bosVramMiB(this.cfg.nvidiaSmi);
      const routerlar = this.yerelRouterlar();
      if (cihaz !== null && !/^cpu$/i.test(cihaz) && routerlar.size && (bos === null || bos < gereken)) {
        ilerleme({ asama: 'hazirlik', mesaj: 'GPU belleği dil modelinden boşaltılıyor (sohbet istekleri kısa süre bekler)…', adim: null, toplam: null });
        for (const [kok, r] of routerlar) {
          const yuklu = await loadedModels(kok, r.api_key, 3000);
          if (yuklu === null) continue; // router değil: modelini boşaltamayız
          const birak = await this.registry.kuyruk.acquire({
            hat: kok,
            sunucu: -1,
            model: 'görsel üretimi',
            limit: 0,
            oncelik: 'etkilesimli',
            signal,
            ozel: true,
            bekliyor: (sebep) => ilerleme({ asama: 'sira', mesaj: sebep, adim: null, toplam: null }),
            kim: istek.kim,
          });
          birakicilar.push(birak);
          for (const model of await loadedModels(kok, r.api_key, 3000) ?? yuklu) {
            try {
              const res = await fetch(`${kok}/models/unload`, { method: 'POST', headers: headersFor(r), body: JSON.stringify({ model }), signal: AbortSignal.timeout(30_000) });
              await res.body?.cancel();
              if (res.ok) yenidenYukle.push({ kok, r, model });
            } catch (err) {
              this.log(`${kok} ${model} boşaltılamadı: ${(err as Error).message}`);
            }
          }
        }
        // Bellek gerçekten boşalana kadar (en çok ~15 sn)
        for (let i = 0; i < 30 && yenidenYukle.length; i++) {
          const b = await bosVramMiB(this.cfg.nvidiaSmi);
          if (b === null || b >= gereken) break;
          await bekle(500);
        }
      }

      if (signal.aborted) throw signal.reason ?? new Error('iptal');
      const tmp = path.join(os.tmpdir(), `yonga-gorsel-${randomUUID()}`);
      mkdirSync(tmp, { recursive: true });
      const istemDosyasi = path.join(tmp, 'istem.txt');
      const cikti = path.join(tmp, 'cikti.png');
      writeFileSync(istemDosyasi, istek.istem, 'utf8');
      const args = [
        ...(plan.onArgumanlar ?? []),
        '--diffusion-model', plan.dosyalar.model,
        ...(plan.dosyalar.metinKodlayici ? ['--llm', plan.dosyalar.metinKodlayici] : []),
        ...(plan.dosyalar.vae ? ['--vae', plan.dosyalar.vae] : []),
        '--prompt-file', istemDosyasi,
        '-o', cikti,
        '-W', String(istek.genislik),
        '-H', String(istek.yukseklik),
        '--steps', String(adim),
        '--cfg-scale', String(plan.varsayilan?.cfg ?? 1),
        '-s', String(tohum),
        '--offload-to-cpu',
        '--disable-image-metadata',
        ...(cihaz ? ['--backend', cihaz] : []),
        ...(plan.ek ?? []),
      ];
      try {
        await this.surec(plan.program, args, signal, (satir) => {
          const i = ilerlemeOku(satir);
          if (i) ilerleme(i.asama === 'uretim' ? { ...i, toplam: i.toplam ?? adim } : i);
        });
        if (!existsSync(cikti)) throw new GorselHatasi('Görsel üretildi ama çıktı dosyası bulunamadı.');
        const png = readFileSync(cikti);
        ilerleme({ asama: 'bitti', mesaj: 'Görsel hazır.', adim: null, toplam: null });
        return { png, tohum, adim, sureMs: Date.now() - t0, cihaz: cihaz ?? 'CPU' };
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    } finally {
      for (const b of birakicilar) b();
      // Boşaltılan modeller arka planda yeniden yüklenir (bir sonraki sohbet beklemesin).
      for (const y of yenidenYukle) {
        void fetch(`${y.kok}/models/load`, { method: 'POST', headers: headersFor(y.r), body: JSON.stringify({ model: y.model }), signal: AbortSignal.timeout(600_000) })
          .then((res) => res.body?.cancel())
          .catch((err) => this.log(`${y.kok} ${y.model} yeniden yüklenemedi: ${(err as Error).message}`));
      }
    }
  }

  private surec(program: string, args: string[], signal: AbortSignal, satir: (s: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const c = spawn(program, args, { cwd: path.dirname(program), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.calisan = c;
      const son: string[] = [];
      let kalan = '';
      const oku = (b: Buffer) => {
        const metin = kalan + b.toString('utf8');
        const parcalar = metin.split(/\r|\n/);
        kalan = parcalar.pop() ?? '';
        for (const p of parcalar) {
          if (!p.trim()) continue;
          son.push(p);
          if (son.length > 40) son.shift();
          satir(p);
        }
      };
      c.stdout.on('data', oku);
      c.stderr.on('data', oku);
      const zaman = setTimeout(() => {
        c.kill();
        reject(new GorselHatasi(`Görsel üretimi ${this.cfg.gorselZamanAsimiSn} sn içinde bitmedi.`));
      }, this.cfg.gorselZamanAsimiSn * 1000);
      const iptal = () => c.kill();
      signal.addEventListener('abort', iptal, { once: true });
      c.on('error', (err) => {
        clearTimeout(zaman);
        signal.removeEventListener('abort', iptal);
        this.calisan = null;
        reject(new GorselHatasi(`Görsel üretim programı çalıştırılamadı: ${err.message}`));
      });
      c.on('close', (code) => {
        clearTimeout(zaman);
        signal.removeEventListener('abort', iptal);
        this.calisan = null;
        if (signal.aborted) return reject(signal.reason ?? new Error('iptal'));
        if (code === 0) return resolve();
        const ipucu = son.filter((s) => /error|fail|out of memory|alloc|not found|cannot|unable/i.test(s)).slice(-4);
        const bellek = son.some((s) => /out of memory|ErrorOutOfDeviceMemory|failed to allocate/i.test(s));
        reject(
          new GorselHatasi(
            bellek
              ? 'GPU belleği yetmedi. Daha küçük boyut seçin ya da GPU\'yu kullanan diğer programları kapatın.'
              : `Görsel üretimi başarısız (çıkış kodu ${code}). ${(ipucu.length ? ipucu : son.slice(-3)).join(' | ').slice(0, 600)}`,
          ),
        );
      });
    });
  }

  /** Gateway kapanırken süren üretimi sonlandırır. */
  kapat(): void {
    this.calisan?.kill();
  }
}
