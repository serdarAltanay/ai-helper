// Başka bir aracın ayar dosyasından model kaynağı çıkarma.
//
// Tanınan dosyalar:
//   opencode.json / opencode.jsonc   yaygın biçim (provider › npm, options, models) ve yeni biçim (providers › package,
//                                    settings, models); yalnızca "provider" bölümü ya da tek sağlayıcı da olabilir
//   auth.json                        OpenCode'un anahtar dosyası; opencode.json ile birlikte bırakılırsa anahtar buradan alınır
//   cli.json                         Yonga'nın kendi kaydı (başka bir bilgisayardan taşıma)
//
// Okuma hiçbir şeyi kaydetmez ve ağa çıkmaz; dönen kayıtlar gizli değer içerir, arayüze ayıklanmadan verilmez.
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { CLI_HAZIR, cliKaydi, hizmetAdresi, type CliKaynagi, type CliModelBilgisi } from './cli-model.ts';

export interface AyarDosyasi {
  ad: string;
  metin: string;
}

export interface IceAktarilan {
  kayit: CliKaynagi;
  /** Yonga'nın doğrudan bağlanamama nedeni; bağlanabiliyorsa null. */
  engel: string | null;
  /** dosyada: hazır · ortam: tanımlı değişkenden · eksik: beklenen yerde yok · yok: dosya anahtardan söz etmiyor */
  anahtar: 'dosyada' | 'ortam' | 'eksik' | 'yok';
  uyarilar: string[];
}

export interface IceAktarma {
  tur: 'opencode' | 'yonga';
  kaynaklar: IceAktarilan[];
  uyarilar: string[];
  /** Dosyayı OpenCode ile olduğu gibi kullanmak için gerekenler. */
  opencode: { metin: string; modeller: string[]; baglamlar: Record<string, number>; ilk: string; etiket: string; adres: string; uyarilar: string[] } | null;
}

type Nesne = Record<string, unknown>;
const nesneMi = (v: unknown): v is Nesne => !!v && typeof v === 'object' && !Array.isArray(v);
const yazi = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const sayi = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);

// ---------------------------------------------------------------- JSON (yorumlu)

/** Yorumları ve sondaki virgülleri boşluğa çevirir; konumlar (satır numarası) değişmez. */
function sadelestir(s: string): string {
  const c = [...s.replace(/^\uFEFF/, '').split('')];
  const bosalt = (a: number, b: number) => {
    for (let i = a; i < b; i++) if (c[i] !== '\n' && c[i] !== '\r') c[i] = ' ';
  };
  let virgul = -1;
  for (let i = 0; i < c.length; i++) {
    const x = c[i]!;
    if (x === '"') {
      for (i++; i < c.length && c[i] !== '"' && c[i] !== '\n'; i++) if (c[i] === '\\') i++;
      virgul = -1;
    } else if (x === '/' && (c[i + 1] === '/' || c[i + 1] === '*')) {
      const satir = c[i + 1] === '/';
      let j = i + 2;
      while (j < c.length && (satir ? c[j] !== '\n' : !(c[j - 1] === '*' && c[j] === '/' && j > i + 2))) j++;
      if (!satir) j++;
      bosalt(i, Math.min(j, c.length));
      i = j - 1;
    } else if (x === ',') virgul = i;
    else if (x === '}' || x === ']') {
      if (virgul >= 0) c[virgul] = ' ';
      virgul = -1;
    } else if (!/\s/.test(x)) virgul = -1;
  }
  return c.join('');
}

function jsonOku(d: AyarDosyasi): { deger: Nesne; metin: string } {
  const ham = d.metin.replace(/^\uFEFF/, '');
  if (!ham.trim()) throw new Error(`${d.ad}: dosya boş.`);
  const sade = sadelestir(ham);
  // Hizmetlerin belgelerinde çoğu zaman dış parantezsiz bir parça verilir: "provider": { … }
  const parca = /^\s*"/.test(sade);
  try {
    const v: unknown = JSON.parse(parca ? `{${sade.trim().replace(/,$/, '')}}` : sade);
    if (!nesneMi(v)) throw new Error('bir JSON nesnesi ({ … }) bekleniyor');
    return { deger: v, metin: parca ? JSON.stringify(v, null, 2) : ham };
  } catch (err) {
    const m = (err as Error).message;
    if (!/^\s*[{["]/.test(sade)) throw new Error(`${d.ad}: JSON dosyası değil. OpenCode'a eklediğiniz ayar dosyasını (opencode.json) bırakın.`);
    const konum = /line (\d+) column (\d+)/.exec(m) ?? null;
    const p = /position (\d+)/.exec(m);
    const satir = konum ? Number(konum[1]) : p ? sade.slice(0, Number(p[1])).split('\n').length : null;
    throw new Error(`${d.ad}: JSON okunamadı${satir ? ` (${satir}. satırın yakınında yazım hatası)` : ''}. Eksik tırnak, virgül ya da parantez olabilir.`);
  }
}

// ---------------------------------------------------------------- değer yer tutucuları

interface Cozum {
  deger: string;
  /** Tek başına {env:AD} ise değişken adı. */
  degisken: string;
  eksik: string | null;
}

const EV = (s: string, ev: string) => (/^~[\\/]/.test(s) ? path.join(ev, s.slice(2)) : s);

/** {file:yol} dosyadan okunur (birlikte bırakılan dosya, tam yol ya da ~/); {env:AD} istek anında çözülmek üzere kalır. */
function degerCoz(ham: string, dosyalar: AyarDosyasi[], ev: string): Cozum {
  const tek = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(ham);
  if (tek) return { deger: '', degisken: tek[1]!, eksik: null };
  let eksik: string | null = null;
  const deger = ham.replace(/\{file:([^}]+)\}/g, (_, y: string) => {
    const yol = EV(y.trim(), ev);
    const birlikte = dosyalar.find((d) => d.ad.toLowerCase() === path.basename(yol).toLowerCase());
    if (birlikte) return birlikte.metin.trim();
    try {
      if (!path.isAbsolute(yol)) throw new Error('göreli');
      if (statSync(yol).size > 16 * 1024) throw new Error('büyük');
      return readFileSync(yol, 'utf8').replace(/^\uFEFF/, '').trim();
    } catch {
      eksik = y.trim();
      return '';
    }
  });
  return { deger: deger.trim(), degisken: '', eksik };
}

// ---------------------------------------------------------------- OpenCode

/** Kendi bağlantı biçimi olan paketler: OpenAI uyumlu uca çevrilemez. */
const BASKA_BICIM = /anthropic|google|gemini|vertex|bedrock|azure|cohere|gitlab|copilot/i;
const kisaAd = (s: string) =>
  s
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '') || 'hizmet';

/** OpenCode'un model seçenekleri istek gövdesine bu adlarla girer; ötekiler olduğu gibi. */
const SECENEK_ADI: Record<string, string> = { reasoningEffort: 'reasoning_effort', textVerbosity: 'verbosity', maxTokens: 'max_tokens', topP: 'top_p' };
/** Yalnızca başka uçlarda (Responses) ya da OpenCode'un kendisinde anlamı olan seçenekler. */
const SECENEK_ATLA = new Set(['reasoningSummary', 'include', 'store', 'setCacheKey', 'promptCacheKey', 'timeout', 'headerTimeout', 'chunkTimeout', 'baseURL', 'apiKey', 'headers']);

function govdeAlanlari(...kaynaklar: unknown[]): Record<string, unknown> {
  const g: Record<string, unknown> = {};
  for (const k of kaynaklar) if (nesneMi(k)) for (const [ad, v] of Object.entries(k)) if (!SECENEK_ATLA.has(ad)) g[SECENEK_ADI[ad] ?? ad] = v;
  return g;
}

function saglayici(id: string, p: Nesne, ilkModel: string, auth: Nesne, dosyalar: AyarDosyasi[], o: { ev: string; env: NodeJS.ProcessEnv }): IceAktarilan {
  const uyarilar: string[] = [];
  const s: Nesne = { ...(nesneMi(p.options) ? p.options : {}), ...(nesneMi(p.settings) ? p.settings : {}) };
  const paket = yazi(p.npm) || yazi(p.package);
  let engel: string | null = null;

  // Adres
  let adres = '';
  const hamAdres = (yazi(s.baseURL) || yazi(p.api)).replace(/\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, d: string) => {
    if (!o.env[d]) uyarilar.push(`Adres ${d} ortam değişkeninden geliyor, bu bilgisayarda tanımlı değil.`);
    return o.env[d] ?? '';
  });
  if (hamAdres) {
    try {
      adres = hizmetAdresi(hamAdres);
    } catch (err) {
      engel = (err as Error).message;
    }
  } else engel = 'Dosyada hizmetin adresi (options › baseURL) yok; adresi OpenCode kendisi biliyor.';
  if (BASKA_BICIM.test(paket)) engel = `${paket} paketi OpenAI uyumlu olmayan bir bağlantı biçimi kullanıyor.`;
  else if (/^@ai-sdk\/openai$|providers\/openai$/.test(paket)) uyarilar.push('OpenCode bu pakette Responses ucunu kullanır; Yonga aynı adresin Chat Completions ucunu dener.');

  // Anahtar: ayardaki değer, yoksa auth.json, yoksa sağlayıcının bildirdiği ortam değişkeni
  let anahtar: IceAktarilan['anahtar'] = 'yok';
  let apiAnahtari = '';
  let degisken = '';
  const hamAnahtar = yazi(s.apiKey);
  if (hamAnahtar) {
    const c = degerCoz(hamAnahtar, dosyalar, o.ev);
    apiAnahtari = c.deger;
    degisken = c.degisken;
    if (c.eksik) uyarilar.push(`Anahtar "${c.eksik}" dosyasından geliyor, dosya okunamadı. Dosyayı da birlikte bırakın ya da anahtarı aşağıya yazın.`);
    anahtar = apiAnahtari ? 'dosyada' : degisken && o.env[degisken] ? 'ortam' : 'eksik';
  }
  const kayitli = nesneMi(auth[id]) ? auth[id] : {};
  if (anahtar !== 'dosyada' && anahtar !== 'ortam') {
    if (yazi(kayitli.key)) {
      apiAnahtari = yazi(kayitli.key);
      anahtar = 'dosyada';
    } else if (kayitli.type === 'oauth') uyarilar.push('auth.json bu hizmet için anahtar değil oturum bilgisi içeriyor; Yonga oturumu kullanamaz.');
  }
  if (anahtar === 'yok' && Array.isArray(p.env)) {
    const adlar = p.env.filter((x): x is string => typeof x === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(x));
    if (adlar.length) {
      degisken = adlar.find((d) => o.env[d]) ?? adlar[0]!;
      anahtar = o.env[degisken] ? 'ortam' : 'eksik';
    }
  }

  // Başlıklar
  const basliklar: Record<string, string> = {};
  for (const h of [s.headers, p.headers]) {
    if (!nesneMi(h)) continue;
    for (const [ad, v] of Object.entries(h)) {
      const c = degerCoz(yazi(v), dosyalar, o.ev);
      basliklar[ad] = c.degisken ? `{env:${c.degisken}}` : c.deger;
      if (c.eksik) uyarilar.push(`"${ad}" başlığının değeri "${c.eksik}" dosyasından geliyor, dosya okunamadı.`);
      for (const m of basliklar[ad]!.matchAll(/\{env:([^}]+)\}/g)) if (!o.env[m[1]!]) uyarilar.push(`"${ad}" başlığı ${m[1]} ortam değişkenini kullanıyor, bu bilgisayarda tanımlı değil.`);
    }
  }
  // Anahtarı başlıkla gönderen ayarda ayrıca anahtar istenmez.
  if (anahtar === 'yok' && Object.keys(basliklar).some((b) => /^authorization$|key|token/i.test(b))) anahtar = 'dosyada';

  // Modeller
  const beyaz = Array.isArray(p.whitelist) ? new Set(p.whitelist) : null;
  const kara = new Set(Array.isArray(p.blacklist) ? p.blacklist : []);
  const modeller: string[] = [];
  const modelBilgisi: Record<string, CliModelBilgisi> = {};
  for (const [hamAd, v] of Object.entries(nesneMi(p.models) ? p.models : {})) {
    const m = nesneMi(v) ? v : {};
    if (m.disabled === true || kara.has(hamAd) || (beyaz && !beyaz.has(hamAd))) continue;
    const ad = hamAd.replace(/[^A-Za-z0-9._:/@+-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 128);
    if (!ad || modeller.includes(ad)) continue;
    if (nesneMi(m.provider) && BASKA_BICIM.test(yazi(m.provider.npm))) {
      uyarilar.push(`"${hamAd}" modeli başka bir bağlantı biçimi kullanıyor (${yazi(m.provider.npm)}); alınmadı.`);
      continue;
    }
    if (nesneMi(m.headers) && Object.keys(m.headers).length) uyarilar.push(`"${hamAd}" modeline özel başlıklar alınmadı.`);
    const sinir = nesneMi(m.limit) ? m.limit : {};
    const kimlik = yazi(m.modelID) || yazi(m.id) || hamAd;
    const govde = govdeAlanlari(p.body, m.options, m.settings, m.body);
    const b: CliModelBilgisi = {};
    if (yazi(m.name) && yazi(m.name) !== ad) b.etiket = yazi(m.name).slice(0, 80);
    if (kimlik !== ad) b.kimlik = kimlik;
    if (sayi(sinir.context)) b.baglam = sayi(sinir.context)!;
    if (sayi(sinir.output)) b.cikti = sayi(sinir.output)!;
    if (m.interleaved === true || nesneMi(m.interleaved)) b.dusunceGeri = true;
    if (Object.keys(govde).length) b.govde = govde;
    modeller.push(ad);
    if (Object.keys(b).length) modelBilgisi[ad] = b;
    if (hamAd === ilkModel) modeller.unshift(modeller.pop()!);
  }
  const baglamlar = Object.values(modelBilgisi).map((b) => b.baglam ?? 0).filter(Boolean);

  // Hazır CLI'larla aynı adı taşıyan sağlayıcı (ör. "ollama") o kaydın yerine geçmesin.
  const ad = kisaAd(id);
  const kayit = cliKaydi({
    ad: CLI_HAZIR.some((h) => h.ad === ad) ? `${ad}-hizmet` : ad,
    tur: 'hizmet',
    etiket: yazi(p.name) || id,
    etkin: engel === null,
    adres,
    modeller,
    modelBilgisi,
    apiAnahtari,
    apiAnahtariDegiskeni: degisken,
    basliklar,
    baglam: baglamlar.length ? Math.min(...baglamlar) : 32_768,
  });
  return { kayit, engel, anahtar, uyarilar };
}

const saglayiciMi = (v: unknown): boolean => nesneMi(v) && (nesneMi(v.options) || nesneMi(v.settings) || typeof v.npm === 'string' || typeof v.package === 'string') && !('mcp' in v);
const authMi = (j: Nesne) => Object.keys(j).length > 0 && Object.values(j).every((v) => nesneMi(v) && ['api', 'oauth', 'wellknown'].includes(yazi(v.type)));

/** Bırakılan dosyaları okur. Tanınmayan ya da bozuk dosyada nedenini söyleyen hata fırlatır. */
export function iceAktarmaOku(dosyalar: AyarDosyasi[], secenek: { ev?: string; env?: NodeJS.ProcessEnv } = {}): IceAktarma {
  const o = { ev: secenek.ev ?? homedir(), env: secenek.env ?? process.env };
  if (!dosyalar.length) throw new Error('Dosya yok.');
  let auth: Nesne = {};
  let ayar: { ad: string; deger: Nesne; metin: string } | null = null;
  let ilkHata: Error | null = null;
  for (const d of dosyalar) {
    try {
      const { deger, metin } = jsonOku(d);
      if (authMi(deger)) auth = deger;
      else if (ayar) throw new Error(`Tek seferde bir ayar dosyası bırakın (${ayar.ad} ve ${d.ad} geldi).`);
      else ayar = { ad: d.ad, deger, metin };
    } catch (err) {
      ilkHata ??= err as Error; // {file:…} ile gösterilen anahtar dosyası da birlikte bırakılmış olabilir
    }
  }
  if (!ayar) {
    if (ilkHata) throw ilkHata;
    throw new Error('Bu yalnızca OpenCode anahtar dosyası (auth.json). Ayar dosyasını (opencode.json) da birlikte bırakın.');
  }
  const { deger: j, metin } = ayar;

  // Yonga'nın kendi kaydı
  const kendi = Array.isArray(j.kaynaklar) ? j.kaynaklar : typeof j.ad === 'string' && ('tur' in j || 'komut' in j || 'adres' in j) ? [j] : null;
  if (kendi) {
    const uyarilar: string[] = [];
    const kaynaklar = kendi.flatMap((v): IceAktarilan[] => {
      try {
        const kayit = cliKaydi(v);
        const komutlu = kayit.tur !== 'hizmet';
        if (kayit.ayarDosyasi) throw new Error(`${kayit.etiket}: OpenCode dosyasıyla kullanılan kayıt taşınamaz, opencode.json dosyasını bırakın.`);
        // Komut içeren kayıt bu bilgisayarda program çalıştırır: kullanıcı görüp kendisi açar.
        return [
          {
            kayit: komutlu ? { ...kayit, etkin: false } : { ...kayit, etkin: true },
            engel: null,
            anahtar: kayit.apiAnahtari ? 'dosyada' : kayit.apiAnahtariDegiskeni && o.env[kayit.apiAnahtariDegiskeni] ? 'ortam' : komutlu || !kayit.apiAnahtariDegiskeni ? 'yok' : 'eksik',
            uyarilar: komutlu ? [`"${kayit.komut}" komutunu çalıştırır; kapalı eklenir, denetleyip açın.`] : [],
          },
        ];
      } catch (err) {
        uyarilar.push((err as Error).message);
        return [];
      }
    });
    if (!kaynaklar.length) throw new Error(uyarilar[0] ?? `${ayar.ad}: kayıt yok.`);
    return { tur: 'yonga', kaynaklar, uyarilar, opencode: null };
  }

  // OpenCode
  let saglayicilar: Nesne = { ...(nesneMi(j.provider) ? j.provider : {}), ...(nesneMi(j.providers) ? j.providers : {}) };
  let ham = metin;
  if (!Object.keys(saglayicilar).length) {
    if (saglayiciMi(j)) saglayicilar = { [kisaAd(yazi(j.id) || yazi(j.name) || ayar.ad.replace(/\.jsonc?$/i, ''))]: j };
    else if (Object.values(j).some(saglayiciMi)) saglayicilar = Object.fromEntries(Object.entries(j).filter(([, v]) => saglayiciMi(v)));
    else {
      throw new Error(
        /opencode\.ai/.test(yazi(j.$schema)) || 'model' in j
          ? `${ayar.ad}: dosyada hizmet tanımı ("provider" bölümü) yok. Hizmetin adresini ve modellerini içeren opencode.json dosyasını bırakın.`
          : `${ayar.ad}: tanınmayan ayar dosyası. OpenCode'a eklediğiniz, içinde "provider" bölümü olan JSON bekleniyor${Object.keys(j).length ? ` (dosyadaki bölümler: ${Object.keys(j).slice(0, 6).join(', ')})` : ''}.`,
      );
    }
    ham = JSON.stringify({ $schema: 'https://opencode.ai/config.json', [Object.values(saglayicilar).some((v) => nesneMi(v) && (v.settings || v.package)) ? 'providers' : 'provider']: saglayicilar }, null, 2);
  }
  const secili = nesneMi(j.model) ? `${yazi(j.model.providerID)}/${yazi(j.model.model)}` : yazi(j.model);
  const [seciliSaglayici = '', ...kalan] = secili.split('/');
  const seciliModel = kalan.join('/');
  const kapali = new Set(Array.isArray(j.disabled_providers) ? j.disabled_providers : []);

  const kaynaklar: IceAktarilan[] = [];
  const tam: string[] = [];
  const baglamlar: Record<string, number> = {};
  for (const [id, v] of Object.entries(saglayicilar)) {
    if (!nesneMi(v) || kapali.has(id)) continue;
    const a = saglayici(id, v, id === seciliSaglayici ? seciliModel : '', auth, dosyalar, o);
    if (id === seciliSaglayici) kaynaklar.unshift(a);
    else kaynaklar.push(a);
    for (const [m, b] of Object.entries(nesneMi(v.models) ? v.models : {})) {
      const ad = `${id}/${m}`;
      if (!/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/.test(ad)) continue;
      if (ad === secili) tam.unshift(ad);
      else tam.push(ad);
      const c = nesneMi(b) && nesneMi(b.limit) ? sayi(b.limit.context) : undefined;
      if (c) baglamlar[ad] = c;
    }
  }
  if (!kaynaklar.length) throw new Error(`${ayar.ad}: kullanılabilir hizmet tanımı yok.`);
  // Aynı kısa ada düşen sağlayıcılar birbirini ezmesin.
  kaynaklar.forEach((a, i) => {
    let n = 2;
    const taban = a.kayit.ad;
    while (kaynaklar.slice(0, i).some((b) => b.kayit.ad === a.kayit.ad)) a.kayit.ad = `${taban}-${n++}`;
  });
  const calisan = ['mcp', 'plugin', 'plugins', 'command', 'commands'].filter((b) => (nesneMi(j[b]) || Array.isArray(j[b])) && Object.keys(j[b] as object).length);
  const ilk = kaynaklar[0]!.kayit;
  return {
    tur: 'opencode',
    kaynaklar,
    uyarilar: calisan.length ? [`Dosyadan yalnızca hizmet ve model bilgileri alınır; ${calisan.join(', ')} bölümleri kullanılmaz.`] : [],
    opencode: {
      metin: ham,
      modeller: tam,
      baglamlar,
      ilk: ilk.ad,
      etiket: ilk.etiket,
      adres: ilk.adres,
      uyarilar: [
        ...(calisan.length ? [`Dosyadaki ${calisan.join(', ')} bölümlerini de OpenCode çalıştırır.`] : []),
        ...(/\{file:(?![~/]|[A-Za-z]:)/.test(ham) ? ['Dosya başka bir dosyaya göreli yolla başvuruyor; olduğu gibi kullanımda bulunamaz.'] : []),
      ],
    },
  };
}
