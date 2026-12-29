// Kurulum sihirbazı (KUR.cmd / kur.cmd çift tıklanınca). Üç rol:
//   1) Tek bilgisayar  — Gateway + motorlar + ajan aynı bilgisayarda (yönetici izni gerekir)
//   2) Sunucu          — diğer bilgisayarlar bağlanır; kurulumdan sonra ekransız çalışabilir (yönetici izni gerekir)
//   3) Geliştirici     — sunucuya bağlanan ajan (yönetici izni gerekmez)
// Sunucu rollerinde yönetici değilse kendini yönetici olarak yeni pencerede yeniden açar (UAC'yi kullanıcı onaylar).
// Her soru bir bayrakla da verilebilir; --evet ile hiç soru sorulmaz (sessiz kurulum).
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { denetle, durumSatirlari } from './bagimlilik.ts';
import { diskInfo } from './donanim.ts';
import { bundledKatalog, suggestTier } from './katalog.ts';
import { defaultRoot, install } from './install.ts';
import { hasServer, type Role } from './layout.ts';
import { MANIFEST, PackageError, PLATFORM } from './manifest.ts';
import { findPackages, hazirModelDosyasiVar, kopyalanacakModelBoyutu, paketKlasoruDenetle, type FoundPackage } from './paketler.ts';
import { localNetworks, passwordProblem } from './saglama.ts';
import { printHardware } from './sunucu-kur.ts';
import { alinacakMi, gerekenAlan, modelleriYerlestir, parseAtamalar } from './model-yerlestir.ts';
import type { ServiceAccount } from './sunucu.ts';
import { rolUyusmazligi, TEK_ROL, tekRol } from './tek-rol.ts';
import { isAdmin, isWindows, relaunchElevated } from './win.ts';

type Log = (s: string) => void;

export interface Args {
  str(k: string): string | null;
  has(k: string): boolean;
  /** Tekrarlanabilen bayrağın bütün değerleri */
  all(k: string): string[];
}

/** Sihirbazın bayrakları (cli.ts VALUE_FLAGS'e eklenir). */
export const WIZARD_VALUE_FLAGS = ['rol', 'hedef', 'sunucu', 'port', 'hesap', 'motor', 'modeller', 'katman', 'model-klasoru', 'parola-dosyasi', 'ag', 'model-yolu', 'model', 'motor-portu'];
/** Birden çok kez verilebilen bayraklar (hepsi iletilir) */
const WIZARD_MULTI_FLAGS = ['model-yolu', 'model'];
const WIZARD_BOOL_FLAGS = ['hizmet-yok', 'uyku-acik', 'uyku-kapat', 'motor-bekleme-yok', 'path-yok', 'kisayol-yok', 'acilis-yok', 'evet', 'tasi'];

export async function ask(q: string, def: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const a = (await rl.question(`${q} [${def}]: `)).trim();
    return a || def;
  } finally {
    rl.close();
  }
}

const yes = (s: string) => /^(e|evet|y|yes)$/i.test(s.trim());

/** Ekrana yansıtmadan okur (her karakter için *). Ctrl+C iptal eder. */
export function askHidden(q: string): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(`${q}: `);
  return new Promise((resolve, reject) => {
    let s = '';
    const cleanup = () => {
      stdin.off('data', onData);
      stdin.setRawMode?.(false);
      stdin.pause();
    };
    const onData = (buf: Buffer | string) => {
      for (const c of buf.toString('utf8')) {
        if (c === '\r' || c === '\n') {
          cleanup();
          process.stdout.write('\n');
          return resolve(s);
        }
        if (c === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          return reject(new PackageError('İptal edildi.'));
        }
        if (c === '\u0008' || c === '\u007f') {
          if (s) {
            s = s.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        if (c >= ' ') {
          s += c;
          process.stdout.write('*');
        }
      }
    };
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

/**
 * Yönetici parolası: --parola-dosyasi (ilk satır) ya da etkileşimli gizli giriş (iki kez). Etkileşim yoksa ve dosya
 * verilmediyse null (model sunucuları sonra "yonga-kurulum modelleri-tanimla" ile tanımlanır).
 */
export async function readPassword(a: Args, interactive: boolean, confirm: boolean): Promise<string | null> {
  const f = a.str('parola-dosyasi');
  if (f) {
    if (!existsSync(f)) throw new PackageError(`Parola dosyası yok: ${f}`);
    const p = readFileSync(f, 'utf8').split(/\r?\n/)[0]!.trim();
    const bad = passwordProblem(p);
    if (bad) throw new PackageError(`Parola dosyası: ${bad}`);
    return p;
  }
  if (!interactive) return null;
  for (;;) {
    const p = await askHidden('Yönetici parolası (en az 10 karakter; web arayüzünde Yönetim için)');
    const bad = passwordProblem(p);
    if (bad) {
      console.log(bad);
      continue;
    }
    if (!confirm) return p;
    if ((await askHidden('Parola (tekrar)')) === p) return p;
    console.log('Parolalar aynı değil, yeniden deneyin.');
  }
}

const CIDR = /^(\d{1,3})(\.\d{1,3}){3}(\/\d{1,2})?$/;

export function parseNetworks(s: string): string[] {
  const list = s.split(/[,\s]+/).filter(Boolean);
  for (const n of list) {
    const [ip, bits] = n.split('/');
    if (!CIDR.test(n) || ip!.split('.').some((p) => Number(p) > 255) || (bits !== undefined && Number(bits) > 32)) {
      throw new PackageError(`Geçersiz ağ: ${n} (ör. 192.168.1.0/24)`);
    }
  }
  return list;
}

/** Port bu bilgisayarda dinlenebilir mi (127.0.0.1)? Başka bir program kullanıyorsa false. */
export function portBos(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.listen({ host: '127.0.0.1', port, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

/** K0 < K1 < K1.5 < K2 … (ara katmanlar ondalıklı; "K1.5" 15 değil 1,5 sayılır) */
const TIER_ORDER = (k: string) => Number.parseFloat(k.replace(/^[^\d]+/, '')) || 0;
const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;

/** Önerilen katmanın paketi; yoksa önerilenden küçük en büyük; o da yoksa en küçük. */
export function pickModelPack(packs: FoundPackage[], suggested: string): FoundPackage | null {
  if (!packs.length) return null;
  const exact = packs.find((p) => p.katman === suggested);
  if (exact) return exact;
  const s = TIER_ORDER(suggested);
  const lower = packs.filter((p) => TIER_ORDER(p.katman ?? '') <= s).sort((a, b) => TIER_ORDER(b.katman ?? '') - TIER_ORDER(a.katman ?? ''));
  return lower[0] ?? [...packs].sort((a, b) => TIER_ORDER(a.katman ?? '') - TIER_ORDER(b.katman ?? ''))[0]!;
}

function forwardArgs(a: Args): string[] {
  const out: string[] = [];
  for (const k of WIZARD_VALUE_FLAGS) if (k !== 'rol' && !WIZARD_MULTI_FLAGS.includes(k) && a.str(k)) out.push(`--${k}`, a.str(k)!);
  for (const k of WIZARD_MULTI_FLAGS) for (const v of a.all(k)) out.push(`--${k}`, v);
  for (const k of WIZARD_BOOL_FLAGS) if (a.has(k)) out.push(`--${k}`);
  return out;
}

export async function installWizard(a: Args, packageDir: string, log: Log): Promise<number> {
  const interactive = !!process.stdin.isTTY && !a.has('evet');
  // client / server dalından üretilen paket (kur.cmd --yalniz-rol verir): rol sorulmaz, başkası kurulmaz
  const yalnizRol = tekRol(a.str('yalniz-rol'));
  const uymayan = rolUyusmazligi(yalnizRol, a.str('rol'));
  if (uymayan) throw new PackageError(uymayan);
  let role = (yalnizRol ?? a.str('rol')) as Role | null;
  if (yalnizRol && interactive) log(`Yonga kurulumu — bu paket yalnızca ${TEK_ROL[yalnizRol].ad} kurar.\n`);
  if (!role && interactive) {
    log('Yonga kurulumu\n');
    log('  1) Tek bilgisayar — sunucu ve ajan bu bilgisayarda (yönetici izni gerekir)');
    log('  2) Sunucu         — diğer bilgisayarlar bağlanır; kurulumdan sonra ekransız çalışabilir (yönetici izni gerekir)');
    log('  3) Geliştirici    — sunucuya bağlanan ajan (yönetici izni gerekmez)\n');
    const c = await ask('Seçim', '1');
    role = c === '2' ? 'sunucu' : c === '3' ? 'istemci' : 'tek';
  }
  if (role !== 'tek' && role !== 'sunucu' && role !== 'istemci') throw new PackageError('--rol tek|sunucu|istemci verin.');
  const service = hasServer(role) && !a.has('hizmet-yok');

  if (service && isWindows && !isAdmin()) {
    if (!interactive) throw new PackageError('Sunucu kurulumu yönetici izni ister: komut istemini "Yönetici olarak çalıştır" ile açın (ya da --hizmet-yok).');
    log('\nBu kurulum yönetici izni ister (hizmet, güvenlik duvarı, güç ayarı). Açılacak Windows onay penceresinde "Evet" deyin…');
    const r = relaunchElevated(path.join(packageDir, 'kur.cmd'), ['--rol', role, ...forwardArgs(a)]);
    if (!r.ok) throw new PackageError(`Yönetici izni alınamadı${r.out ? ` (${r.out.split(/\r?\n/)[0]})` : ''}. Yönetici olarak açılan komut isteminde: kur.cmd --rol ${role}`);
    log('Kurulum yönetici izniyle açılan yeni pencerede sürüyor; bu pencereyi kapatabilirsiniz.');
    return 0;
  }

  const root = path.resolve(a.str('hedef') ?? (interactive ? await ask('Kurulum klasörü', defaultRoot(role)) : defaultRoot(role)));
  const port = a.str('port') ? Number(a.str('port')) : undefined;
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new PackageError('Geçersiz port.');
  const motorPortu = a.str('motor-portu') ? Number(a.str('motor-portu')) : undefined;
  if (motorPortu !== undefined && !(Number.isInteger(motorPortu) && motorPortu >= 1024 && motorPortu <= 65533)) {
    throw new PackageError('Geçersiz --motor-portu: 1024–65533 arası tam sayı (router bu port, embedding +1, rerank +2).');
  }
  if (motorPortu !== undefined && (port ?? 8780) >= motorPortu && (port ?? 8780) <= motorPortu + 2) {
    throw new PackageError(`Gateway portu (${port ?? 8780}) motor portlarıyla (${motorPortu}–${motorPortu + 2}) çakışıyor.`);
  }
  const account = (a.str('hesap') ?? 'ag-hizmeti') as ServiceAccount;
  if (account !== 'ag-hizmeti' && account !== 'sistem') throw new PackageError('--hesap ag-hizmeti|sistem');

  // ---------------------------------------------------------------- istemci
  if (role === 'istemci') {
    let server = a.str('sunucu');
    if (!server && interactive) {
      const s = await ask('Sunucu adresi (ör. http://sunucu:8780; boş bırakılırsa sonra ayarlanır)', '-');
      server = s === '-' ? null : s;
    }
    if (server && !/^https?:\/\/[^/\s]+/i.test(server)) throw new PackageError(`Geçersiz sunucu adresi: ${server}`);
    if (server) {
      try {
        const r = await fetch(`${server.replace(/\/+$/, '')}/api/me`, { signal: AbortSignal.timeout(5000) });
        log(r.ok ? `Sunucuya ulaşıldı: ${server}` : `UYARI: sunucu yanıt verdi ama erişim reddedildi (${r.status}); yönetici bu bilgisayarın IP'sine izin vermeli.`);
      } catch {
        log(`UYARI: ${server} adresine şu an ulaşılamıyor (kurulum sürüyor; adres sonra ~/.yonga/config.json'dan düzeltilebilir).`);
      }
    }
    await install({ packageDir, role, root, server, addPath: !a.has('path-yok'), shortcut: !a.has('kisayol-yok'), acilis: !a.has('acilis-yok'), log });
    return 0;
  }

  // ---------------------------------------------------------------- sunucu / tek
  const diskRoot = path.dirname(packageDir);
  const found = findPackages(diskRoot);
  const engines = found.filter((p) => p.urun === 'yonga-motor' && p.platform === PLATFORM).sort((x, y) => (x.surum < y.surum ? 1 : -1));
  const modelPacks = found.filter((p) => p.urun === 'yonga-modeller');
  // Paket bekleyen seçeneğe paket olmayan klasör verildiyse hiçbir şey kurulmadan dur (yarım kurulum kalmasın).
  // Bu dal hazır model dosyalarını paketsiz yerleştirir: --modeller ile onların klasörü verildiyse --model-yolu sayılır.
  if (a.str('motor')) paketKlasoruDenetle(path.resolve(a.str('motor')!), 'motor');
  const modellerKlasoru = a.str('modeller') ? path.resolve(a.str('modeller')!) : null;
  const modellerHazir = modellerKlasoru && !existsSync(path.join(modellerKlasoru, MANIFEST)) && hazirModelDosyasiVar(modellerKlasoru) ? modellerKlasoru : null;
  if (modellerHazir) log(`\nNOT: ${modellerHazir} bir model paketi değil (MANIFEST.json yok); içindeki hazır model dosyaları --model-yolu ile verilmiş gibi kullanılıyor.`);
  else if (modellerKlasoru) paketKlasoruDenetle(modellerKlasoru, 'model');

  log('\nDonanım:');
  const hw = printHardware((l) => log(`  ${l}`), path.parse(root).root);
  const sug = suggestTier(bundledKatalog(), hw);
  log(`\nÖnerilen model katmanı: ${sug.katman.ad} — ${sug.katman.baslik}`);
  for (const n of sug.nedenler) log(`  ${n}`);
  for (const u of sug.uyarilar) log(`  UYARI: ${u}`);

  const enginePackage = a.str('motor') ?? engines[0]?.dir ?? null;
  if (!enginePackage) log(`\nUYARI: ${diskRoot} içinde bu platform (${PLATFORM}) için motor paketi yok; motorlar başlatılmayacak.`);
  else log(`\nMotor paketi: ${path.basename(enginePackage)}`);

  let modelsPackage = modellerHazir ? null : a.str('modeller');
  let packSize = modelsPackage ? (found.find((p) => path.resolve(p.dir) === path.resolve(modelsPackage!))?.boyut ?? 0) : 0;
  if (!modelsPackage) {
    const def = pickModelPack(modelPacks, sug.katman.ad);
    if (!def) log(`${diskRoot} içinde model paketi yok.`);
    else if (interactive && modelPacks.length > 1) {
      log('\nModel paketleri:');
      const sorted = [...modelPacks].sort((x, y) => TIER_ORDER(x.katman ?? '') - TIER_ORDER(y.katman ?? ''));
      const k = bundledKatalog();
      sorted.forEach((p, i) => {
        const t = k.katmanlar.find((x) => x.ad === p.katman);
        log(`  ${i + 1}) ${p.katman} — ${t?.baslik ?? '?'} (${gb(p.boyut)})${p === def ? '  [önerilen]' : ''}`);
      });
      const c = Number(await ask('Seçim', String(sorted.indexOf(def) + 1)));
      const chosen = sorted[c - 1] ?? def;
      modelsPackage = chosen.dir;
      packSize = chosen.boyut;
    } else {
      modelsPackage = def.dir;
      packSize = def.boyut;
      log(`Model paketi: ${path.basename(def.dir)} (${gb(def.boyut)})`);
    }
  }

  // Bu bilgisayarda hazır model dosyaları (paketsiz): klasör ya da dosya yolu elle verilir
  let modelYollari = [...a.all('model-yolu'), ...(modellerHazir ? [modellerHazir] : [])];
  let modelAtamalari = parseAtamalar(a.all('model'));
  if (interactive && !modelYollari.length && !modelAtamalari.length) {
    const s = await ask('\nBu bilgisayarda hazır model dosyaları (GGUF) var mı? Klasör ya da dosya yolu (birden çoksa ; ile, yoksa -)', '-');
    if (s.trim() !== '-') modelYollari = s.split(';').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean);
  }

  let modelDir = path.resolve(a.str('model-klasoru') ?? path.join(root, 'modeller'));
  if (modelsPackage) {
    for (;;) {
      const d = diskInfo(path.parse(modelDir).root);
      // Klasörde zaten duran model dosyaları yeniden kopyalanmaz; yalnızca eksikler yer ister.
      const copy = kopyalanacakModelBoyutu(modelsPackage, modelDir) ?? packSize;
      const need = copy * 1.02;
      if (!d || !copy || d.bosMiB * 1048576 >= need) break;
      const msg = `${modelDir} diskinde ${gb(d.bosMiB * 1048576)} boş; model paketinden kopyalanacak dosyalar ${gb(copy)} ister.`;
      if (!interactive) throw new PackageError(`${msg} --model-klasoru ile başka bir disk verin.`);
      log(`UYARI: ${msg}`);
      modelDir = path.resolve(await ask('Model klasörü (başka bir disk)', 'D:\\Yonga-modeller'));
    }
  }

  let tasi = a.has('tasi');
  let elleOzet = '';
  if (modelYollari.length || modelAtamalari.length) {
    log('\nHazır model dosyaları:');
    const katman = a.str('katman') ?? (modelsPackage ? found.find((p) => path.resolve(p.dir) === path.resolve(modelsPackage!))?.katman : null) ?? sug.katman.ad;
    const on = await modelleriYerlestir({ inst: null, kaynaklar: modelYollari, atamalar: modelAtamalari, modelDir, katman, deneme: true, log: (l) => log(`  ${l}`) });
    const alinacak = on.modeller.filter(alinacakMi);
    if (!alinacak.length) {
      log('  Kullanılabilecek model bulunamadı; bu yollar atlanıyor.');
      modelYollari = [];
      modelAtamalari = [];
    } else {
      if (interactive && !tasi) tasi = /^t/i.test(await ask('Dosyalar kopyalansın mı, taşınsın mı? (k: kopyala · t: taşı, aynı diskte anında; kaynak klasörden çıkar)', 'k'));
      for (;;) {
        const need = gerekenAlan({ dosyalar: on.dosyalar, modelDir }, tasi);
        const d = diskInfo(path.parse(modelDir).root);
        if (!need || !d || d.bosMiB * 1048576 >= need * 1.01) break;
        const msg = `${modelDir} diskinde ${gb(d.bosMiB * 1048576)} boş; hazır modeller ${gb(need)} ister.`;
        if (!interactive) throw new PackageError(`${msg} --model-klasoru ile başka bir disk${tasi ? '' : ' ya da aynı diskteyse --tasi'} verin.`);
        log(`UYARI: ${msg}`);
        modelDir = path.resolve(await ask('Model klasörü (başka bir disk)', 'D:\\Yonga-modeller'));
      }
      elleOzet = `${alinacak.map((m) => m.ad).join(', ')} ${tasi ? 'taşınacak' : 'kopyalanacak'}`;
    }
  }
  if (!modelsPackage && !elleOzet) log('\nUYARI: model yok; motorlar başlatılmayacak (sonra: yonga-kurulum modeller-ekle <klasör> ya da modeller-kur <paket>).');

  let networks: string[] = [];
  if (role === 'sunucu') {
    const nets = localNetworks();
    const def = a.str('ag') ?? (nets.map((n) => n.cidr).join(',') || '');
    const s = interactive ? await ask('Bağlanabilecek ağ(lar), virgülle (boş: yalnızca IP listesinden elle)', def || '-') : def;
    networks = s === '-' ? [] : parseNetworks(s);
  }

  // Sistem bileşenleri: kurulamayacak bir eksik (ör. 32 bit Windows) varsa hiç başlamadan durur.
  log('\nBağımlılıklar:');
  const on = await denetle({ rol: role, inst: null, paketler: found, donanim: hw, yonetici: isWindows ? isAdmin() : true }, ['windows', 'vc-calisma-zamani', 'nvidia-surucu']);
  for (const l of durumSatirlari(on)) log(`  ${l}`);
  const win = on.find((d) => d.ad === 'windows');
  if (win && win.durum !== 'tamam') throw new PackageError(`Bu Windows desteklenmiyor: ${win.ayrinti}`);
  const kurulacak = on.filter((d) => d.durum !== 'tamam' && d.kaynak).map((d) => d.baslik);

  // Portlar: başka bir program kullanıyorsa Gateway ya da motor açılamaz. Yalnızca uyarı (yeniden kurulumda kendi
  // hizmetimiz de kullanıyor olabilir).
  const mp = motorPortu ?? 8800;
  const portlar: [number, string][] = [[port ?? 8780, 'Gateway'], ...(enginePackage ? ([[mp, 'router motoru'], [mp + 1, 'embedding motoru'], [mp + 2, 'rerank motoru']] as [number, string][]) : [])];
  const dolu: string[] = [];
  for (const [p, ne] of portlar) if (!(await portBos(p))) dolu.push(`${p} (${ne})`);
  if (dolu.length) {
    log(`\nUYARI: şu portlar bu bilgisayarda kullanımda: ${dolu.join(', ')}.`);
    log('  Başka bir program kullanıyorsa o bileşen açılamaz. Başka port için: --port <n> (Gateway), --motor-portu <n> (motorlar; n, n+1, n+2).');
  }

  const power = role === 'sunucu' ? !a.has('uyku-acik') : a.has('uyku-kapat');
  // Hizmetsiz kurulumda parola yalnızca dosyadan alınır (yoksa web arayüzü ilk açılışta sorar).
  const adminPassword = service ? await readPassword(a, interactive, true) : a.str('parola-dosyasi') ? await readPassword(a, false, false) : null;

  log('\nÖzet:');
  log(`  Rol:            ${role === 'tek' ? 'tek bilgisayar (sunucu + ajan)' : 'sunucu'}`);
  log(`  Klasör:         ${root}`);
  if (modelsPackage) log(`  Modeller:       ${path.basename(modelsPackage)} → ${modelDir}`);
  if (elleOzet) log(`  Hazır modeller: ${elleOzet} → ${modelDir}`);
  if (a.str('katman')) log(`  Katman:         ${a.str('katman')}`);
  log(`  Portlar:        Gateway ${port ?? 8780}${enginePackage ? `, motorlar ${mp}–${mp + 2}` : ''}`);
  log(`  Hizmet:         ${service ? `açılışta, oturum açmadan (${account === 'ag-hizmeti' ? 'NETWORK SERVICE' : 'SYSTEM'})` : 'kurulmayacak'}`);
  if (role === 'sunucu') log(`  İzinli ağlar:   ${networks.join(', ') || '(yok — Yönetim → IP listesi)'}`);
  if (role === 'sunucu') log(`  Uyku:           ${power ? 'kapatılacak (ekransız sunucu)' : 'değiştirilmeyecek'}`);
  log(`  Yönetici:       ${adminPassword ? 'parola belirlenecek' : `parola sonra (http://localhost:${port ?? 8780} → Yönetim)`}`);
  if (kurulacak.length) log(`  Bağımlılık:     ${kurulacak.join(', ')} teslim diskinden kurulacak`);
  if (interactive && !yes(await ask('\nKurulsun mu? (E/h)', 'E'))) {
    log('Vazgeçildi.');
    return 1;
  }
  log('');
  await install({
    packageDir,
    role,
    root,
    port,
    service,
    account,
    enginePackage,
    modelsPackage,
    modelDir,
    tier: a.str('katman'),
    modelYollari,
    modelAtamalari,
    tasi,
    adminPassword,
    networks,
    power,
    yalnizRol,
    waitEngines: !a.has('motor-bekleme-yok'),
    motorPortu,
    addPath: !a.has('path-yok'),
    shortcut: !a.has('kisayol-yok'),
    acilis: !a.has('acilis-yok'),
    log,
  });
  return 0;
}
