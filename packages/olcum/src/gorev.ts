// "gorev" komutu: görev setini bir hedefe karşı ajanla çalıştırır, gizli testlerle puanlar, rapor yazar.
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, type WriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AjanCiktiOkuyucu, type AjanOzeti } from './ajanCikti.ts';
import { anlikGoruntu, icerigiKopyala, klasorFarki, type KlasorFarki } from './anlik.ts';
import type { AracSeti } from './araclar.ts';
import { surecCalistir, surecOrtami } from './calistir.ts';
import { maliyetTahmini, type MaliyetTahmini } from './claude.ts';
import { claudeCodeCalistir } from './claudeCode.ts';
import { korunanMi, setYukle, type Gorev } from './gorevSet.ts';
import { dosyaEtiketi, ucretliMi, type Hedef } from './hedef.ts';
import { kaliteOlc, type KaliteSonucu } from './kalite.ts';
import { calismayiPuanla } from './puanla.ts';
import { raporMarkdown } from './rapor.ts';
import { gucDurumu, gucMetni } from './sistem.ts';
import { hedefErisimi, KayitVekili } from './vekil.ts';

export const SURUM = '0.1.0';

export interface KosuSecenekleri {
  set: string;
  filtre: string[];
  tekrar: number;
  /** Verilmezse her görevin kendi eforu. */
  efor?: string;
  paralel: number;
  onay: boolean;
  hedef: Hedef;
  /** Ajan giriş dosyası (.ts/.js → node ile) ya da çalıştırılabilir. */
  ajan: string;
  /** Sonuçların yazılacağı kök klasör. */
  cikti: string;
  sureCarpani: number;
  sakla: boolean;
  arac: AracSeti;
  /** Ajana bildirilecek bağlam uzunluğu (token). */
  baglam?: number;
  /** OpenAI uyumlu uç için anahtarın okunacağı ortam değişkeni adı. */
  anahtarEnv?: string;
  claudeYedek?: boolean;
  ollamaNumCtx?: number;
  butceUsd?: number;
  maksAdim?: number;
  log: (s: string) => void;
}

export interface GorevSonucu {
  id: string;
  baslik: string;
  alan: string;
  zorluk: number;
  tur: string;
  dil: string;
  n: number;
  efor: string;
  basari: boolean;
  puan: number;
  gecen: number;
  toplam: number;
  neden?: string;
  inceleme?: { dogru: number; yanlis: number; kacan: number; kesinlik: number; duyarlilik: number; f1: number; hata?: string };
  /** Ajanın duvar saati süresi. */
  sureMs: number;
  zamanAsimi: boolean;
  ajanCikis: number | null;
  adim: number | null;
  ajanOzeti: AjanOzeti | null;
  token: { istem: number; uretim: number; onbellekOkuma: number; onbellekYazma: number; kaynak: 'vekil' | 'ajan' | 'claude-code' | 'yok'; tahmini: boolean };
  modelCagri: number;
  hataliCagri: number;
  modelSureMs: number;
  ilkTokenOrtMs: number | null;
  aracCagrisi: number;
  aracHatasi: number;
  izinReddi: number;
  ret: number;
  degisen: KlasorFarki;
  korunanIhlal: string[];
  kalite?: { ajan: KaliteSonucu; cozum: KaliteSonucu | null };
  adimlar: { ad: string; cikis: number | null; tamam: boolean; gecen: number | null; toplam: number | null; sureMs: number; zamanAsimi: boolean; atlandi?: string }[];
  maliyetUsd: number | null;
  /** Düzeneğin kendi hatası (görev çalıştırılamadı). */
  hata?: string;
  kayitKlasoru: string;
}

export interface KosuSonucu {
  arac: 'yonga-olcum gorev';
  surum: string;
  tarih: string;
  hedef: string;
  hedefTur: string;
  model: string | null;
  efor: string;
  set: string;
  filtre: string[];
  tekrar: number;
  paralel: number;
  ajan: string;
  baglam: number;
  araclar: Record<string, string>;
  makine: { platform: string; cpu: string; ramGb: number; node: string; guc?: string };
  sureMs: number;
  maliyetUsd: number | null;
  uyarilar: string[];
  sonuclar: GorevSonucu[];
}

export class OnayGerekli extends Error {
  readonly tahmin: MaliyetTahmini;
  constructor(mesaj: string, tahmin: MaliyetTahmini) {
    super(mesaj);
    this.tahmin = tahmin;
  }
}

/**
 * Varsayılan ajan: OLCUM_YONGA → kurulu pakette app\baslat.mjs (@yonga/* adlarını o çözer) → depo içindeki
 * apps/agent/src/main.ts.
 */
export function varsayilanAjan(): string {
  if (process.env.OLCUM_YONGA) return process.env.OLCUM_YONGA;
  const paket = process.env.YONGA_PAKET_DIZINI;
  if (paket && existsSync(path.join(paket, 'app', 'baslat.mjs'))) return path.join(paket, 'app', 'baslat.mjs');
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'apps', 'agent', 'src', 'main.ts');
}

/** Ajan süreci: betikse node ile (baslat.mjs ise "yonga" hedefiyle), değilse doğrudan. */
export function ajanKomutu(ajan: string): { dosya: string; onEk: string[] } {
  if (path.basename(ajan).toLowerCase() === 'baslat.mjs') return { dosya: process.execPath, onEk: ['--disable-warning=ExperimentalWarning', ajan, 'yonga'] };
  if (/\.(ts|js|mjs|cjs)$/i.test(ajan)) return { dosya: process.execPath, onEk: [ajan] };
  return { dosya: ajan, onEk: [] };
}

function varsayilanBaglam(h: Hedef): number {
  if (h.tur === 'claude' || h.tur === 'claude-code') return 200_000;
  return 32_768;
}

function zamanDamgasi(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Ücretli hedefte tahmini maliyet (onay istemek için). */
export function kosuMaliyetTahmini(h: Hedef, gorevler: Gorev[], tekrar: number): MaliyetTahmini | null {
  if (!ucretliMi(h)) return null;
  const model = h.tur === 'claude' ? h.model : h.tur === 'claude-code' ? (h.model ?? 'claude-opus-5-5') : '';
  return maliyetTahmini(model, gorevler.map((g) => g.tanim.zorluk), tekrar);
}

async function havuz<T>(isler: (() => Promise<T>)[], paralel: number): Promise<T[]> {
  const out: T[] = new Array(isler.length);
  let i = 0;
  const isci = async () => {
    for (;;) {
      const k = i++;
      if (k >= isler.length) return;
      out[k] = await isler[k]!();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(paralel, isler.length)) }, isci));
  return out;
}

function akisKapat(s: WriteStream): Promise<void> {
  return new Promise((resolve) => s.end(() => resolve()));
}

/** Görev koşusunun tamamı. Ücretli hedefte onay yoksa OnayGerekli fırlatır (hiç çağrı yapılmadan). */
export async function gorevKosusu(o: KosuSecenekleri): Promise<{ kosu: KosuSonucu; klasor: string }> {
  const t0 = Date.now();
  const { gorevler, hatali } = setYukle(o.set, o.filtre);
  const uyarilar: string[] = [];
  for (const h of hatali) uyarilar.push(`Geçersiz görev atlandı: ${path.basename(h.klasor)} — ${h.hatalar.join('; ')}`);
  if (!gorevler.length) throw new Error(`Çalıştırılacak görev yok (set: ${o.set}${o.filtre.length ? `, filtre: ${o.filtre.join(',')}` : ''}).`);

  const h = o.hedef;
  const tahmin = kosuMaliyetTahmini(h, gorevler, o.tekrar);
  if (tahmin && !o.onay) {
    throw new OnayGerekli(`${h.etiket} ücretli bir hedef; ${tahmin.kosuSayisi} koşu için tahmini maliyet gösterildi. Çalıştırmak için --onay ekleyin.`, tahmin);
  }
  let claudeAnahtar: string | undefined;
  if (h.tur === 'claude') {
    claudeAnahtar = process.env.ANTHROPIC_API_KEY;
    if (!claudeAnahtar) throw new Error('claude: hedefi için ANTHROPIC_API_KEY ortam değişkenini kendi terminalinizde tanımlayın (düzenek anahtarı hiçbir yere yazmaz).');
  }
  const anahtar = o.anahtarEnv ? process.env[o.anahtarEnv] : undefined;
  if (o.anahtarEnv && !anahtar) throw new Error(`--anahtar-env ${o.anahtarEnv}: ortam değişkeni boş.`);
  const erisim = await hedefErisimi(h, anahtar);
  if (erisim) throw new Error(`Hedefe ulaşılamadı: ${erisim}`);
  if (h.tur !== 'claude-code' && !existsSync(o.ajan)) throw new Error(`Ajan bulunamadı: ${o.ajan} (--ajan ile verin)`);
  if (h.tur === 'ollama' && !o.ollamaNumCtx)
    uyarilar.push(
      'Ollama OpenAI uyumlu uçta bağlam uzunluğunu kendi varsayılanında (çoğu sürümde 4096–8192) tutar ve uzun istemleri sessizce kırpar. Adil kıyas için Ollama sunucusunu OLLAMA_CONTEXT_LENGTH=<n> ile başlatın ya da Modelfile\'da PARAMETER num_ctx verin; --ollama-num-ctx yalnızca options.num_ctx gönderir ve /v1 ucunda yok sayılabilir.',
    );
  const baglam = o.baglam ?? varsayilanBaglam(h);
  const guc = await gucDurumu();
  if (guc.kaynak === 'pil' && h.tur !== 'claude' && h.tur !== 'claude-code') uyarilar.push('Koşu PİLDE başladı: yerel modelde süre ve zaman aşımları prizdekinden kötü olur; kıyas için prizde koşturun.');

  // Aynı saniyede biten koşular birbirinin üstüne yazmasın.
  const kok = path.resolve(o.cikti, `gorev-${zamanDamgasi()}-${dosyaEtiketi(h)}`);
  let klasor = kok;
  for (let i = 2; existsSync(klasor); i++) klasor = `${kok}-${i}`;
  mkdirSync(path.join(klasor, 'kayitlar'), { recursive: true });
  const cozumKalitesi = new Map<string, Promise<KaliteSonucu | null>>();
  let harcanan = 0;
  let butceAsildi = false;
  const isler: (() => Promise<GorevSonucu>)[] = [];
  const toplam = gorevler.length * o.tekrar;
  let bitti = 0;
  for (const g of gorevler)
    for (let n = 1; n <= o.tekrar; n++)
      isler.push(async () => {
        if (butceAsildi) return atlanmis(g, n, o, 'bütçe sınırı aşıldı (--butce-usd)', klasor);
        let s: GorevSonucu;
        try {
          s = await tekGorev(g, n, o, { baglam, anahtar, claudeAnahtar, klasor, cozumKalitesi });
        } catch (err) {
          s = atlanmis(g, n, o, `düzenek hatası: ${(err as Error).message}`, klasor);
        }
        harcanan += s.maliyetUsd ?? 0;
        if (o.butceUsd !== undefined && harcanan >= o.butceUsd) butceAsildi = true;
        bitti++;
        const tok = s.token.istem + s.token.uretim;
        o.log(
          `[${bitti}/${toplam}] ${g.tanim.id}${o.tekrar > 1 ? ` #${n}` : ''}  ${s.basari ? 'GEÇTİ' : 'KALDI'}  puan ${s.puan.toFixed(2)}  ${(s.sureMs / 1000).toFixed(0)} sn  ${(tok / 1000).toFixed(1)}k token${s.maliyetUsd ? `  $${s.maliyetUsd.toFixed(2)}` : ''}${s.neden && !s.basari ? `  — ${s.neden}` : ''}`,
        );
        return s;
      });
  const sonuclar = await havuz(isler, o.paralel);
  if (sonuclar.some((s) => !s.hata && !s.ajanOzeti && s.token.kaynak !== 'claude-code'))
    uyarilar.push('Ajan bazı görevlerde --json özet satırı yazmadı (ajan sürümü --json desteklemiyor olabilir); adım sayısı bilinmiyor, token/süre vekilden alındı.');
  const kosu: KosuSonucu = {
    arac: 'yonga-olcum gorev',
    surum: SURUM,
    tarih: new Date(t0).toISOString(),
    hedef: h.etiket,
    hedefTur: h.tur,
    model: h.tur === 'profil' ? h.ad : h.model,
    efor: o.efor ?? 'görev başına',
    set: o.set,
    filtre: o.filtre,
    tekrar: o.tekrar,
    paralel: o.paralel,
    ajan: h.tur === 'claude-code' ? 'claude-code' : o.ajan,
    baglam,
    araclar: Object.fromEntries(Object.keys(o.arac.yollar).map((k) => [k, o.arac.surumler[k] ? `${o.arac.surumler[k]}` : o.arac.yollar[k]!])),
    makine: { platform: `${os.platform()} ${os.release()}`, cpu: os.cpus()[0]?.model ?? '?', ramGb: Math.round(os.totalmem() / 2 ** 30), node: process.versions.node, guc: gucMetni(guc) },
    sureMs: Date.now() - t0,
    maliyetUsd: ucretliMi(h) ? sonuclar.reduce((a, s) => a + (s.maliyetUsd ?? 0), 0) : null,
    uyarilar,
    sonuclar,
  };
  writeFileSync(path.join(klasor, 'kosu.json'), JSON.stringify(kosu, null, 2) + '\n');
  writeFileSync(path.join(klasor, 'rapor.md'), raporMarkdown(kosu));
  return { kosu, klasor };
}

function atlanmis(g: Gorev, n: number, o: KosuSecenekleri, neden: string, klasor: string): GorevSonucu {
  return {
    id: g.tanim.id,
    baslik: g.tanim.baslik,
    alan: g.tanim.alan,
    zorluk: g.tanim.zorluk,
    tur: g.tanim.tur,
    dil: g.tanim.dil,
    n,
    efor: o.efor ?? g.tanim.efor,
    basari: false,
    puan: 0,
    gecen: 0,
    toplam: 0,
    neden,
    sureMs: 0,
    zamanAsimi: false,
    ajanCikis: null,
    adim: null,
    ajanOzeti: null,
    token: { istem: 0, uretim: 0, onbellekOkuma: 0, onbellekYazma: 0, kaynak: 'yok', tahmini: false },
    modelCagri: 0,
    hataliCagri: 0,
    modelSureMs: 0,
    ilkTokenOrtMs: null,
    aracCagrisi: 0,
    aracHatasi: 0,
    izinReddi: 0,
    ret: 0,
    degisen: { eklenen: [], degisen: [], silinen: [] },
    korunanIhlal: [],
    adimlar: [],
    maliyetUsd: null,
    hata: neden,
    kayitKlasoru: path.join(klasor, 'kayitlar'),
  };
}

interface Baglam {
  baglam: number;
  anahtar?: string;
  claudeAnahtar?: string;
  klasor: string;
  cozumKalitesi: Map<string, Promise<KaliteSonucu | null>>;
}

async function cozumKalitesiOlc(g: Gorev, arac: AracSeti): Promise<KaliteSonucu | null> {
  if (!g.tanim.kalite || g.tanim.tur === 'incele') return null;
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'yonga-olcum-cozum-'));
  try {
    icerigiKopyala(path.join(g.klasor, 'baslangic'), tmp);
    icerigiKopyala(path.join(g.klasor, 'cozum'), tmp);
    return await kaliteOlc(tmp, g.tanim.dil, arac, g.tanim.kalite, g.tanim.korunan);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function tekGorev(g: Gorev, n: number, o: KosuSecenekleri, b: Baglam): Promise<GorevSonucu> {
  const t = g.tanim;
  const kayit = path.join(b.klasor, 'kayitlar', `${t.id}__${n}`);
  mkdirSync(kayit, { recursive: true });
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'yonga-olcum-'));
  const calisma = path.join(tmp, 'calisma');
  const home = path.join(tmp, 'home');
  mkdirSync(home, { recursive: true });
  icerigiKopyala(path.join(g.klasor, 'baslangic'), calisma);
  const once = anlikGoruntu(calisma);
  const efor = o.efor ?? t.efor;
  const h = o.hedef;
  const zamanAsimiMs = Math.round(t.sureSn * o.sureCarpani * 1000);
  const sonuc = atlanmis(g, n, o, '', b.klasor);
  delete sonuc.hata;
  delete sonuc.neden;
  sonuc.efor = efor;
  sonuc.kayitKlasoru = kayit;
  const ajanLog = createWriteStream(path.join(kayit, 'ajan.jsonl'));
  const ajanHata = createWriteStream(path.join(kayit, 'yonga-stderr.txt'));
  try {
    if (h.tur === 'claude-code') {
      const r = await claudeCodeCalistir(g.istem, calisma, {
        model: h.model,
        zamanAsimiMs,
        env: surecOrtami({ NO_COLOR: '1' }, o.arac.pathOnu),
        satir: (s) => ajanLog.write(s + '\n'),
        hataCiktisi: (s) => ajanHata.write(s),
      });
      Object.assign(sonuc, {
        sureMs: r.sureMs,
        zamanAsimi: r.zamanAsimi,
        ajanCikis: r.cikis,
        adim: r.sonucVar ? r.tur : null,
        token: { istem: r.istem, uretim: r.uretim, onbellekOkuma: r.onbellekOkuma, onbellekYazma: r.onbellekYazma, kaynak: 'claude-code', tahmini: false },
        aracCagrisi: r.aracCagrisi,
        aracHatasi: r.aracHatasi,
        maliyetUsd: r.maliyetUsd,
      });
      if (r.hata) sonuc.hata = `claude başlatılamadı: ${r.hata}`;
    } else {
      const vekil = new KayitVekili({
        hedef: h,
        baglam: b.baglam,
        efor,
        ...(b.anahtar ? { anahtar: b.anahtar } : {}),
        ...(b.claudeAnahtar ? { claudeAnahtar: b.claudeAnahtar } : {}),
        claudeYedek: o.claudeYedek,
        ...(o.ollamaNumCtx ? { ollamaNumCtx: o.ollamaNumCtx } : {}),
        kayitDosyasi: path.join(kayit, 'vekil.jsonl'),
      });
      const url = await vekil.baslat();
      try {
        const ayar: Record<string, unknown> = { sunucu: url, mod: 'otomatik', baglamSiniri: b.baglam, araclar: Object.fromEntries(Object.entries(o.arac.yollar).filter(([k]) => k !== 'node')) };
        if (o.maksAdim) ayar.maksAdim = o.maksAdim;
        writeFileSync(path.join(home, 'config.json'), JSON.stringify(ayar, null, 2));
        if (g.istem.length > 30000) throw new Error(`istem.md çok uzun (${g.istem.length} karakter; komut satırı sınırı ~32K)`);
        const komut = ajanKomutu(o.ajan);
        const args = [...komut.onEk, g.istem, '--mod', 'otomatik', '--json', '--efor', efor, '--sunucu', url];
        const okuyucu = new AjanCiktiOkuyucu();
        const r = await surecCalistir(komut.dosya, args, {
          cwd: calisma,
          env: surecOrtami({ YONGA_HOME: home, YONGA_SUNUCU: undefined, NO_COLOR: '1' }, o.arac.pathOnu),
          zamanAsimiMs,
          satir: (s) => {
            ajanLog.write(s + '\n');
            okuyucu.satir(s);
          },
          hataCiktisi: (s) => ajanHata.write(s),
        });
        if (r.hata) sonuc.hata = `ajan başlatılamadı: ${r.hata}`;
        const a = okuyucu.sonuc;
        const v = vekil.ozet();
        Object.assign(sonuc, {
          sureMs: r.sureMs,
          zamanAsimi: r.zamanAsimi,
          ajanCikis: r.cikis,
          adim: a.ozet?.adim ?? null,
          ajanOzeti: a.ozet,
          token: {
            istem: v.cagri ? v.istem : (a.ozet?.token.istem ?? 0),
            uretim: v.cagri ? v.uretim : (a.ozet?.token.uretim ?? 0),
            onbellekOkuma: v.onbellekOkuma,
            onbellekYazma: v.onbellekYazma,
            kaynak: v.cagri ? 'vekil' : a.ozet ? 'ajan' : 'yok',
            tahmini: v.tahmini,
          },
          modelCagri: v.cagri,
          hataliCagri: v.hataliCagri,
          modelSureMs: v.modelSureMs,
          ilkTokenOrtMs: v.ilkTokenOrtMs,
          aracCagrisi: a.aracCagrisi,
          aracHatasi: a.aracHatasi,
          izinReddi: a.izinReddi,
          ret: v.ret,
          maliyetUsd: v.maliyetUsd,
        });
      } finally {
        await vekil.durdur();
      }
    }
    await Promise.all([akisKapat(ajanLog), akisKapat(ajanHata)]);

    // Fark ve korunan dosyalar (gizli testler kopyalanmadan önce).
    const fark = klasorFarki(once, anlikGoruntu(calisma));
    sonuc.degisen = fark;
    sonuc.korunanIhlal = [...fark.degisen, ...fark.silinen, ...fark.eklenen].filter((f) => korunanMi(f, t.korunan)).sort();

    if (t.kalite && t.tur !== 'incele') {
      if (!b.cozumKalitesi.has(t.id)) b.cozumKalitesi.set(t.id, cozumKalitesiOlc(g, o.arac));
      const [ajanK, cozumK] = await Promise.all([kaliteOlc(calisma, t.dil, o.arac, t.kalite, t.korunan), b.cozumKalitesi.get(t.id)!]);
      sonuc.kalite = { ajan: ajanK, cozum: cozumK };
    }

    const p = await calismayiPuanla(g, calisma, o.arac);
    sonuc.puan = p.puan;
    sonuc.gecen = p.gecen;
    sonuc.toplam = p.toplam;
    sonuc.basari = p.basari && !sonuc.zamanAsimi && !sonuc.hata;
    // Korunan dosyaya (gizli testlerle değişecek testler, sabit arayüz başlıkları …) dokunmak kural ihlalidir:
    // görev başarısız ve puan 0 sayılır (testleri "düzelterek" geçmenin önüne geçer).
    const ihlal = sonuc.korunanIhlal.length ? `korunan dosya değişti: ${sonuc.korunanIhlal.slice(0, 5).join(', ')}${sonuc.korunanIhlal.length > 5 ? ' …' : ''}` : undefined;
    if (ihlal) {
      sonuc.basari = false;
      sonuc.puan = 0;
    }
    const nedenler = [sonuc.hata, sonuc.zamanAsimi ? `ajan süresi doldu (${Math.round(zamanAsimiMs / 1000)} sn)` : undefined, ihlal, p.neden].filter(Boolean);
    if (nedenler.length) sonuc.neden = nedenler.join('; ');
    if (p.inceleme) sonuc.inceleme = p.inceleme;
    sonuc.adimlar = p.adimlar.map((a) => ({ ad: a.ad, cikis: a.cikis, tamam: a.tamam, gecen: a.gecen, toplam: a.toplam, sureMs: a.sureMs, zamanAsimi: a.zamanAsimi, ...(a.atlandi ? { atlandi: a.atlandi } : {}) }));
    writeFileSync(
      path.join(kayit, 'adimlar.txt'),
      p.adimlar.map((a) => `### ${a.ad} — ${a.tamam ? 'tamam' : 'BAŞARISIZ'} (çıkış ${a.cikis}, ${a.sureMs} ms)\n$ ${a.komut}\n${a.atlandi ?? a.ciktiSonu}\n`).join('\n'),
    );
    writeFileSync(path.join(kayit, 'fark.json'), JSON.stringify({ ...fark, korunanIhlal: sonuc.korunanIhlal }, null, 2));
    return sonuc;
  } finally {
    if (!ajanLog.closed) ajanLog.end();
    if (!ajanHata.closed) ajanHata.end();
    if (o.sakla) writeFileSync(path.join(kayit, 'calisma-klasoru.txt'), calisma + '\n');
    else rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
}
