// kur.bat'ın çalıştırdığı kurulum: depoyla gelen bağımlılıklardan (vendor/) internetsiz olarak teslim paketlerini
// üretir ve kurulum sihirbazını başlatır. Bilgisayarda Node, npm, Visual Studio ya da internet gerekmez.
//
//   kur.bat [--model-yolu <GGUF klasörü>] [--yalniz-paket] [--kontrol] [--teslim <klasör>] [sihirbaz seçenekleri]
//
// Sihirbaz seçenekleri (--rol, --hedef, --hizmet-yok, --evet …) olduğu gibi kur.cmd'ye iletilir: docs/KURULUM.md §3.
// Bu betik yalnızca Node'un kendi modüllerini ve bağımlılıksız kurulum modüllerini kullanır (node_modules henüz yok).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { eksikleriBirlestir, listeOku, NPM_ARSIVI, npmTar, parcalariDogrula, type ParcaListesi } from '../packages/kurulum/src/parcalar.ts';
import { detectHardware } from '../packages/kurulum/src/donanim.ts';
import { bundledKatalog, suggestTier } from '../packages/kurulum/src/katalog.ts';
import { defaultKeyFile } from '../packages/kurulum/src/paket.ts';
import { hazirModelDosyasiVar } from '../packages/kurulum/src/paketler.ts';
import { rolUyusmazligi, tekRol, type TekRol } from '../packages/kurulum/src/tek-rol.ts';
import type { Surumler } from './vendor-hazirla.ts';

const kok = path.resolve(import.meta.dirname, '..');
const vendor = path.join(kok, 'vendor');
/** Deponun modeller\ klasörü: depoyla gelen küçük modeller (parcalar\) ve modelleri-indir.bat'ın indirdikleri. */
const depoModelKlasoru = path.join(kok, 'modeller');
const cli = path.join(kok, 'packages', 'kurulum', 'src', 'cli.ts');
const log = (s = '') => console.log(s);

class KurHata extends Error {}

/** Bu dal hazır GGUF yolunu sihirbazda destekliyor mu (modeller-elle); değilse model klasöründen model paketi üretilir. */
const hazirModelDestegi = existsSync(path.join(kok, 'packages', 'kurulum', 'src', 'model-yerlestir.ts'));

export interface Secenekler {
  modelYollari: string[];
  yalnizPaket: boolean;
  kontrol: boolean;
  teslim: string | null;
  ilet: string[];
  yardim: boolean;
}

/** Bu betiğin kendi seçenekleri ayıklanır, gerisi sihirbaza gider. */
export function secenekler(argv: string[]): Secenekler {
  const s: Secenekler = { modelYollari: [], yalnizPaket: false, kontrol: false, teslim: null, ilet: [], yardim: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const [ad, deger] = a.startsWith('--') ? (a.slice(2).split('=', 2) as [string, string | undefined]) : ['', undefined];
    const sonraki = () => {
      const v = deger ?? argv[++i];
      if (v === undefined || v.startsWith('--')) throw new KurHata(`--${ad} bir değer ister.`);
      return v;
    };
    if (ad === 'model-yolu') s.modelYollari.push(...sonraki().split(';').map((x) => x.trim()).filter(Boolean));
    else if (ad === 'yalniz-paket') s.yalnizPaket = true;
    else if (ad === 'kontrol') s.kontrol = true;
    else if (ad === 'teslim') s.teslim = sonraki();
    else if (ad === 'yardim' || ad === 'help' || a === '/?') s.yardim = true;
    else s.ilet.push(a);
  }
  return s;
}

function calistir(baslik: string, args: string[], o: { cwd?: string } = {}): void {
  log(`\n» ${baslik}`);
  const r = spawnSync(process.execPath, args, { cwd: o.cwd ?? kok, stdio: 'inherit', env: ortam() });
  if (r.status !== 0) throw new KurHata(`${baslik} başarısız (çıkış kodu ${r.status ?? r.signal}).`);
}

/** Alt süreçler depodaki Node/npm'i kullansın (paket üretimi "npm run build" çağırır). */
function ortam(): NodeJS.ProcessEnv {
  const nodeDir = path.join(vendor, 'node');
  return { ...process.env, PATH: `${nodeDir};${process.env.PATH ?? ''}`, npm_config_update_notifier: 'false' };
}

const ozet = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');

/** node_modules: package-lock değiştiyse ya da yoksa depodaki npm önbelleği arşivinden internetsiz kurulur. */
function bagimliliklar(): void {
  const isaret = path.join(kok, 'node_modules', '.yonga-kilit');
  const kilit = ozet(path.join(kok, 'package-lock.json'));
  if (existsSync(isaret) && readFileSync(isaret, 'utf8').trim() === kilit && existsSync(path.join(kok, 'node_modules', '@yonga', 'kurulum'))) {
    log('\n» npm bağımlılıkları kurulu (package-lock değişmemiş).');
    return;
  }
  const npmCli = path.join(vendor, 'node', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const onbellek = mkdtempSync(path.join(tmpdir(), 'yonga-npm-'));
  try {
    npmTar(vendor).x({ file: path.join(vendor, NPM_ARSIVI), cwd: onbellek, sync: true });
    calistir('npm bağımlılıkları depodaki önbellekten kuruluyor (internet kullanılmaz)', [npmCli, 'ci', '--offline', '--cache', onbellek, '--no-audit', '--no-fund']);
  } finally {
    rmSync(onbellek, { recursive: true, force: true });
  }
  writeFileSync(isaret, `${kilit}\n`);
}

async function sor(soru: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(soru)).trim().replace(/^"|"$/g, '');
  } finally {
    rl.close();
  }
}

/**
 * Deponun modeller\ klasörü, içinde model dosyası varsa: depoyla gelen küçük modeller (birleştirildikten sonra),
 * modelleri-indir.bat'ın indirdikleri ya da elle konanlar (parçalar ve bu dosyalar dışındakiler git dışındadır).
 */
function depoModelleri(): string | null {
  const d = depoModelKlasoru;
  if (!existsSync(d)) return null;
  const var_ = readdirSync(d, { recursive: true }).some((f) => String(f).toLowerCase().endsWith('.gguf'));
  return var_ ? d : null;
}

/** Klasörde, depoyla gelen küçük modeller dışında model dosyası var mı (indirilmiş ya da elle konmuş). */
export function digerModelVar(dir: string, liste: ParcaListesi): boolean {
  if (!existsSync(dir)) return false;
  const depodaki = new Set(liste.dosyalar.map((d) => d.yol.toLowerCase()));
  return readdirSync(dir, { recursive: true })
    .map((f) => String(f).replace(/\\/g, '/').toLowerCase())
    .some((f) => !f.startsWith('parcalar/') && /\.(gguf|safetensors)$/.test(f) && !depodaki.has(f));
}

/** Depodaki küçük modelleri (embedding, rerank; modeller\parcalar\) birleştirir ve SHA-256 ile doğrular. */
function depoModelleriniHazirla(): ParcaListesi {
  const liste = listeOku(depoModelKlasoru);
  if (!liste.dosyalar.length) return liste;
  log('\n» Depodaki küçük modeller (embedding, rerank) birleştiriliyor ve doğrulanıyor');
  const birlesen = eksikleriBirlestir(depoModelKlasoru, liste);
  const sorunlar = parcalariDogrula(depoModelKlasoru, liste);
  if (sorunlar.length) {
    for (const x of sorunlar) log(`  ${x}`);
    throw new KurHata('modeller\\parcalar\\ içindeki model parçaları eksik ya da bozuk. kur.bat\'ı yeniden çalıştırın; sürerse depoyu yeniden klonlayın.');
  }
  log(`  tamam${birlesen.length ? ` (${birlesen.length} dosya birleştirildi)` : ''}`);
  return liste;
}

/**
 * Sihirbazın `--modeller` seçeneği imzalı model PAKETİ ister. Hazır model dosyalarının klasörü verildiyse (MANIFEST.json
 * yok) kastedilen `--model-yolu`dur: sihirbaza iletilmez, model klasörlerine eklenir (dal adları "modeller-…" olduğundan
 * sık karışır). Taşınan klasörleri döner.
 */
export function modellerSecenegiDuzelt(s: Secenekler): string[] {
  const tasinan: string[] = [];
  const ilet: string[] = [];
  for (let i = 0; i < s.ilet.length; i++) {
    const a = s.ilet[i]!;
    const esit = a.toLowerCase().startsWith('--modeller=') ? a.slice('--modeller='.length) : null;
    const deger = esit ?? (a.toLowerCase() === '--modeller' ? s.ilet[i + 1] : undefined);
    if (deger !== undefined && existsSync(deger) && !existsSync(path.join(deger, 'MANIFEST.json')) && hazirModelDosyasiVar(deger)) {
      s.modelYollari.push(deger);
      tasinan.push(deger);
      if (esit === null) i++;
      continue;
    }
    ilet.push(a);
  }
  s.ilet = ilet;
  return tasinan;
}

/** Tek rollü dalda (client, server) uymayan seçenek: hiçbir şey hazırlanmadan durulur. */
export function dalSecenekleriniDenetle(s: Secenekler, rol: TekRol | null): void {
  if (!rol) return;
  const i = s.ilet.findIndex((a) => /^--rol(=|$)/i.test(a));
  const istenen = i < 0 ? null : s.ilet[i]!.includes('=') ? s.ilet[i]!.split('=', 2)[1]! : (s.ilet[i + 1] ?? null);
  const uymayan = rolUyusmazligi(rol, istenen);
  if (uymayan) throw new KurHata(uymayan);
  if (rol === 'istemci') {
    const model = s.modelYollari.length || s.ilet.some((a) => /^--(modeller|model|model-klasoru|katman|motor|motor-portu)(=|$)/i.test(a));
    if (model) throw new KurHata('Bu dal ("client") model ve motor kurmaz: modeller sunucuda çalışır. Model seçeneklerini "server" dalının kur.bat\'ına verin.');
  }
}

function cmdArg(s: string): string {
  return /[\s&()^|<>"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main(): Promise<number> {
  const s = secenekler(process.argv.slice(2));
  const surum = JSON.parse(readFileSync(path.join(vendor, 'surumler.json'), 'utf8')) as Surumler;
  const rol = tekRol(surum.rol);
  if (!s.yardim) dalSecenekleriniDenetle(s, rol);
  for (const m of modellerSecenegiDuzelt(s)) {
    log(`NOT: ${m} bir model paketi değil (MANIFEST.json yok); içindeki hazır model dosyaları --model-yolu ile verilmiş gibi kullanılıyor.`);
  }
  if (s.yardim) {
    log(readFileSync(path.join(kok, 'kur.bat'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('rem ')).map((l) => l.slice(4)).join('\n'));
    return 0;
  }
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new KurHata('kur.bat yalnızca 64 bit Windows içindir.');
  const uygulamaSurum = (JSON.parse(readFileSync(path.join(kok, 'package.json'), 'utf8')) as { version: string }).version;
  const etkilesimli = !!process.stdin.isTTY && !s.ilet.includes('--evet');
  const icindekiler = [`Node ${surum.node}`, ...(surum.motor ? [`llama.cpp ${surum.motor.llama}`, `CUDA ${surum.motor.cuda}`] : []), ...(surum.araclar ? [`araçlar ${surum.araclar}`] : [])];
  log(`Yonga ${uygulamaSurum} — depodan internetsiz ${rol === 'istemci' ? 'istemci kurulumu' : rol === 'sunucu' ? 'sunucu kurulumu' : 'kurulum'} (${icindekiler.join(', ')})`);

  log('\n» Büyük dosyalar doğrulanıyor (SHA-256)');
  const sorunlar = parcalariDogrula(vendor);
  if (sorunlar.length) {
    for (const x of sorunlar) log(`  ${x}`);
    throw new KurHata('vendor\\ içindeki dosyalar eksik ya da bozuk. kur.bat\'ı yeniden çalıştırın; sürerse depoyu yeniden klonlayın.');
  }
  log('  tamam');

  bagimliliklar();

  // Modeller: --model-yolu klasörleri + deponun modeller\ klasörü (küçük modeller depoyla gelir, modelleri-indir.bat da
  // buraya indirir). Klasör verilmediyse ve depoda küçük modellerden başkası yoksa diğerlerinin yeri sorulur.
  // client dalında model yoktur ve sorulmaz.
  const depoListesi = depoModelleriniHazirla();
  if (rol !== 'istemci' && !s.modelYollari.length && etkilesimli && !s.yalnizPaket && !digerModelVar(depoModelKlasoru, depoListesi)) {
    log(`\nDeponun modeller\\ klasöründe ${depoListesi.dosyalar.length ? 'yalnızca küçük modeller (embedding, rerank) var' : 'model yok'}.`);
    log('Sohbet modelleri internetli bir bilgisayarda modelleri-indir.bat ile indirilebilir.');
    const c = await sor(`Diğer model dosyaları (GGUF) hangi klasörde? ${hazirModelDestegi ? 'Klasör ya da dosya yolu' : 'Klasör yolu'} (birden çoksa ; ile); yoksa boş bırakın, sonradan da eklenebilir: `);
    s.modelYollari.push(...c.split(';').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean));
  }
  for (const m of s.modelYollari) if (!existsSync(m)) throw new KurHata(`Model klasörü yok: ${m}`);
  const depo = rol === 'istemci' ? null : depoModelleri();
  if (depo && !s.modelYollari.some((m) => path.resolve(m).toLowerCase() === depo.toLowerCase())) s.modelYollari.push(depo);
  if (s.modelYollari.length) log(`\nModel dosyaları: ${s.modelYollari.map((m) => path.resolve(m)).join(', ')}`);

  // İmza anahtarı: paketler bu bilgisayarda imzalanır; güncellemeler de aynı anahtarla imzalanmalı
  if (!existsSync(defaultKeyFile())) {
    calistir('İmza anahtarı oluşturuluyor (bir kez)', [cli, 'anahtar-olustur']);
  } else log(`\n» İmza anahtarı: ${defaultKeyFile()}`);

  const varsayilanTeslim = path.join(kok, 'dist', 'teslim');
  const teslim = path.resolve(s.teslim ?? varsayilanTeslim);
  // Varsayılan klasör yalnızca bu betiğin ürettiği paketleri tutar: eski sürümler sihirbazı şaşırtmasın
  if (teslim === varsayilanTeslim) rmSync(teslim, { recursive: true, force: true });
  const ortak = ['--cikti', teslim, '--uzerine-yaz'];

  calistir('Uygulama paketi', [cli, 'paket', ...(s.kontrol ? [] : ['--kontrol-yok']), ...ortak]);
  if (surum.motor) {
    calistir(surum.gorsel ? 'Motor paketi (llama.cpp + görsel üretimi)' : 'Motor paketi (llama.cpp)', [
      cli,
      'motor-paketi',
      path.join(vendor, ...surum.motor.klasor.split('/')),
      '--llama',
      surum.motor.llama,
      '--cuda',
      surum.motor.cuda,
      '--crt',
      path.join(vendor, 'motor', 'vc-crt'),
      ...(surum.gorsel ? ['--sd', path.join(vendor, ...surum.gorsel.klasor.split('/')), '--sd-surum', surum.gorsel.surum] : []),
      ...ortak,
    ]);
  }
  if (surum.araclar) {
    calistir('Araç paketi (clang, cmake, ninja, cppcheck, python, qemu)', [cli, 'araclar-paketi', path.join(vendor, 'araclar'), '--surum', surum.araclar, ...ortak]);
  }
  calistir('Sistem bileşenleri paketi (VC++)', [
    cli,
    'bagimliliklar-paketi',
    '--surum',
    surum.bagimliliklar,
    '--vc-redist',
    path.join(vendor, 'bagimliliklar', 'vc_redist.x64.exe'),
    ...ortak,
  ]);

  const ilet = [...s.ilet];
  if (s.modelYollari.length) {
    if (hazirModelDestegi) {
      for (const m of s.modelYollari) ilet.push('--model-yolu', path.resolve(m));
    } else {
      const ki = ilet.indexOf('--katman');
      const katman = ki >= 0 && ilet[ki + 1] ? ilet[ki + 1]! : suggestTier(bundledKatalog(), detectHardware()).katman.ad;
      calistir(`Model paketi (${katman})`, [cli, 'model-paketi', '--katman', katman, ...s.modelYollari.map((m) => path.resolve(m)), ...ortak]);
    }
  }

  const uygulama = path.join(teslim, `yonga-${uygulamaSurum}-win32-x64`);
  if (!existsSync(path.join(uygulama, 'kur.cmd'))) throw new KurHata(`Uygulama paketi bulunamadı: ${uygulama}`);
  log(`\nTeslim paketleri hazır: ${teslim}`);
  log('  (Bu klasör başka bilgisayarlara kurulum için de taşınabilir: kur.cmd ile başlar.)');
  if (s.yalnizPaket) return 0;

  log('\n» Kurulum sihirbazı');
  const komut = [path.join(uygulama, 'kur.cmd'), ...ilet].map(cmdArg).join(' ');
  const r = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${komut}"`], { stdio: 'inherit', windowsVerbatimArguments: true, env: ortam() });
  return r.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().then(
    (k) => process.exit(k),
    (e: unknown) => {
      console.error(`\nHATA: ${e instanceof KurHata ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      process.exit(1);
    },
  );
}
