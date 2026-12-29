// Bu bilgisayarda kurulu harici bir CLI'ı model kaynağı olarak kullanma (Claude Code, Codex, Gemini, Qwen Code,
// OpenCode, Ollama ya da istemi standart girdiden okuyup yanıtı yazan herhangi bir program).
//
// - İstek Gateway'e gitmez: CLI bu bilgisayarda başlatılır, istem standart girdisine yazılır, çıktısı okunur.
// - Ayarlar ve API anahtarı <ayar klasörü>\cli.json dosyasındadır. Anahtar yalnızca o CLI'ın ortam değişkenine verilir;
//   komut satırına, günlüğe, hata iletisine ve arayüze yazılmaz.
// - CLI kendi araçlarını kullanmadan, boş bir çalışma klasöründe çalışır; dosya ve komut işlerini Yonga'nın araçları
//   yapar (cli-arac.ts), izin kuralları aynen geçerlidir.
// - Hata yalnızca o yanıtı düşürür. Başka kaynağa kendiliğinden geçilmez; kullanıcı model seçiciden "Otomatik" seçer.
// - "hizmet" türü komut çalıştırmaz: OpenAI uyumlu adrese doğrudan bağlanır (cli-hizmet.ts). OpenCode ayar dosyasından
//   eklenen kaynaklar böyledir (cli-ice-aktar.ts).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AracAyiklayici, cliIstemi, type CagriEtiketi } from './cli-arac.ts';
import { EN_COK_CIKTI, streamHizmet } from './cli-hizmet.ts';
import { ModelError, type ChatMessage, type CompleteResult, type RetryPolicy, type StreamPart, type ToolSpec } from './model.ts';
import { RepeatDetector } from './repeat.ts';

export type CliTuru = 'hizmet' | 'claude' | 'codex' | 'gemini' | 'qwen' | 'opencode' | 'ollama' | 'genel';

/** Modele özgü, isteğe bağlı bilgiler (ayar dosyasından gelir). */
export interface CliModelBilgisi {
  etiket?: string;
  /** Hizmete gönderilecek model adı; Yonga'daki addan farklıysa. */
  kimlik?: string;
  baglam?: number;
  /** Tek yanıtta en fazla token. */
  cikti?: number;
  /** Düşünme metni araç döngüsünde geri gönderilsin (OpenCode: interleaved). */
  dusunceGeri?: boolean;
  /** İstek gövdesine eklenecek alanlar (OpenCode: options). */
  govde?: Record<string, unknown>;
}

export interface CliKaynagi {
  /** Kısa ad; model kimliği cli:<ad> ya da cli:<ad>/<model>. */
  ad: string;
  etiket: string;
  tur: CliTuru;
  etkin: boolean;
  /** Komut adı (PATH'te aranır) ya da tam yol. */
  komut: string;
  /** Seçicide görünecek modeller. Boşsa CLI'ın kendi varsayılan modeli kullanılır. */
  modeller: string[];
  apiAnahtari: string;
  /** Anahtarın verileceği ortam değişkeni. */
  apiAnahtariDegiskeni: string;
  /** Ek ortam değişkenleri (ör. ANTHROPIC_BASE_URL, HTTPS_PROXY). */
  ortam: Record<string, string>;
  ekArgumanlar: string[];
  /** genel türünde komutun argümanları; {model} seçilen modelle değişir. */
  argumanlar: string[];
  /** Bu süre boyunca hiç çıktı gelmezse CLI durdurulur (sn; 0 = sınırsız). */
  zamanAsimiSn: number;
  /** Modelin bağlam penceresi (token). */
  baglam: number;
  /** Hizmetin kök adresi (…/v1). "hizmet" türünde istek buraya gider; ötekilerde yalnızca durum denetimi içindir. */
  adres: string;
  /** Hizmete gönderilecek ek başlıklar; değerler {env:AD} içerebilir. */
  basliklar: Record<string, string>;
  modelBilgisi: Record<string, CliModelBilgisi>;
  /** opencode türünde: kullanıcının verdiği ayar dosyası olduğu gibi kullanılır (cliAyarDosyasi). */
  ayarDosyasi: boolean;
}

const ORTAK = { etkin: false, modeller: [], apiAnahtari: '', ortam: {}, ekArgumanlar: [], argumanlar: [], zamanAsimiSn: 900, adres: '', basliklar: {}, modelBilgisi: {}, ayarDosyasi: false };

/** Bilinen CLI'lar; cli.json'da yoksa kapalı olarak listelenir. */
export const CLI_HAZIR: CliKaynagi[] = [
  { ...ORTAK, ad: 'claude', etiket: 'Claude Code', tur: 'claude', komut: 'claude', apiAnahtariDegiskeni: 'ANTHROPIC_API_KEY', baglam: 200_000 },
  { ...ORTAK, ad: 'codex', etiket: 'Codex CLI', tur: 'codex', komut: 'codex', apiAnahtariDegiskeni: 'CODEX_API_KEY', baglam: 200_000 },
  { ...ORTAK, ad: 'gemini', etiket: 'Gemini CLI', tur: 'gemini', komut: 'gemini', apiAnahtariDegiskeni: 'GEMINI_API_KEY', baglam: 200_000 },
  { ...ORTAK, ad: 'qwen', etiket: 'Qwen Code', tur: 'qwen', komut: 'qwen', apiAnahtariDegiskeni: 'OPENAI_API_KEY', baglam: 128_000 },
  { ...ORTAK, ad: 'opencode', etiket: 'OpenCode', tur: 'opencode', komut: 'opencode', apiAnahtariDegiskeni: '', baglam: 128_000 },
  { ...ORTAK, ad: 'ollama', etiket: 'Ollama', tur: 'ollama', komut: 'ollama', apiAnahtariDegiskeni: '', baglam: 32_768 },
];
export const CLI_TURLERI: CliTuru[] = ['hizmet', 'claude', 'codex', 'gemini', 'qwen', 'opencode', 'ollama', 'genel'];

const AD_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** Model adı komut satırına girer: seçenek gibi okunacak ya da kabukta anlamı olan karakter kabul edilmez. */
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/;
const DEGISKEN_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const BASLIK_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$/;

/** Hizmet adresini doğrular; sondaki bölü ve uç adı atılır. */
export function hizmetAdresi(s: string): string {
  let u: URL;
  try {
    u = new URL(s.trim());
  } catch {
    throw new Error(`Geçersiz hizmet adresi: "${s.slice(0, 200)}" (https://adres/v1 biçiminde olmalı)`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`Hizmet adresi http:// ya da https:// ile başlamalı: "${s.slice(0, 200)}"`);
  if (u.username || u.password) throw new Error('Hizmet adresinde kullanıcı adı ya da parola olmamalı; anahtar alanını kullanın.');
  if (u.search || u.hash) throw new Error('Hizmet adresinde "?" ya da "#" olmamalı.');
  return `${u.origin}${u.pathname}`.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

export const cliMi = (model: string | null | undefined): model is `cli:${string}` => typeof model === 'string' && model.startsWith('cli:');

export function cliModelAyir(id: string): { ad: string; model: string | null } {
  const s = id.slice(4);
  const i = s.indexOf('/');
  return i < 0 ? { ad: s, model: null } : { ad: s.slice(0, i), model: s.slice(i + 1) || null };
}

// ---------------------------------------------------------------- cli.json

export const cliDosyasi = (dir: string) => path.join(dir, 'cli.json');

/** Tek kaydı doğrular ve eksiklerini tamamlar; sorun varsa açıklama fırlatır. */
export function cliKaydi(v: unknown): CliKaynagi {
  const o = (v ?? {}) as Partial<Record<keyof CliKaynagi, unknown>>;
  const ad = String(o.ad ?? '').trim();
  if (!AD_RE.test(ad)) throw new Error(`Geçersiz CLI adı "${ad}": küçük harf, rakam ve tire kullanın (en çok 32 karakter).`);
  const hazir = CLI_HAZIR.find((h) => h.ad === ad);
  const taban: CliKaynagi = hazir ?? { ...ORTAK, ad, etiket: ad, tur: 'genel', komut: '', apiAnahtariDegiskeni: '', baglam: 32_768 };
  const metin = (k: keyof CliKaynagi, enUzun = 1000): string => {
    const x = o[k];
    return typeof x === 'string' ? x.trim().slice(0, enUzun) : (taban[k] as string);
  };
  const dizi = (k: keyof CliKaynagi): string[] => (Array.isArray(o[k]) ? (o[k] as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : (taban[k] as string[]));
  const sayi = (k: keyof CliKaynagi, enAz: number, enCok: number): number => {
    const x = o[k];
    return typeof x === 'number' && Number.isFinite(x) ? Math.min(enCok, Math.max(enAz, Math.round(x))) : (taban[k] as number);
  };
  const tur = o.tur === undefined ? taban.tur : (o.tur as CliTuru);
  if (!CLI_TURLERI.includes(tur)) throw new Error(`Geçersiz CLI türü: ${String(o.tur)} (${CLI_TURLERI.join(', ')})`);
  const k: CliKaynagi = {
    ad,
    tur,
    etiket: metin('etiket', 60) || ad,
    etkin: o.etkin === true,
    komut: metin('komut'),
    modeller: [...new Set(dizi('modeller'))],
    apiAnahtari: metin('apiAnahtari', 4000),
    apiAnahtariDegiskeni: metin('apiAnahtariDegiskeni', 64),
    ortam: {},
    ekArgumanlar: dizi('ekArgumanlar'),
    argumanlar: dizi('argumanlar'),
    zamanAsimiSn: sayi('zamanAsimiSn', 0, 86_400),
    baglam: sayi('baglam', 2048, 10_000_000),
    adres: metin('adres'),
    basliklar: {},
    modelBilgisi: {},
    ayarDosyasi: tur === 'opencode' && o.ayarDosyasi === true,
  };
  for (const m of k.modeller) if (!MODEL_RE.test(m)) throw new Error(`Geçersiz model adı: "${m}"`);
  if (k.adres) k.adres = hizmetAdresi(k.adres);
  if (tur === 'hizmet') {
    if (k.etkin && !k.adres) throw new Error(`${k.etiket}: hizmet adresi boş olamaz.`);
  } else if (k.etkin && !k.komut) throw new Error(`${k.etiket}: komut boş olamaz.`);
  if (o.basliklar && typeof o.basliklar === 'object') {
    for (const [d, x] of Object.entries(o.basliklar as Record<string, unknown>)) {
      if (!BASLIK_RE.test(d) || typeof x !== 'string' || /[\r\n\0]/.test(x)) throw new Error(`Geçersiz istek başlığı: "${d.slice(0, 100)}"`);
      k.basliklar[d] = x;
    }
  }
  if (o.modelBilgisi && typeof o.modelBilgisi === 'object') {
    for (const [d, x] of Object.entries(o.modelBilgisi as Record<string, unknown>)) {
      if (!k.modeller.includes(d) || !x || typeof x !== 'object') continue; // listeden çıkarılan modelin bilgisi de gider
      const y = x as Record<string, unknown>;
      const b: CliModelBilgisi = {};
      const yazi = (v: unknown) => (typeof v === 'string' && v.trim() && !/[\r\n\0]/.test(v) ? v.trim().slice(0, 200) : undefined);
      const tam = (v: unknown, enAz: number) => (typeof v === 'number' && v >= enAz ? Math.min(10_000_000, Math.floor(v)) : undefined);
      if (yazi(y.etiket)) b.etiket = yazi(y.etiket)!;
      if (yazi(y.kimlik)) b.kimlik = yazi(y.kimlik)!;
      if (tam(y.baglam, 2048)) b.baglam = tam(y.baglam, 2048)!;
      if (tam(y.cikti, 256)) b.cikti = tam(y.cikti, 256)!;
      if (y.dusunceGeri === true) b.dusunceGeri = true;
      if (y.govde && typeof y.govde === 'object' && !Array.isArray(y.govde)) b.govde = y.govde as Record<string, unknown>;
      if (Object.keys(b).length) k.modelBilgisi[d] = b;
    }
  }
  if (k.apiAnahtariDegiskeni && !DEGISKEN_RE.test(k.apiAnahtariDegiskeni)) throw new Error(`Geçersiz ortam değişkeni adı: "${k.apiAnahtariDegiskeni}"`);
  if (k.apiAnahtari && !k.apiAnahtariDegiskeni && tur !== 'hizmet') throw new Error(`${k.etiket}: API anahtarının verileceği ortam değişkeninin adı gerekli.`);
  if (/[\r\n\0]/.test(k.apiAnahtari)) throw new Error('API anahtarı tek satır olmalı.');
  if (o.ortam && typeof o.ortam === 'object') {
    for (const [d, x] of Object.entries(o.ortam as Record<string, unknown>)) {
      if (!DEGISKEN_RE.test(d) || typeof x !== 'string' || x.includes('\0')) throw new Error(`Geçersiz ortam değişkeni: "${d}"`);
      k.ortam[d] = x;
    }
  }
  return k;
}

/** cli.json'daki kaynaklar + listede olmayan hazır CLI'lar (kapalı). Dosya bozuksa hepsi kapalı döner, `hata` dolar. */
export function cliOku(dir: string): { kaynaklar: CliKaynagi[]; hata: string | null } {
  const dosya = cliDosyasi(dir);
  const kayitli: CliKaynagi[] = [];
  let hata: string | null = null;
  if (existsSync(dosya)) {
    try {
      const j = JSON.parse(readFileSync(dosya, 'utf8').replace(/^\uFEFF/, '')) as { kaynaklar?: unknown };
      if (!Array.isArray(j.kaynaklar)) throw new Error('"kaynaklar" listesi yok');
      for (const v of j.kaynaklar) {
        try {
          const k = cliKaydi(v);
          if (!kayitli.some((x) => x.ad === k.ad)) kayitli.push(k);
        } catch (err) {
          hata ??= (err as Error).message; // bozuk kayıt diğerlerini düşürmez
        }
      }
    } catch (err) {
      hata = `cli.json okunamadı: ${(err as Error).message}`;
    }
  }
  return { kaynaklar: [...kayitli, ...CLI_HAZIR.filter((h) => !kayitli.some((k) => k.ad === h.ad)).map((h) => structuredClone(h))], hata };
}

export function cliYaz(dir: string, kaynaklar: CliKaynagi[]): void {
  const dosya = cliDosyasi(dir);
  const gecici = `${dosya}.${process.pid}.tmp`;
  writeFileSync(gecici, `${JSON.stringify({ surum: 1, kaynaklar }, null, 2)}\n`, { mode: 0o600 });
  renameSync(gecici, dosya);
}

/** Model kimliğinin kaynağı. Tanımsız ya da kapalıysa ne yapılacağını söyleyen hata. */
export function cliKaynagi(dir: string, id: string): { kaynak: CliKaynagi; model: string | null } {
  const { ad, model } = cliModelAyir(id);
  const { kaynaklar, hata } = cliOku(dir);
  const kaynak = kaynaklar.find((k) => k.ad === ad);
  if (!kaynak || !kaynak.etkin) {
    throw new ModelError(`"${kaynak?.etiket ?? ad}" CLI kaynağı ${kaynak ? 'kapalı' : 'tanımlı değil'}${hata ? ` (${hata})` : ''}. "Bu bilgisayar" sayfasından açın ya da model seçiciden Otomatik'i seçin.`);
  }
  if (model && !MODEL_RE.test(model)) throw new ModelError(`Geçersiz model adı: "${model}"`);
  const b = model ? kaynak.modelBilgisi[model] : undefined;
  if (b?.baglam) {
    // Hizmet istemle birlikte istenen çıktıyı da pencereye sığdırmak ister: ona ayrılan yer istemden düşülür (en çok yarısı).
    const cikti = kaynak.tur === 'hizmet' && b.cikti ? Math.min(b.cikti, EN_COK_CIKTI) : 0;
    kaynak.baglam = Math.max(2048, Math.floor(b.baglam / 2), b.baglam - cikti);
  }
  return { kaynak, model };
}

export interface CliModeli {
  /** cli:<ad>[/<model>] */
  ad: string;
  etiket: string;
}

/** Seçicide gösterilecek CLI modelleri (yalnızca açık kaynaklar). */
export function cliModelleri(dir: string): CliModeli[] {
  return cliOku(dir)
    .kaynaklar.filter((k) => k.etkin && (k.modeller.length || k.tur !== 'hizmet')) // hizmette model adı şarttır
    .flatMap((k) => (k.modeller.length ? k.modeller.map((m) => ({ ad: `cli:${k.ad}/${m}`, etiket: `${k.etiket} · ${k.modelBilgisi[m]?.etiket ?? m}` })) : [{ ad: `cli:${k.ad}`, etiket: k.etiket }]));
}

/** Olduğu gibi kullanılan OpenCode ayarının saklandığı klasör; OpenCode burada çalıştırılır, dosyayı proje ayarı olarak okur. */
export const cliAyarKlasoru = (dir: string, ad: string) => path.join(dir, 'cli-ayar', ad);
export const cliAyarDosyasi = (dir: string, ad: string) => path.join(cliAyarKlasoru(dir, ad), 'opencode.json');

// ---------------------------------------------------------------- komutu bulma

export interface CozulmusKomut {
  dosya: string;
  /** Betik yolu (npm kısayolu çözüldüyse) — argümanlardan önce gelir. */
  on: string[];
  /** .cmd/.bat doğrudan başlatılamaz: cmd.exe üzerinden, argümanlar denetlenerek. */
  kabuk: boolean;
}

const dosyaMi = (f: string) => {
  try {
    return statSync(f).isFile();
  } catch {
    return false;
  }
};

/**
 * Komutu PATH'te arar (çalışma klasöründe aranmaz). npm'in ürettiği .cmd kısayolu gösterdiği programa çözülür: böylece
 * argümanlar cmd.exe'nin tırnak kurallarına takılmaz.
 */
export function komutCoz(komut: string, env: NodeJS.ProcessEnv = process.env): CozulmusKomut | null {
  const win = process.platform === 'win32';
  const uzantilar = win ? ['.exe', '.com', '.cmd', '.bat'] : [''];
  const dene = (taban: string): string | null => {
    if (!win) return dosyaMi(taban) ? taban : null;
    if (uzantilar.includes(path.extname(taban).toLowerCase())) return dosyaMi(taban) ? taban : null;
    for (const u of uzantilar) if (dosyaMi(taban + u)) return taban + u;
    return null;
  };
  let bulunan: string | null = null;
  if (/[\\/]/.test(komut)) bulunan = path.isAbsolute(komut) ? dene(path.normalize(komut)) : null;
  else {
    const yol = env.PATH ?? env.Path ?? Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
    for (const d of yol.split(path.delimiter)) {
      const dir = d.trim().replace(/^"|"$/g, '');
      if (!dir || !path.isAbsolute(dir)) continue;
      bulunan = dene(path.join(dir, komut));
      if (bulunan) break;
    }
  }
  if (!bulunan) return null;
  if (!/\.(cmd|bat)$/i.test(bulunan)) return { dosya: bulunan, on: [], kabuk: false };
  try {
    const m = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:c?js|mjs|exe))"\s+%\*/i.exec(readFileSync(bulunan, 'utf8'));
    if (m) {
      const hedef = path.join(path.dirname(bulunan), m[1]!);
      if (dosyaMi(hedef)) {
        if (/\.exe$/i.test(hedef)) return { dosya: hedef, on: [], kabuk: false };
        const yanNode = path.join(path.dirname(bulunan), 'node.exe');
        const node = dosyaMi(yanNode) ? yanNode : komut === 'node' ? null : komutCoz('node', env)?.dosya;
        return { dosya: node && /\.exe$/i.test(node) ? node : process.execPath, on: [hedef], kabuk: false };
      }
    }
  } catch {
    /* kısayol okunamadı: cmd.exe ile çalıştırılır */
  }
  return { dosya: bulunan, on: [], kabuk: true };
}

function baslat(c: CozulmusKomut, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv }): ChildProcess {
  const ortak = { cwd: o.cwd, env: o.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' };
  if (!c.kabuk) return spawn(c.dosya, [...c.on, ...args], ortak);
  for (const a of [c.dosya, ...args]) if (/["%!^&|<>\r\n]/.test(a)) throw new ModelError(`Bu argüman cmd.exe'ye güvenle verilemiyor: ${a.slice(0, 80)}`);
  const satir = [c.dosya, ...args].map((a) => `"${a}"`).join(' ');
  return spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${satir}"`], { ...ortak, windowsVerbatimArguments: true });
}

function durdur(c: ChildProcess): void {
  if (c.pid === undefined || c.exitCode !== null) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => c.kill());
    else process.kill(-c.pid, 'SIGKILL');
  } catch {
    c.kill();
  }
}

function ortamKur(k: CliKaynagi, dir?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Yonga'nın kendi değişkenleri (yerel arayüz anahtarı dahil) harici programa geçmez.
  for (const d of Object.keys(env)) if (/^(YONGA|AJAN)_/i.test(d)) delete env[d];
  Object.assign(env, { NO_COLOR: '1' }, k.ortam);
  if (k.ayarDosyasi && dir) env.OPENCODE_CONFIG = cliAyarDosyasi(dir, k.ad);
  if (k.apiAnahtari) env[k.apiAnahtariDegiskeni] = k.apiAnahtari;
  return env;
}

// ---------------------------------------------------------------- CLI başına argümanlar ve çıktı

const KISA_SISTEM = 'Follow the instructions in the input exactly. You have no tools of your own; tool calls are written as text blocks as described in the input.';

export function cliArgumanlari(k: CliKaynagi, model: string | null): string[] {
  const m = (bayrak: string) => (model ? [bayrak, model] : []);
  switch (k.tur) {
    case 'hizmet':
      return []; // komut çalıştırmaz
    case 'claude':
      return [
        ...['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', '', '--strict-mcp-config', '--no-session-persistence'],
        ...['--system-prompt', KISA_SISTEM],
        ...m('--model'),
        ...k.ekArgumanlar,
      ];
    case 'codex':
      return ['exec', '--json', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', ...m('-m'), ...k.ekArgumanlar, '-'];
    case 'gemini':
      return ['--output-format', 'stream-json', '--approval-mode', 'plan', ...m('-m'), ...k.ekArgumanlar, '-p', 'Follow the instructions given on standard input.'];
    case 'qwen':
      return ['--output-format', 'stream-json', '--include-partial-messages', '--approval-mode', 'plan', ...m('-m'), ...k.ekArgumanlar, '-p', 'Follow the instructions given on standard input.'];
    case 'opencode':
      return ['run', ...m('--model'), ...k.ekArgumanlar];
    case 'ollama':
      if (!model) throw new ModelError('Ollama için bir model adı gerekli: "Bu bilgisayar" sayfasında modeli ekleyin (liste: ollama list).');
      return ['run', model, '--nowordwrap', '--hidethinking', ...k.ekArgumanlar];
    case 'genel':
      return [...k.argumanlar.flatMap((a) => (a.includes('{model}') ? (model ? [a.replaceAll('{model}', model)] : []) : [a])), ...k.ekArgumanlar];
  }
}

export type CliOlayi =
  | { tur: 'metin'; metin: string }
  | { tur: 'dusunce'; metin: string }
  | { tur: 'kullanim'; istem: number; uretim: number }
  | { tur: 'bitis'; neden: 'length' }
  | { tur: 'hata'; mesaj: string };

type Nesne = Record<string, unknown>;
const nesneMi = (v: unknown): v is Nesne => !!v && typeof v === 'object' && !Array.isArray(v);
const sayi = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const yazi = (v: unknown) => (typeof v === 'string' ? v : '');
const hataMetni = (v: unknown): string => (typeof v === 'string' ? v : nesneMi(v) ? yazi(v.message) || yazi(v.error) || JSON.stringify(v).slice(0, 300) : '');

/** Satır başına JSON yazan CLI'ların olaylarını ortak biçime çevirir. Tanınmayan satır yok sayılır (sürümler değişebilir). */
export function satirCozucu(tur: CliTuru): (satir: string) => CliOlayi[] {
  let parcaGeldi = false;
  let metinVar = false;
  const metin = (s: string): CliOlayi[] => {
    if (!s) return [];
    metinVar = true;
    return [{ tur: 'metin', metin: s }];
  };
  const claude = (j: Nesne): CliOlayi[] => {
    if (j.type === 'stream_event' && nesneMi(j.event)) {
      const e = j.event;
      if (e.type === 'content_block_delta' && nesneMi(e.delta)) {
        parcaGeldi = true;
        if (e.delta.type === 'text_delta') return metin(yazi(e.delta.text));
        if (e.delta.type === 'thinking_delta') return [{ tur: 'dusunce', metin: yazi(e.delta.thinking) }];
      }
      if (e.type === 'message_delta' && nesneMi(e.delta) && e.delta.stop_reason === 'max_tokens') return [{ tur: 'bitis', neden: 'length' }];
      return [];
    }
    if (j.type === 'assistant' && nesneMi(j.message) && Array.isArray(j.message.content)) {
      // Parçalar geldiyse tam ileti aynı metnin tekrarıdır.
      if (parcaGeldi) return [];
      return j.message.content.filter(nesneMi).flatMap((b): CliOlayi[] => (b.type === 'text' ? metin(yazi(b.text)) : b.type === 'thinking' && b.thinking ? [{ tur: 'dusunce', metin: yazi(b.thinking) }] : []));
    }
    if (j.type === 'result') {
      const out: CliOlayi[] = [];
      if (nesneMi(j.usage)) {
        const u = j.usage;
        out.push({ tur: 'kullanim', istem: sayi(u.input_tokens) + sayi(u.cache_creation_input_tokens) + sayi(u.cache_read_input_tokens), uretim: sayi(u.output_tokens) });
      }
      if (j.is_error === true) out.push({ tur: 'hata', mesaj: hataMetni(j.result) || hataMetni(j.error) || yazi(j.subtype) || 'bilinmeyen hata' });
      else if (!metinVar) out.push(...metin(yazi(j.result)));
      return out;
    }
    return [];
  };
  const codex = (j: Nesne): CliOlayi[] => {
    if (j.type === 'item.completed' && nesneMi(j.item)) {
      const s = yazi(j.item.text);
      if (j.item.type === 'agent_message') return metin(metinVar ? `\n\n${s}` : s);
      if (j.item.type === 'reasoning' && s) return [{ tur: 'dusunce', metin: `${s}\n` }];
      return [];
    }
    if (j.type === 'turn.completed' && nesneMi(j.usage)) return [{ tur: 'kullanim', istem: sayi(j.usage.input_tokens), uretim: sayi(j.usage.output_tokens) }];
    if (j.type === 'turn.failed') return [{ tur: 'hata', mesaj: hataMetni(j.error) || 'tur başarısız' }];
    if (j.type === 'error') return [{ tur: 'hata', mesaj: hataMetni(j.message) || hataMetni(j.error) || 'bilinmeyen hata' }];
    return [];
  };
  const gemini = (j: Nesne): CliOlayi[] => {
    if (j.type === 'message' && j.role === 'assistant') return metin(yazi(j.content));
    if (j.type === 'error' && j.severity !== 'warning') return [{ tur: 'hata', mesaj: hataMetni(j.message) || hataMetni(j.error) }];
    if (j.type === 'result') {
      const out: CliOlayi[] = [];
      if (nesneMi(j.stats)) out.push({ tur: 'kullanim', istem: sayi(j.stats.input_tokens), uretim: sayi(j.stats.output_tokens) });
      if (j.status === 'error') out.push({ tur: 'hata', mesaj: hataMetni(j.error) || 'bilinmeyen hata' });
      return out;
    }
    return [];
  };
  const coz = tur === 'codex' ? codex : tur === 'gemini' ? gemini : claude;
  return (satir) => {
    const s = satir.trim();
    if (!s.startsWith('{')) return [];
    try {
      const j: unknown = JSON.parse(s);
      return nesneMi(j) ? coz(j) : [];
    } catch {
      return [];
    }
  };
}

const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;
const duzMetin = (s: string) => s.replace(ANSI, '').replace(/\r(?!\n)/g, '').replace(/[\u2800-\u28ff]/g, '');
/** CLI'ın hata çıktısının kullanıcıya gösterilecek sonu; araya karışan bilgi günlüğü satırları atılır. */
function stderrSonu(stderr: string): string {
  const satirlar = duzMetin(stderr).split(/\r?\n/).filter((s) => s.trim());
  const onemli = satirlar.filter((s) => !/\blevel=(info|debug)\b/i.test(s));
  return (onemli.length ? onemli : satirlar).join('\n').trim().slice(-500);
}

// ---------------------------------------------------------------- çalıştırma

export interface CliIstegi {
  kaynak: CliKaynagi;
  model: string | null;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  /** Ayar klasörü; CLI bunun altındaki boş cli-calisma klasöründe çalışır (proje dosyaları ona açılmaz). */
  dir: string;
  /** Yalnızca "hizmet" türünde: geçici hatada yeniden deneme. Verilmezse denenmez (tüketici `retry` parçasını işlemelidir). */
  politika?: RetryPolicy;
}

const etiketi = (k: CliKaynagi, model: string | null) => (model ? `${k.etiket} · ${model}` : k.etiket);

export async function* streamCli(o: CliIstegi, signal: AbortSignal): AsyncGenerator<StreamPart> {
  const { kaynak: k, model } = o;
  if (signal.aborted) throw signal.reason ?? new Error('iptal');
  if (k.tur === 'hizmet') return yield* streamHizmet(o, signal);
  const gizle = (s: string) => (k.apiAnahtari.length > 3 ? s.replaceAll(k.apiAnahtari, '•••') : s);
  const hata = (s: string) => new ModelError(`${k.etiket} CLI: ${gizle(s).trim().slice(0, 600)}`);

  const env = ortamKur(k, o.dir);
  const komut = komutCoz(k.komut, env);
  if (!komut) throw hata(`"${k.komut}" komutu bulunamadı. CLI kurulu mu, PATH'te mi? Tam yolunu "Bu bilgisayar" sayfasında verebilirsiniz.`);
  const cwd = k.ayarDosyasi ? cliAyarKlasoru(o.dir, k.ad) : path.join(o.dir, 'cli-calisma');
  mkdirSync(cwd, { recursive: true });
  const etiket: CagriEtiketi = k.tur === 'ollama' || k.tur === 'genel' ? 'tool_call' : 'yonga_call';
  const tools = o.tools ?? [];
  const istem = cliIstemi(o.messages, tools, etiket);

  yield { type: 'backend', name: etiketi(k, model) };
  const child = baslat(komut, cliArgumanlari(k, model), { cwd, env });

  // Çocuk süreçten gelen her şey tek kuyrukta toplanır; üretici bekleyen okuyucuyu uyandırır.
  const kuyruk: ({ t: 'veri'; s: string } | { t: 'son'; kod: number | null } | { t: 'hata'; e: Error })[] = [];
  let uyandir: (() => void) | null = null;
  const koy = (x: (typeof kuyruk)[number]) => {
    kuyruk.push(x);
    uyandir?.();
  };
  let stderr = '';
  let sayac: NodeJS.Timeout | null = null;
  const canli = () => {
    if (sayac) clearTimeout(sayac);
    if (k.zamanAsimiSn > 0) sayac = setTimeout(() => koy({ t: 'hata', e: hata(`${k.zamanAsimiSn} sn boyunca çıktı gelmedi; durduruldu.`) }), k.zamanAsimiSn * 1000);
  };
  const cozucu = new TextDecoder();
  child.stdout!.on('data', (c: Buffer) => {
    canli();
    koy({ t: 'veri', s: cozucu.decode(c, { stream: true }) });
  });
  child.stderr!.on('data', (c: Buffer) => {
    canli();
    stderr = (stderr + c.toString('utf8')).slice(-8000);
  });
  child.on('error', (e) => koy({ t: 'hata', e: hata(`başlatılamadı (${(e as NodeJS.ErrnoException).code ?? e.message})`) }));
  child.on('close', (kod) => koy({ t: 'son', kod }));
  child.stdin!.on('error', () => {}); // CLI girdiyi okumadan kapanırsa neden stderr'dedir
  child.stdin!.end(istem);
  const iptal = () => koy({ t: 'hata', e: (signal.reason as Error) ?? new Error('iptal') });
  signal.addEventListener('abort', iptal, { once: true });
  canli();

  const jsonlu = k.tur !== 'ollama' && k.tur !== 'genel' && k.tur !== 'opencode';
  const coz = jsonlu ? satirCozucu(k.tur) : null;
  const ayikla = new AracAyiklayici(tools.map((t) => t.function.name));
  const tekrar = new RepeatDetector();
  let satir = '';
  let akisHatasi: string | null = null;
  let neden = 'stop';
  let ciktiVar = false;

  const isle = function* (olaylar: CliOlayi[]): Generator<StreamPart, boolean> {
    for (const e of olaylar) {
      if (e.tur === 'hata') akisHatasi ??= e.mesaj;
      else if (e.tur === 'bitis') neden = e.neden;
      else if (e.tur === 'kullanim') yield { type: 'usage', prompt: e.istem, completion: e.uretim };
      else if (e.tur === 'dusunce') yield { type: 'reasoning', text: e.metin };
      else {
        for (const p of ayikla.push(e.metin)) {
          if (p.type !== 'reasoning') ciktiVar = true;
          yield p;
          const dongu = p.type === 'delta' ? tekrar.push(p.text) : null;
          if (dongu) {
            yield { type: 'loop', channel: 'content', keep: dongu.keep, period: dongu.period, repeats: dongu.repeats, sample: dongu.sample };
            return true;
          }
        }
        if (ayikla.kesildi) {
          yield { type: 'finish', reason: 'stop' };
          return true;
        }
      }
    }
    return false;
  };

  try {
    for (;;) {
      const x = kuyruk.shift();
      if (!x) {
        await new Promise<void>((r) => (uyandir = r));
        uyandir = null;
        continue;
      }
      if (x.t === 'hata') throw x.e;
      if (x.t === 'veri') {
        if (!coz) {
          if (yield* isle([{ tur: 'metin', metin: duzMetin(x.s) }])) return;
          continue;
        }
        satir += x.s;
        let i: number;
        while ((i = satir.indexOf('\n')) >= 0) {
          const s = satir.slice(0, i);
          satir = satir.slice(i + 1);
          if (yield* isle(coz(s))) return;
        }
        continue;
      }
      // Süreç bitti
      if (coz && satir.trim() && (yield* isle(coz(satir)))) return;
      const son = ayikla.bitir();
      for (const p of son) {
        if (p.type !== 'reasoning') ciktiVar = true;
        yield p;
      }
      const ek = stderrSonu(stderr);
      if (akisHatasi !== null) throw hata(akisHatasi);
      if (x.kod !== 0) throw hata(`${x.kod === null ? 'beklenmedik biçimde kapandı' : `hata koduyla bitti (${x.kod})`}${ek ? `: ${ek}` : '.'}`);
      if (!ciktiVar) throw hata(`boş yanıt döndürdü${ek ? `: ${ek}` : '.'}`);
      yield { type: 'finish', reason: ayikla.yarim ? 'length' : neden };
      return;
    }
  } finally {
    if (sayac) clearTimeout(sayac);
    signal.removeEventListener('abort', iptal);
    durdur(child);
  }
}

/** Akışsız istek (oturum özeti). */
export async function completeCli(o: CliIstegi, signal: AbortSignal): Promise<CompleteResult> {
  let content = '';
  let usage: CompleteResult['usage'] = null;
  for await (const p of streamCli(o, signal)) {
    if (p.type === 'delta') content += p.text;
    else if (p.type === 'usage') usage = { prompt: p.prompt, completion: p.completion };
    else if (p.type === 'loop') content = content.slice(0, p.keep);
    else if (p.type === 'retry') content = '';
  }
  return { content, usage };
}

/** CLI'ı kısa bir komutla çalıştırıp çıktısını döner (sürüm, model listesi). İstem göndermez, ücret doğurmaz. */
export async function cliSor(k: CliKaynagi, args: string[], cwd: string, sureMs = 15_000): Promise<{ ok: boolean; cikti: string }> {
  const env = ortamKur(k);
  const komut = komutCoz(k.komut, env);
  if (!komut) return { ok: false, cikti: '' };
  mkdirSync(cwd, { recursive: true });
  return new Promise((resolve) => {
    let s = '';
    let c: ChildProcess;
    try {
      c = baslat(komut, args, { cwd, env });
    } catch (err) {
      return resolve({ ok: false, cikti: (err as Error).message });
    }
    const t = setTimeout(() => durdur(c), sureMs);
    const ekle = (d: Buffer) => (s = (s + d.toString('utf8')).slice(-20_000));
    c.stdout!.on('data', ekle);
    c.stderr!.on('data', ekle);
    c.stdin!.on('error', () => {});
    c.stdin!.end();
    c.on('error', () => {
      clearTimeout(t);
      resolve({ ok: false, cikti: s });
    });
    c.on('close', (kod) => {
      clearTimeout(t);
      resolve({ ok: kod === 0, cikti: duzMetin(s).trim() });
    });
  });
}
