// Kurulum paketi üretimi (geliştirme bilgisayarında):  npm run paket
//
//   yonga-<sürüm>-<platform>\
//     kur.cmd               ilk kurulum (çift tıklanabilir)
//     BENIOKU.txt
//     imza-anahtari.pem     açık anahtar (ilk kurulumda güven çapası)
//     MANIFEST.json/.sig    dosya listesi + özetler, Ed25519 imzalı
//     node\node.exe         sabit Node.js sürümü (bu bilgisayardaki node)
//     app\                  kaynak (TypeScript, derleme yok) + derlenmiş web arayüzü + üretim bağımlılıkları
//
// Bağımlılıklar package-lock.json'dan çıkarılır: yalnızca çalışma anında gereken paketler ve bunların
// bağımlılıkları kopyalanır (web arayüzünün bağımlılıkları zaten dist içine derlenmiştir).
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import {
  buildManifest,
  fingerprint,
  generateKeys,
  isValidVersion,
  manifestBytes,
  MANIFEST,
  PACKAGE_KEY,
  PackageError,
  PLATFORM,
  publicFromPrivate,
  signBytes,
  SIGNATURE,
  totalSize,
  type Manifest,
} from './manifest.ts';
import { depoRolu, TEK_ROL, type TekRol } from './tek-rol.ts';

/** Pakete giren çalışma alanları (web arayüzü yalnızca derlenmiş hâliyle girer). */
const WORKSPACES = ['packages/protocol', 'packages/core', 'packages/documents', 'packages/embedded', 'packages/kurulum', 'packages/olcum', 'apps/gateway', 'apps/agent'];
/** Çalışma alanı içinden kopyalanan klasörler (gorevler: ölçüm düzeneğinin C/C++ görev seti). */
const WORKSPACE_DIRS = ['src', 'dev', 'gorevler'];
/** node_modules kopyalanırken atlanan dosyalar (çalışma anında gerekmez). */
const SKIP_IN_MODULES = /\.(map|d\.ts|d\.mts|d\.cts)$/i;

/**
 * Özel imza anahtarı: YONGA_IMZA_ANAHTARI, yoksa ~/.yonga-imza/imza-ozel.pem. Ürünün eski adıyla (Ajan) oluşturulmuş
 * anahtar (AJAN_IMZA_ANAHTARI ya da ~/.ajan-imza) varsa o kullanılır: kurulu sistemler yalnızca o anahtarı tanır,
 * yeni anahtar üretmek güncellemeleri bozar.
 */
export function defaultKeyFile(): string {
  const env = process.env.YONGA_IMZA_ANAHTARI ?? process.env.AJAN_IMZA_ANAHTARI;
  if (env) return env;
  const yeni = path.join(homedir(), '.yonga-imza', 'imza-ozel.pem');
  const eski = path.join(homedir(), '.ajan-imza', 'imza-ozel.pem');
  return !existsSync(yeni) && existsSync(eski) ? eski : yeni;
}

export function createSigningKey(file = defaultKeyFile()): { file: string; fingerprint: string; publicPem: string } {
  if (existsSync(file)) throw new PackageError(`İmza anahtarı zaten var: ${file}`);
  const { publicPem, privatePem } = generateKeys();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, privatePem, { mode: 0o600 });
  writeFileSync(file.replace(/\.pem$/i, '') + '.pub.pem', publicPem);
  return { file, fingerprint: fingerprint(publicPem), publicPem };
}

export function loadKey(file: string): { privatePem: string; publicPem: string } {
  if (!existsSync(file)) {
    throw new PackageError(
      `İmza anahtarı bulunamadı: ${file}\nBir kez oluşturun:  npm run paket:anahtar   (anahtarı yedekleyin; kaybolursa istemciler yeni paketleri doğrulayamaz)`,
    );
  }
  const privatePem = readFileSync(file, 'utf8');
  return { privatePem, publicPem: publicFromPrivate(privatePem) };
}

interface LockEntry {
  version?: string;
  license?: string;
  link?: boolean;
  dev?: boolean;
  optional?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** package-lock.json'dan çalışma anı bağımlılık kapanışı (node_modules/... anahtarları). */
export function runtimeModules(repo: string, workspaces = WORKSPACES): { key: string; name: string; version: string; license: string }[] {
  const lock = JSON.parse(readFileSync(path.join(repo, 'package-lock.json'), 'utf8')) as { packages: Record<string, LockEntry> };
  const pk = lock.packages;
  const found = new Map<string, LockEntry>();

  const resolveDep = (from: string, name: string): string | null => {
    let base = from;
    for (;;) {
      const cand = `${base ? `${base}/` : ''}node_modules/${name}`;
      if (pk[cand]) return cand;
      if (!base) return null;
      const i = base.lastIndexOf('/node_modules/');
      base = i >= 0 ? base.slice(0, i) : '';
    }
  };

  const visit = (from: string, entry: LockEntry) => {
    const deps: [string, boolean][] = [
      ...Object.keys(entry.dependencies ?? {}).map((n): [string, boolean] => [n, false]),
      ...Object.keys(entry.optionalDependencies ?? {}).map((n): [string, boolean] => [n, true]),
      ...Object.keys(entry.peerDependencies ?? {}).map((n): [string, boolean] => [n, true]),
    ];
    for (const [name, optional] of deps) {
      const key = resolveDep(from, name);
      if (!key) {
        if (optional) continue;
        throw new PackageError(`Bağımlılık package-lock.json'da yok: ${name} (${from})`);
      }
      const e = pk[key]!;
      if (e.link || found.has(key)) continue;
      if (!existsSync(path.join(repo, key))) {
        if (optional || e.optional) continue;
        throw new PackageError(`Bağımlılık kurulu değil: ${key}. Önce "npm install" çalıştırın.`);
      }
      found.set(key, e);
      visit(key, e);
    }
  };
  for (const w of workspaces) {
    const e = pk[w];
    if (!e) throw new PackageError(`Çalışma alanı package-lock.json'da yok: ${w}`);
    visit(w, e);
  }
  return [...found.entries()]
    .map(([key, e]) => ({ key, name: key.slice(key.lastIndexOf('node_modules/') + 13), version: e.version ?? '?', license: e.license ?? '?' }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

function run(cmd: string, cwd: string, log: (s: string) => void): void {
  log(`> ${cmd}`);
  const r = spawnSync(cmd, { cwd, shell: true, stdio: 'inherit' });
  if (r.status !== 0) throw new PackageError(`"${cmd}" başarısız oldu (çıkış kodu ${r.status}). Paket üretilmedi.`);
}

export interface BuildOptions {
  repo: string;
  outDir: string;
  keyFile: string;
  /** typecheck + test çalıştırılsın mı */
  checks: boolean;
  /** web arayüzü derlensin mi */
  build: boolean;
  overwrite: boolean;
  log: (s: string) => void;
}

/** Paketin kur.cmd'si; tek rollü daldan (client, server) üretilen paket yalnızca o rolü kurar. */
export function kurCmd(rol: TekRol | null): string {
  const ornek = rol === 'istemci' ? 'kur.cmd --sunucu http://10.0.0.5:8780' : rol === 'sunucu' ? 'kur.cmd --ag 192.168.1.0/24' : 'kur.cmd --rol istemci --sunucu http://10.0.0.5:8780';
  return [
    '@echo off',
    `rem Yonga ${rol ? `${rol} ` : ''}kurulumu. Cift tiklayin ya da ornegin:  ${ornek}`,
    `"%~dp0node\\node.exe" --disable-warning=ExperimentalWarning "%~dp0app\\baslat.mjs" kurulum kur ${rol ? `--yalniz-rol ${rol} ` : ''}%*`,
    'set "YONGA_KOD=%ERRORLEVEL%"',
    'if "%~1"=="" pause',
    'exit /b %YONGA_KOD%',
    '',
  ].join('\r\n');
}

const KURULUM_METNI: Record<TekRol | 'hepsi', string> = {
  hepsi: `İLK KURULUM: kur.cmd'yi çift tıklayın, sihirbaz sorar.
  1) Tek bilgisayar   Sunucu ve ajan bu bilgisayarda. Yönetici izni ister; C:\\Yonga altına kurulur.
  2) Sunucu           Diğer bilgisayarlar bağlanır. Yönetici izni ister; C:\\Yonga altına kurulur,
                      açılışta başlayan bir görev ve güvenlik duvarı kuralı ekler.
  3) Geliştirici      Sunucuya bağlanan bilgisayar (Gateway adresi sorulur). Yönetici hakkı gerekmez;
                      %LOCALAPPDATA%\\Programs\\Yonga altına kurulur.
  Sessiz kurulum örneği: kur.cmd --rol istemci --sunucu http://sunucu:8780 --evet`,
  istemci: `İLK KURULUM: kur.cmd'yi çift tıklayın, sihirbaz sunucu adresini sorar.
  Bu paket ("client" dalı) yalnızca geliştirici bilgisayarını kurar. Yönetici hakkı gerekmez;
  %LOCALAPPDATA%\\Programs\\Yonga altına kurulur. Sunucu "server" dalından kurulur.
  Sessiz kurulum örneği: kur.cmd --sunucu http://sunucu:8780 --evet`,
  sunucu: `İLK KURULUM: kur.cmd'yi çift tıklayın, sihirbaz sorar.
  Bu paket ("server" dalı) yalnızca sunucuyu kurar. Yönetici izni ister; C:\\Yonga altına kurulur,
  açılışta başlayan bir görev ve güvenlik duvarı kuralı ekler. Geliştirici bilgisayarları "client"
  dalından kurulur.`,
};

function readme(v: string, fp: string, rol: TekRol | null): string {
  return `Yonga ${v} — çevrimdışı ${rol ? `${rol} ` : ''}kurulum paketi (${PLATFORM})

İmza anahtarı parmak izi: ${fp}
(Bu değeri paketi hazırlayan kişinin bildirdiği değerle karşılaştırın.)

${KURULUM_METNI[rol ?? 'hepsi']}

GÜNCELLEME (paket zaten kuruluysa)
  Sunucu:   yonga-kurulum guncelle <bu klasör>        (yönetici olarak; sonra hizmet-durdur + hizmet-baslat)
  İstemci:  yonga guncelle                            (yeni sürüm Gateway'den alınır)

Kılavuzlar (teknik olmayan, adım adım):
  app\\docs\\kilavuz\\KURULUM-KILAVUZU.md     kurulum, güncelleme, yedek, sorun giderme
  app\\docs\\kilavuz\\KULLANIM-KILAVUZU.md    sohbet, belgeler, görsel, kod ajanı, yönetim
Teknik ayrıntı: app\\docs\\KURULUM.md
`;
}

export async function buildPackage(o: BuildOptions): Promise<{ dir: string; manifest: Manifest; fingerprint: string }> {
  const { repo, log } = o;
  const root = readJson<{ version: string; description?: string; engines?: Record<string, string> }>(path.join(repo, 'package.json'));
  const v = root.version;
  if (!isValidVersion(v)) throw new PackageError(`Kök package.json sürümü geçersiz: ${v}`);
  for (const app of ['apps/gateway', 'apps/agent']) {
    const av = readJson<{ version: string }>(path.join(repo, app, 'package.json')).version;
    if (av !== v) throw new PackageError(`Sürümler uyuşmuyor: kök ${v}, ${app} ${av}. Hepsini aynı sürüme getirin.`);
  }
  if (!process.version.startsWith('v24.')) throw new PackageError(`Paket Node 24 ile üretilmeli (şu an ${process.version}).`);

  const key = loadKey(o.keyFile);
  const fp = fingerprint(key.publicPem);

  if (o.checks) {
    run('npm run typecheck', repo, log);
    run('npm test', repo, log);
  }
  if (o.build) run('npm run build', repo, log);
  if (!existsSync(path.join(repo, 'apps/web/dist/index.html'))) throw new PackageError('Web arayüzü derlenmemiş (apps/web/dist). "npm run build" çalıştırın.');

  const name = `yonga-${v}-${PLATFORM}`;
  const dir = path.join(o.outDir, name);
  if (existsSync(dir)) {
    if (!o.overwrite) throw new PackageError(`${dir} zaten var. Silin ya da --uzerine-yaz kullanın.`);
    rmSync(dir, { recursive: true, force: true });
  }
  const app = path.join(dir, 'app');
  mkdirSync(app, { recursive: true });
  log(`Paket klasörü: ${dir}`);

  // Node.js
  mkdirSync(path.join(dir, 'node'), { recursive: true });
  copyFileSync(process.execPath, path.join(dir, 'node', path.basename(process.execPath)));

  // Kaynak
  writeFileSync(
    path.join(app, 'package.json'),
    JSON.stringify({ name: 'yonga', version: v, private: true, type: 'module', description: root.description, engines: root.engines }, null, 2) + '\n',
  );
  copyFileSync(path.join(repo, 'packages/kurulum/baslat.mjs'), path.join(app, 'baslat.mjs'));
  for (const w of WORKSPACES) {
    copyFileSync(path.join(repo, w, 'package.json'), mkParent(path.join(app, w, 'package.json')));
    for (const d of WORKSPACE_DIRS) {
      const src = path.join(repo, w, d);
      if (existsSync(src)) cpSync(src, path.join(app, w, d), { recursive: true });
    }
  }
  cpSync(path.join(repo, 'apps/web/dist'), path.join(app, 'apps/web/dist'), { recursive: true });
  for (const doc of ['README.md']) if (existsSync(path.join(repo, doc))) copyFileSync(path.join(repo, doc), path.join(app, doc));
  // docs\taslak: geliştirici devir notları (makine yolları içerir), pakete girmez
  const taslak = path.join(repo, 'docs', 'taslak');
  if (existsSync(path.join(repo, 'docs'))) cpSync(path.join(repo, 'docs'), path.join(app, 'docs'), { recursive: true, filter: (s) => path.resolve(s) !== taslak && !path.resolve(s).startsWith(taslak + path.sep) });

  // Bağımlılıklar
  const mods = runtimeModules(repo);
  for (const m of mods) {
    const src = path.join(repo, m.key);
    cpSync(src, path.join(app, m.key), {
      recursive: true,
      filter: (s) => {
        const rel = path.relative(src, s);
        if (rel.split(path.sep)[0] === 'node_modules') return false; // iç içe olanlar kendi kaydıyla gelir
        return !(SKIP_IN_MODULES.test(s) && statSync(s).isFile());
      },
    });
  }
  const notices = [
    'Yonga kurulum paketindeki üçüncü taraf bileşenler',
    '',
    `node.exe  Node.js ${process.version}  MIT (https://nodejs.org — lisans metni Node.js dağıtımındadır)`,
    ...mods.map((m) => `${m.name.padEnd(40)} ${m.version.padEnd(10)} ${m.license}`),
    '',
    'Lisans metinleri her paketin kendi klasöründedir (app\\node_modules\\<paket>\\LICENSE).',
    'Web arayüzüne derlenen paketler (React, marked, highlight.js, DOMPurify, IBM Plex yazı tipleri) için bkz. depo package-lock.json.',
    '',
  ];
  writeFileSync(path.join(app, 'UCUNCU-TARAF.txt'), notices.join('\r\n'));

  // Kök dosyalar
  const rol = depoRolu(repo);
  if (rol) log(`Paket yalnızca ${TEK_ROL[rol].ad} kurar ("${TEK_ROL[rol].dal}" dalı).`);
  writeFileSync(path.join(dir, 'kur.cmd'), kurCmd(rol));
  writeFileSync(path.join(dir, 'BENIOKU.txt'), readme(v, fp, rol).replace(/\n/g, '\r\n'));
  writeFileSync(path.join(dir, PACKAGE_KEY), key.publicPem);

  log(`Özetler hesaplanıyor (${mods.length} bağımlılık)…`);
  const manifest = await buildManifest(dir, { urun: 'yonga', surum: v, node: process.version, anahtar: fp });
  const bytes = manifestBytes(manifest);
  writeFileSync(path.join(dir, MANIFEST), bytes);
  writeFileSync(path.join(dir, SIGNATURE), signBytes(bytes, key.privatePem) + '\n');
  log(`Tamam: ${Object.keys(manifest.dosyalar).length} dosya, ${(totalSize(manifest) / 1048576).toFixed(1)} MB, imza ${fp}`);
  return { dir, manifest, fingerprint: fp };
}

function mkParent(file: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

/** Araç paketi: cppcheck, Arm GNU araç zinciri vb. — uygulamadan ayrı sürümlenir, kurulumda <kök>\araclar olur. */
export async function buildToolsPackage(o: {
  source: string;
  version: string;
  outDir: string;
  keyFile: string;
  overwrite: boolean;
  log: (s: string) => void;
}): Promise<{ dir: string; manifest: Manifest }> {
  if (!existsSync(o.source) || !statSync(o.source).isDirectory()) throw new PackageError(`Araç klasörü bulunamadı: ${o.source}`);
  if (!isValidVersion(o.version)) throw new PackageError(`Geçersiz sürüm: ${o.version} (ör. 2026.12.1)`);
  const key = loadKey(o.keyFile);
  const fp = fingerprint(key.publicPem);
  const dir = path.join(o.outDir, `yonga-araclar-${o.version}-${PLATFORM}`);
  if (existsSync(dir)) {
    if (!o.overwrite) throw new PackageError(`${dir} zaten var. Silin ya da --uzerine-yaz kullanın.`);
    rmSync(dir, { recursive: true, force: true });
  }
  o.log(`Kopyalanıyor: ${o.source}`);
  cpSync(o.source, path.join(dir, 'araclar'), { recursive: true });
  writeFileSync(path.join(dir, PACKAGE_KEY), key.publicPem);
  writeFileSync(
    path.join(dir, 'BENIOKU.txt'),
    `Yonga araç paketi ${o.version}\r\n\r\nKurmak için (her bilgisayarda):  yonga-kurulum araclar-kur "<bu klasör>"\r\nİmza: ${fp}\r\n`,
  );
  o.log('Özetler hesaplanıyor…');
  const manifest = await buildManifest(dir, { urun: 'yonga-araclar', surum: o.version, anahtar: fp });
  const bytes = manifestBytes(manifest);
  writeFileSync(path.join(dir, MANIFEST), bytes);
  writeFileSync(path.join(dir, SIGNATURE), signBytes(bytes, key.privatePem) + '\n');
  o.log(`Tamam: ${Object.keys(manifest.dosyalar).length} dosya, ${(totalSize(manifest) / 1048576).toFixed(1)} MB`);
  return { dir, manifest };
}
