// "hiz" komutu: OpenAI uyumlu herhangi bir uca (llama-server, Gateway, Ollama /v1, LM Studio) aynı istemleri
// gönderir; ilk token süresi, istem işleme hızı, üretim hızı (istemci tarafı + varsa llama.cpp "timings") ve
// eşzamanlı toplam verimi ölçer. Isınma isteği, tekrarların ortancası. Her istek rastgele bir önekle başlar:
// sunucunun istem önbelleği (llama.cpp cache_prompt, Ollama) tekrarları ucuzlatıp sonucu bozmasın.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { govdeMetni, httpIstek, jsonAl, kokAdres, sohbetUcu, SseOkuyucu } from './http.ts';
import { gpuAnlik, gpuMetni, GpuOrnekleyici, gucDurumu, gucMetni, type GpuAnlik, type GpuOzeti, type GucDurumu } from './sistem.ts';

export interface HizSecenekleri {
  /** Taban adres: http://127.0.0.1:8800, .../v1, Gateway kökü … */
  hedef: string;
  model: string;
  anahtar?: string;
  baglamlar: number[];
  eszamanli: number[];
  tekrar: number;
  /** İstek başına üretilecek token (max_tokens). */
  uretim: number;
  cikti: string;
  /** İstem için kod dosyalarının alınacağı klasörler. */
  kaynak: string[];
  /** İstek gövdesine eklenecek alanlar (ör. {"chat_template_kwargs":{"enable_thinking":false}}). */
  govdeEk?: Record<string, unknown>;
  /** Tek istek için zaman aşımı. */
  zamanAsimiMs: number;
  log: (s: string) => void;
}

export interface IstekOlcumu {
  baslangicMs: number;
  bitisMs: number;
  ilkTokenMs: number | null;
  istem: number;
  uretim: number;
  /** İstemci tarafı: istem token / ilk token süresi. */
  istemHizi: number | null;
  /** İstemci tarafı: (üretim − 1) / (son − ilk token). */
  uretimHizi: number | null;
  /** llama.cpp "timings" (varsa). */
  llama?: { istemHizi: number | null; uretimHizi: number | null; onbellek: number | null; istemN: number | null };
  tahmini: boolean;
  hata?: string;
}

export interface HucreSonucu {
  baglam: number;
  eszamanli: number;
  istemToken: number | null;
  tekrarlar: { istekler: IstekOlcumu[]; toplamVerim: number | null }[];
  ortanca: {
    ilkTokenMs: number | null;
    istemHizi: number | null;
    uretimHizi: number | null;
    toplamVerim: number | null;
    llamaIstemHizi: number | null;
    llamaUretimHizi: number | null;
  };
  hata: string | null;
}

export interface HizSonucu {
  arac: 'yonga-olcum hiz';
  tarih: string;
  hedef: string;
  model: string;
  sunucu: { tur: 'llama.cpp' | 'ollama' | 'gateway' | 'bilinmiyor'; bilgi: Record<string, unknown> };
  ayarlar: { baglamlar: number[]; eszamanli: number[]; tekrar: number; uretim: number; govdeEk: Record<string, unknown> | null; tokenSayimi: string };
  makine: { platform: string; cpu: string; ramGb: number };
  /** Güç kaynağı (başta/sonda) ve GPU durumu (ölçüm öncesi boşta + ölçüm boyunca örnekler). */
  ortam: { gucBaslangic: GucDurumu | null; gucBitis: GucDurumu | null; gpuBos: GpuAnlik[] | null; gpu: GpuOzeti[] | null };
  isinma: IstekOlcumu | null;
  sonuclar: HucreSonucu[];
  uyarilar: string[];
}

// ---------------------------------------------------------------- istem üretimi

const KOD = /\.(c|h|cc|cpp|hpp|cxx|hxx|ts|rs|py)$/i;

export function varsayilanKaynaklar(): string[] {
  const kok = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  return [path.join(kok, 'olcum', 'gorevler'), path.join(kok, 'embedded', 'src'), path.join(kok, 'core', 'src')].filter((d) => existsSync(d));
}

/** Kaynak klasörlerdeki kod dosyaları (sıralı, belirlenimci), en fazla ~4 MB. */
export function kodDerlemi(klasorler: string[], maks = 4_000_000): { ad: string; metin: string }[] {
  const out: { ad: string; metin: string }[] = [];
  let boy = 0;
  const walk = (d: string, rel: string) => {
    let names: string[];
    try {
      names = readdirSync(d).sort();
    } catch {
      return;
    }
    for (const n of names) {
      if (boy >= maks || n === 'node_modules' || n.startsWith('.')) continue;
      const p = path.join(d, n);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      const r = rel ? `${rel}/${n}` : n;
      if (st.isDirectory()) walk(p, r);
      else if (KOD.test(n) && st.size < 400_000) {
        const metin = readFileSync(p, 'utf8');
        out.push({ ad: r, metin });
        boy += metin.length;
      }
    }
  };
  for (const k of klasorler) walk(k, path.basename(k));
  return out;
}

/** İstenen karakter uzunluğunda kod metni (derlem yetmezse dosyalar başa dönerek tekrarlanır). */
export function kodMetni(derlem: { ad: string; metin: string }[], karakter: number): string {
  if (!derlem.length) throw new Error('İstem için kod dosyası bulunamadı (--kaynak ile klasör verin).');
  let s = '';
  for (let tur = 0; s.length < karakter; tur++)
    for (const d of derlem) {
      if (s.length >= karakter) break;
      s += `\n// ===== Dosya: ${d.ad}${tur ? ` (${tur + 1}. kopya)` : ''} =====\n${d.metin}`;
    }
  return s.slice(0, karakter);
}

export function istemMesajlari(kod: string, nonce: string): { role: string; content: string }[] {
  return [
    { role: 'system', content: `[ölçüm ${nonce}] Sen gömülü C/C++ kodunu inceleyen bir asistansın.` },
    { role: 'user', content: `${kod}\n\nSoru: Yukarıdaki kodun ne yaptığını, dosya dosya, ayrıntılı ve uzun bir açıklamayla anlat. Kısa kesme.` },
  ];
}

// ---------------------------------------------------------------- tek istek

function ortanca(a: (number | null)[]): number | null {
  const s = a.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function ort(a: (number | null)[]): number | null {
  const s = a.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null;
}

export async function olcumIstegi(url: string, govde: Record<string, unknown>, o: { anahtar?: string; zamanAsimiMs: number; t0: number }): Promise<IstekOlcumu> {
  const bas = performance.now();
  const m: IstekOlcumu = { baslangicMs: Math.round(bas - o.t0), bitisMs: 0, ilkTokenMs: null, istem: 0, uretim: 0, istemHizi: null, uretimHizi: null, tahmini: false };
  const ac = new AbortController();
  const zt = setTimeout(() => ac.abort(), o.zamanAsimiMs);
  let ilk: number | null = null;
  let son: number | null = null;
  let parca = 0;
  let kullanim = false;
  try {
    const r = await httpIstek(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...(o.anahtar ? { authorization: `Bearer ${o.anahtar}` } : {}) },
      body: JSON.stringify(govde),
      signal: ac.signal,
    });
    if (r.durum >= 400) {
      m.hata = `HTTP ${r.durum}: ${(await govdeMetni(r.govde)).slice(0, 300)}`;
    } else {
      const sse = new SseOkuyucu((veri) => {
        if (veri === '[DONE]') return;
        let c: Record<string, unknown>;
        try {
          c = JSON.parse(veri) as Record<string, unknown>;
        } catch {
          return;
        }
        if (c.error) m.hata = JSON.stringify(c.error).slice(0, 300);
        const ch = (c.choices as { delta?: Record<string, unknown> }[] | undefined)?.[0];
        const d = ch?.delta;
        if (d && (d.content || d.reasoning_content || d.reasoning || d.tool_calls)) {
          const t = performance.now();
          if (ilk === null) ilk = t;
          son = t;
          parca++;
        }
        const u = c.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
        if (u) {
          kullanim = true;
          m.istem = u.prompt_tokens ?? 0;
          m.uretim = u.completion_tokens ?? 0;
        }
        const tm = c.timings as Record<string, number> | undefined;
        if (tm) m.llama = { istemHizi: tm.prompt_per_second ?? null, uretimHizi: tm.predicted_per_second ?? null, onbellek: tm.cache_n ?? null, istemN: tm.prompt_n ?? null };
      });
      r.govde.setEncoding('utf8');
      for await (const p of r.govde) sse.besle(p as string);
      sse.bitir();
    }
  } catch (err) {
    m.hata = ac.signal.aborted ? `zaman aşımı (${Math.round(o.zamanAsimiMs / 1000)} sn)` : (err as Error).message;
  } finally {
    clearTimeout(zt);
  }
  m.bitisMs = Math.round(performance.now() - o.t0);
  if (!kullanim) {
    m.tahmini = true;
    m.uretim = parca;
  }
  const ilkT = ilk as number | null;
  const sonT = son as number | null;
  if (ilkT !== null) {
    m.ilkTokenMs = Math.round(ilkT - bas);
    if (m.istem && m.ilkTokenMs > 0) m.istemHizi = m.istem / (m.ilkTokenMs / 1000);
    if (sonT !== null && m.uretim > 1 && sonT > ilkT) m.uretimHizi = (m.uretim - 1) / ((sonT - ilkT) / 1000);
  }
  return m;
}

// ---------------------------------------------------------------- sunucu tanıma ve token sayımı

async function sunucuTani(taban: string, anahtar?: string): Promise<HizSonucu['sunucu']> {
  const kok = kokAdres(taban);
  const h = anahtar ? { authorization: `Bearer ${anahtar}` } : undefined;
  const props = await jsonAl(`${kok}/props`, h ? { headers: h } : {});
  if (props?.durum === 200 && props.json && typeof props.json === 'object' && ('default_generation_settings' in props.json || 'n_ctx' in props.json)) {
    const j = props.json as Record<string, unknown>;
    const dgs = (j.default_generation_settings ?? {}) as Record<string, unknown>;
    return {
      tur: 'llama.cpp',
      bilgi: {
        n_ctx: dgs.n_ctx ?? j.n_ctx ?? null,
        total_slots: j.total_slots ?? null,
        model_path: typeof j.model_path === 'string' ? path.basename(j.model_path) : null,
        build_info: j.build_info ?? null,
      },
    };
  }
  const ver = await jsonAl(`${kok}/api/version`);
  if (ver?.durum === 200 && ver.json && typeof (ver.json as { version?: unknown }).version === 'string') return { tur: 'ollama', bilgi: { version: (ver.json as { version: string }).version } };
  const sag = await jsonAl(`${kok}/api/health`, h ? { headers: h } : {});
  if (sag?.durum === 200 && sag.json && typeof sag.json === 'object') return { tur: 'gateway', bilgi: { ...(sag.json as Record<string, unknown>) } };
  return { tur: 'bilinmiyor', bilgi: {} };
}

/** llama.cpp /tokenize; yoksa null. */
async function tokenSay(taban: string, metin: string, anahtar?: string): Promise<number | null> {
  const r = await jsonAl(`${kokAdres(taban)}/tokenize`, {
    method: 'POST',
    body: JSON.stringify({ content: metin }),
    headers: { 'content-type': 'application/json', ...(anahtar ? { authorization: `Bearer ${anahtar}` } : {}) },
    zamanAsimiMs: 60_000,
  });
  const t = (r?.json as { tokens?: unknown[] } | null)?.tokens;
  return r?.durum === 200 && Array.isArray(t) ? t.length : null;
}

// ---------------------------------------------------------------- ana akış

function damga(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export async function hizOlc(o: HizSecenekleri): Promise<{ sonuc: HizSonucu; jsonDosyasi: string; mdDosyasi: string }> {
  const url = sohbetUcu(o.hedef);
  const t0 = performance.now();
  const uyarilar: string[] = [];
  const sunucu = await sunucuTani(o.hedef, o.anahtar);
  o.log(`Sunucu: ${sunucu.tur}${Object.keys(sunucu.bilgi).length ? ` ${JSON.stringify(sunucu.bilgi)}` : ''}`);
  const derlem = kodDerlemi(o.kaynak);
  const nonce = () => randomBytes(6).toString('hex');
  const govde = (mesajlar: unknown, maks: number) => ({ model: o.model, messages: mesajlar, max_tokens: maks, stream: true, stream_options: { include_usage: true }, ...(o.govdeEk ?? {}) });
  const istekSec = { ...(o.anahtar ? { anahtar: o.anahtar } : {}), zamanAsimiMs: o.zamanAsimiMs, t0 };

  const [gucBas, gpuBos] = await Promise.all([gucDurumu(), gpuAnlik()]);
  o.log(`Güç: ${gucMetni(gucBas)}${gpuBos?.length ? ` · GPU: ${gpuBos.map((g) => `${g.ad}, ${g.bellekKullanilanMb ?? '?'}/${g.bellekToplamMb ?? '?'} MB, ${g.smMhz ?? '?'} MHz`).join('; ')}` : ' · GPU: nvidia-smi yok'}`);
  if (gucBas.kaynak === 'pil')
    uyarilar.push('Ölçüm PİLDE başladı: dizüstünde GPU/CPU saatleri düşer (P1 ölçümü: pilde ~30, prizde ~41 tok/s). Kıyaslanacak ölçümler prizde ve aynı güç planında alınmalı.');

  o.log('Isınma isteği…');
  const isinma = await olcumIstegi(url, govde(istemMesajlari('int main(void) { return 0; }', nonce()), 8), { ...istekSec, zamanAsimiMs: Math.max(o.zamanAsimiMs, 600_000) });
  if (isinma.hata) throw new Error(`Isınma isteği başarısız (${url}): ${isinma.hata}`);
  const sabit = isinma.istem || 40;

  // Karakter/token oranı: /tokenize (llama.cpp) ya da usage ile ayar isteği.
  const ornek = kodMetni(derlem, 16_000);
  let oran: number;
  let tokenSayimi: string;
  const tk = await tokenSay(o.hedef, ornek, o.anahtar);
  if (tk) {
    oran = ornek.length / tk;
    tokenSayimi = 'llama.cpp /tokenize';
  } else {
    const ayar = await olcumIstegi(url, govde(istemMesajlari(ornek, nonce()), 1), istekSec);
    if (ayar.hata || !ayar.istem) {
      oran = 3.5;
      tokenSayimi = 'tahmin (3.5 karakter/token)';
      uyarilar.push('Uç token sayısı (usage) döndürmedi; istem boyları tahminidir.');
    } else {
      oran = ornek.length / Math.max(1, ayar.istem - sabit);
      tokenSayimi = 'usage ile ayar';
    }
  }
  o.log(`Token sayımı: ${tokenSayimi} (${oran.toFixed(2)} karakter/token)`);

  if (sunucu.tur === 'ollama') {
    const ps = await jsonAl(`${kokAdres(o.hedef)}/api/ps`);
    const m = ((ps?.json as { models?: { name?: string; model?: string; context_length?: number; size?: number; size_vram?: number }[] } | null)?.models ?? []).find((x) => x.name === o.model || x.model === o.model);
    const n = m?.context_length;
    if (n) sunucu.bilgi.context_length = n;
    // Aynı GGUF'un tamamen GPU'da olduğunu doğrula: size_vram < size ise katmanların bir kısmı işlemcide.
    if (m?.size && typeof m.size_vram === 'number') {
      const oran = m.size_vram / m.size;
      sunucu.bilgi.gpu_orani = Math.round(oran * 1000) / 1000;
      if (oran < 0.99)
        uyarilar.push(
          `Ollama modelin yalnız %${Math.round(oran * 100)}'ini GPU belleğinde tutuyor (size_vram ${(m.size_vram / 2 ** 30).toFixed(2)} / ${(m.size / 2 ** 30).toFixed(2)} GiB); geri kalanı işlemcide çalışır ve kıyas adil olmaz. Bağlamı küçültün ya da OLLAMA_GPU_OVERHEAD / num_gpu ayarlarını gözden geçirin.`,
        );
    } else if (m) uyarilar.push('Ollama /api/ps GPU payını (size_vram) bildirmedi; modelin tamamen GPU’da olduğunu `ollama ps` ile doğrulayın.');
    const enBuyuk = Math.max(...o.baglamlar);
    if (!n || n < enBuyuk)
      uyarilar.push(
        `Ollama yüklü modelin bağlamı ${n ?? 'bilinmiyor'}; ${enBuyuk} token'lık istemler kırpılabilir. Adil kıyas için Ollama'yı OLLAMA_CONTEXT_LENGTH=${enBuyuk + o.uretim + 256} ile başlatın (aynı GGUF, aynı kuantizasyon).`,
      );
  }
  const nctx = Number(sunucu.bilgi.n_ctx ?? 0);
  const yuva = Number(sunucu.bilgi.total_slots ?? 0);
  if (yuva && Math.max(...o.eszamanli) > yuva)
    uyarilar.push(
      `Sunucuda ${yuva} yuva var (llama-server -np); eşzamanlı > ${yuva} hücrelerinde istekler sırayla işlenir: ilk token ve istemci tarafı istem hızı kuyruk beklemesini içerir, toplam verim artmaz. Gerçek eşzamanlılık için sunucuyu daha çok yuvayla başlatın (yuva başına bağlam = -c / -np).`,
    );

  const ornekleyici = new GpuOrnekleyici();
  ornekleyici.baslat();
  const sonuclar: HucreSonucu[] = [];
  for (const baglam of o.baglamlar) {
    const hedefIstem = Math.max(32, baglam - o.uretim - 64);
    let kod = kodMetni(derlem, Math.max(16, Math.round((hedefIstem - sabit) * oran)));
    if (tk) {
      const n = await tokenSay(o.hedef, kod, o.anahtar);
      if (n) kod = kodMetni(derlem, Math.max(16, Math.round(kod.length * ((hedefIstem - sabit) / n))));
    }
    for (const c of o.eszamanli) {
      const hucre: HucreSonucu = {
        baglam,
        eszamanli: c,
        istemToken: null,
        tekrarlar: [],
        ortanca: { ilkTokenMs: null, istemHizi: null, uretimHizi: null, toplamVerim: null, llamaIstemHizi: null, llamaUretimHizi: null },
        hata: null,
      };
      if (nctx && baglam > nctx) {
        hucre.hata = `sunucu bağlamı (n_ctx ${nctx}) küçük`;
        sonuclar.push(hucre);
        o.log(`${baglam} token × ${c}: atlandı — ${hucre.hata}`);
        continue;
      }
      for (let r = 0; r < o.tekrar; r++) {
        const istekler = await Promise.all(Array.from({ length: c }, () => olcumIstegi(url, govde(istemMesajlari(kod, nonce()), o.uretim), istekSec)));
        const iyi = istekler.filter((x) => !x.hata);
        const sure = iyi.length ? Math.max(...iyi.map((x) => x.bitisMs)) - Math.min(...iyi.map((x) => x.baslangicMs)) : 0;
        hucre.tekrarlar.push({ istekler, toplamVerim: iyi.length && sure > 0 ? (iyi.reduce((a, x) => a + x.uretim, 0) / sure) * 1000 : null });
        const hatali = istekler.find((x) => x.hata);
        if (hatali) hucre.hata = hatali.hata!;
      }
      const hepsi = hucre.tekrarlar.map((t) => t.istekler.filter((x) => !x.hata));
      hucre.istemToken = ortanca(hepsi.flat().map((x) => x.istem));
      hucre.ortanca = {
        ilkTokenMs: ortanca(hepsi.map((a) => ort(a.map((x) => x.ilkTokenMs)))),
        istemHizi: ortanca(hepsi.map((a) => ort(a.map((x) => x.istemHizi)))),
        uretimHizi: ortanca(hepsi.map((a) => ort(a.map((x) => x.uretimHizi)))),
        toplamVerim: ortanca(hucre.tekrarlar.map((t) => t.toplamVerim)),
        llamaIstemHizi: ortanca(hepsi.map((a) => ort(a.map((x) => x.llama?.istemHizi ?? null)))),
        llamaUretimHizi: ortanca(hepsi.map((a) => ort(a.map((x) => x.llama?.uretimHizi ?? null)))),
      };
      const oz = hucre.ortanca;
      o.log(
        `${baglam} token × ${c}: ilk token ${oz.ilkTokenMs?.toFixed(0) ?? '—'} ms · istem ${oz.istemHizi?.toFixed(0) ?? '—'} tok/s · üretim ${oz.uretimHizi?.toFixed(1) ?? '—'} tok/s · toplam ${oz.toplamVerim?.toFixed(1) ?? '—'} tok/s${hucre.hata ? ` · hata: ${hucre.hata}` : ''}`,
      );
      sonuclar.push(hucre);
    }
  }
  const [gpu, gucSon] = await Promise.all([ornekleyici.durdur(), gucDurumu()]);
  if (gucSon.kaynak !== gucBas.kaynak && gucSon.kaynak !== 'bilinmiyor') uyarilar.push(`Güç kaynağı ölçüm sırasında değişti (${gucMetni(gucBas)} → ${gucMetni(gucSon)}); sonuçlar karışık.`);
  for (const g of gpu ?? [])
    if (g.bellekToplamMb && g.bellekKullanilanMaksMb && g.bellekKullanilanMaksMb / g.bellekToplamMb > 0.97)
      uyarilar.push(`${g.ad}: GPU belleği dolu (${g.bellekKullanilanMaksMb}/${g.bellekToplamMb} MB) — model ya da KV önbelleği işlemciye taşmış olabilir; sunucu günlüğünde "offloaded N/N layers" satırını denetleyin.`);
  if (sonuclar.some((h) => h.tekrarlar.some((t) => t.istekler.some((x) => (x.llama?.onbellek ?? 0) > 64))))
    uyarilar.push('llama.cpp bazı isteklerde istem önbelleği kullandı (cache_n > 64); istem işleme hızı iyimser olabilir.');

  const sonuc: HizSonucu = {
    arac: 'yonga-olcum hiz',
    tarih: new Date().toISOString(),
    hedef: o.hedef,
    model: o.model,
    sunucu,
    ayarlar: { baglamlar: o.baglamlar, eszamanli: o.eszamanli, tekrar: o.tekrar, uretim: o.uretim, govdeEk: o.govdeEk ?? null, tokenSayimi },
    makine: { platform: `${os.platform()} ${os.release()}`, cpu: os.cpus()[0]?.model ?? '?', ramGb: Math.round(os.totalmem() / 2 ** 30) },
    ortam: { gucBaslangic: gucBas, gucBitis: gucSon, gpuBos, gpu },
    isinma,
    sonuclar,
    uyarilar,
  };
  mkdirSync(o.cikti, { recursive: true });
  const kok = `hiz-${damga()}-${o.model.replace(/[^a-zA-Z0-9._-]+/g, '-')}`;
  let ad = kok;
  for (let i = 2; existsSync(path.join(o.cikti, `${ad}.json`)); i++) ad = `${kok}-${i}`;
  const jsonDosyasi = path.join(o.cikti, `${ad}.json`);
  const mdDosyasi = path.join(o.cikti, `${ad}.md`);
  writeFileSync(jsonDosyasi, JSON.stringify(sonuc, null, 2) + '\n');
  writeFileSync(mdDosyasi, hizMarkdown(sonuc));
  return { sonuc, jsonDosyasi, mdDosyasi };
}

const n0 = (x: number | null, b = 0) => (x === null ? '—' : x.toFixed(b));
const boyut = (n: number) => (n % 1024 === 0 ? `${n / 1024}K` : String(n));

export function hizMarkdown(s: HizSonucu): string {
  const out: string[] = [];
  out.push(`# Hız ölçümü: ${s.model}`);
  out.push('');
  out.push(`- Tarih: ${s.tarih}`);
  out.push(`- Uç: \`${s.hedef}\` (${s.sunucu.tur}${Object.keys(s.sunucu.bilgi).length ? `: ${Object.entries(s.sunucu.bilgi).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ')}` : ''})`);
  out.push(`- Ayarlar: üretim ${s.ayarlar.uretim} token/istek, ${s.ayarlar.tekrar} tekrar (ortanca), token sayımı: ${s.ayarlar.tokenSayimi}${s.ayarlar.govdeEk ? `, ek gövde ${JSON.stringify(s.ayarlar.govdeEk)}` : ''}`);
  out.push(`- Makine: ${s.makine.platform}, ${s.makine.cpu}, ${s.makine.ramGb} GB RAM`);
  const og = s.ortam;
  if (og) {
    out.push(`- Güç: ${gucMetni(og.gucBaslangic)}${og.gucBitis && og.gucBitis.kaynak !== og.gucBaslangic?.kaynak ? ` → sonda ${gucMetni(og.gucBitis)}` : ''}`);
    if (og.gpu?.length) for (const g of og.gpu) out.push(`- GPU (ölçüm boyunca): ${gpuMetni(g)}`);
    else if (og.gpuBos?.length) out.push(`- GPU: ${og.gpuBos.map((g) => g.ad).join(', ')} (ölçüm sırasında örnek alınamadı)`);
    else out.push('- GPU: nvidia-smi bulunamadı (saat/güç kaydı yok)');
  }
  if (s.isinma) out.push(`- Isınma: ${n0(s.isinma.ilkTokenMs)} ms ilk token`);
  out.push('');
  out.push('| Bağlam | İstem (token) | Eşzamanlı | İlk token (ms) | İstem işleme (tok/s) | Üretim (tok/s, istek başı) | Toplam verim (tok/s) | llama.cpp istem / üretim (tok/s) | Hata |');
  out.push('|---:|---:|---:|---:|---:|---:|---:|---:|---|');
  for (const h of s.sonuclar) {
    const o = h.ortanca;
    out.push(
      `| ${boyut(h.baglam)} | ${n0(h.istemToken)} | ${h.eszamanli} | ${n0(o.ilkTokenMs)} | ${n0(o.istemHizi)} | ${n0(o.uretimHizi, 1)} | ${n0(o.toplamVerim, 1)} | ${o.llamaIstemHizi === null ? '—' : `${n0(o.llamaIstemHizi)} / ${n0(o.llamaUretimHizi, 1)}`} | ${h.hata ? h.hata.replace(/\|/g, '\\|').slice(0, 80) : ''} |`,
    );
  }
  out.push('');
  out.push('İlk token süresi istemin işlenmesini içerir; istem işleme hızı istemci tarafında `istem token / ilk token süresi` (ağ ve kuyruk dahil). Üretim hızı ilk token sonrası parçaların geliş hızıdır. "Toplam verim": eşzamanlı isteklerin toplam üretimi / toplam duvar süresi.');
  if (s.uyarilar.length) {
    out.push('');
    out.push('**Uyarılar**');
    out.push('');
    for (const u of s.uyarilar) out.push(`- ${u}`);
  }
  out.push('');
  out.push('**Adil kıyas:** aynı GGUF dosyası ve kuantizasyon, aynı bağlam uzunluğu (Ollama `num_ctx` / `OLLAMA_CONTEXT_LENGTH`, llama-server `-c`), aynı GPU katman sayısı ve KV önbellek türü, aynı eşzamanlı yuva sayısı (`-np` / `OLLAMA_NUM_PARALLEL`); bütün katmanlar GPU’da (llama-server günlüğünde `offloaded N/N layers`, Ollama’da `ollama ps` → %100 GPU; `--fit` kullanılıyorsa 8 GB kartta varsayılan 1024 MiB pay modeli işlemciye itebilir); dizüstünde prizde ve aynı güç planında; ölçüm sırasında makinede başka GPU yükü olmamalı.');
  out.push('');
  return out.join('\n');
}
