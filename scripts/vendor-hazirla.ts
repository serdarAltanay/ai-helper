// vendor/ klasörünü doldurur: depoyla gelen, kur.bat'ın internetsiz kurduğu bağımlılıklar.
// Yalnızca geliştirme bilgisayarında, bağımlılık sürümü değişince çalıştırılır (npm adımı için internet gerekir).
//
//   node scripts/vendor-hazirla.ts --llama <llama.cpp klasörü> --llama-surum b13007 --cuda 12.4 --araclar <araç klasörü>
//        [--sd <stable-diffusion.cpp klasörü> --sd-surum master-1278-f5917dd] [--node <Node klasörü>] [--crt <Microsoft.VC14x.CRT klasörü>] [--vc-redist <vc_redist.x64.exe>]
//        [--araclar-surum 2026.12.15] [--npm-yok | --npm-onbellek <var olan npm önbelleği>]
//
// client / server dallarında değil, bütün rolleri taşıyan dalda (main, modeller-elle) çalıştırın; onlara sonra
// scripts/dal-hazirla.ts ile taşınır. Ayrıntı: vendor/BENIOKU.md
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  BIRLESTIR_CMD,
  birlestirCmd,
  bol,
  buyukDosyalar,
  LISTE_DOSYASI,
  NPM_ARSIVI,
  npmTar,
  PARCA_BOYUTU,
  PARCA_KLASORU,
  type ParcaListesi,
} from '../packages/kurulum/src/parcalar.ts';
import type { TekRol } from '../packages/kurulum/src/tek-rol.ts';
import { vsCrtKlasoru, vsVcRedist } from '../packages/kurulum/src/vc.ts';

export interface Surumler {
  /** Yalnızca client / server dallarında (scripts/dal-hazirla.ts): dalın kurduğu tek rol */
  rol?: TekRol;
  node: string;
  /** client dalında yok */
  motor?: { klasor: string; llama: string; cuda: string };
  /** Görsel üretimi: stable-diffusion.cpp (Vulkan) yayını; motor paketinde motor\gorsel\ altına girer */
  gorsel?: { klasor: string; surum: string };
  /** server dalında yok */
  araclar?: string;
  bagimliliklar: string;
}

const kok = path.resolve(import.meta.dirname, '..');
const vendor = path.join(kok, 'vendor');

function arg(ad: string): string | null {
  const i = process.argv.indexOf(`--${ad}`);
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1]!.startsWith('--') ? process.argv[i + 1]! : null;
}
function gerekli(ad: string): string {
  const v = arg(ad);
  if (!v) throw new Error(`--${ad} gerekli. Kullanım: scripts/vendor-hazirla.ts dosyasının başına bakın.`);
  return v;
}
const log = (s: string) => console.log(s);

/**
 * QEMU: ajanın simülasyonu qemu-system-arm kullanır (netduinoplus2 vb. Cortex-M kartları). Arm/AArch64/RISC-V sistemleri
 * kalır; diğer mimariler, pencereli (…w.exe) kopyalar, PC/UEFI firmware'i (edk2) ve belgeler atılır (~1.2 GB → ~0.2 GB).
 */
export function qemuGerekli(rel: string): boolean {
  const parca = rel.split(/[\\/]/);
  const ad = parca[parca.length - 1]!.toLowerCase();
  if (parca.length === 1) {
    if (/^qemu-system-/.test(ad)) return /^qemu-system-(arm|aarch64|riscv32|riscv64)\.exe$/.test(ad);
    if (/^qemu-.*\.exe$/.test(ad)) return ad === 'qemu-img.exe';
    return true;
  }
  if (parca[0]!.toLowerCase() === 'share') {
    if (parca.length === 2 && /^edk2-.*\.fd$/.test(ad)) return false;
    if (['doc', 'man', 'locale', 'applications', 'icons'].includes(parca[1]!.toLowerCase())) return false;
  }
  return true;
}

function kopyala(kaynak: string, hedef: string, filtre?: (rel: string) => boolean): void {
  if (!existsSync(kaynak)) throw new Error(`Yok: ${kaynak}`);
  rmSync(hedef, { recursive: true, force: true });
  mkdirSync(path.dirname(hedef), { recursive: true });
  cpSync(kaynak, hedef, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(kaynak, src);
      if (!rel) return true;
      if (rel.split(path.sep).includes('__pycache__')) return false;
      return filtre ? filtre(rel) : true;
    },
  });
}

function boyutMB(dir: string): string {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) if (e.isFile()) t += statSync(path.join(e.parentPath, e.name)).size;
  return `${(t / 1048576).toFixed(0)} MB`;
}

export function gitignoreYaz(liste: ParcaListesi): void {
  const f = path.join(kok, '.gitignore');
  const bas = '# >>> vendor (scripts/vendor-hazirla.ts yazar; elle değiştirmeyin)';
  const son = '# <<< vendor';
  const blok = [
    bas,
    '# vendor/ depoyla gelir: yukarıdaki genel kurallar (node_modules/, data/, *.log …) ona uygulanmaz.',
    '!/vendor/**',
    '# Parçalardan birleştirilen büyük dosyalar (parçaları vendor/parcalar/ altında, kur.bat birleştirir)',
    ...liste.dosyalar.map((d) => `/vendor/${d.yol}`),
    son,
  ].join('\n');
  let s = readFileSync(f, 'utf8');
  const i = s.indexOf(bas);
  const j = s.indexOf(son);
  s = i >= 0 && j > i ? s.slice(0, i) + blok + s.slice(j + son.length) : `${s.trimEnd()}\n\n${blok}\n`;
  writeFileSync(f, s);
}

function main(): void {
  const nodeDir = arg('node') ?? path.dirname(process.execPath);
  const llama = gerekli('llama');
  const llamaSurum = gerekli('llama-surum');
  const cuda = gerekli('cuda');
  const araclar = gerekli('araclar');
  const tarih = new Date().toISOString().slice(0, 10).replaceAll('-', '.');
  const araclarSurum = arg('araclar-surum') ?? tarih;
  const crt = arg('crt') ?? vsCrtKlasoru();
  const vcRedist = arg('vc-redist') ?? vsVcRedist();
  if (!crt) throw new Error('VC++ CRT klasörü bulunamadı (Visual Studio): --crt <…\\Microsoft.VC14x.CRT> verin.');
  if (!vcRedist) throw new Error('vc_redist.x64.exe bulunamadı (Visual Studio): --vc-redist <dosya> verin.');

  const nodeSurum = spawnSync(path.join(nodeDir, 'node.exe'), ['--version'], { encoding: 'utf8' }).stdout.trim();
  if (!/^v24\./.test(nodeSurum)) throw new Error(`Node 24 gerekli, ${nodeDir}: ${nodeSurum || 'çalışmadı'}`);

  mkdirSync(vendor, { recursive: true });
  // Eski parçalar ve birleştirilmiş kopyalar yeniden üretilir
  rmSync(path.join(vendor, PARCA_KLASORU), { recursive: true, force: true });

  log(`Node ${nodeSurum}: ${nodeDir}`);
  kopyala(nodeDir, path.join(vendor, 'node'), (rel) => !/^(install_tools\.bat|nodevars\.bat)$/i.test(rel));

  // npm önbelleği tek arşiv dosyası olarak (NPM_ARSIVI'nin açıklaması: yol uzunluğu)
  const varOlan = arg('npm-onbellek');
  if (varOlan || !process.argv.includes('--npm-yok')) {
    const gecici = varOlan ? null : mkdtempSync(path.join(tmpdir(), 'yonga-npm-'));
    try {
      const onbellek = varOlan ? path.resolve(varOlan) : gecici!;
      if (!varOlan) {
        log('npm önbelleği (package-lock.json) indiriliyor …');
        const r = spawnSync('npm', ['ci', '--cache', onbellek, '--prefer-online', '--no-audit', '--no-fund'], { cwd: kok, stdio: 'inherit', shell: true });
        if (r.status !== 0) throw new Error('npm ci başarısız.');
      }
      if (!existsSync(path.join(onbellek, '_cacache'))) throw new Error(`npm önbelleği değil (_cacache yok): ${onbellek}`);
      log(`npm önbelleği → vendor/${NPM_ARSIVI}`);
      rmSync(path.join(vendor, NPM_ARSIVI), { force: true });
      npmTar(vendor).c({ file: path.join(vendor, NPM_ARSIVI), cwd: onbellek, sync: true, portable: true }, ['_cacache']);
    } finally {
      if (gecici) rmSync(gecici, { recursive: true, force: true });
    }
    rmSync(path.join(vendor, 'npm'), { recursive: true, force: true }); // eski düzen (klasör)
  }

  const motorKlasor = `motor/llama.cpp-${llamaSurum}`;
  log(`Motor: ${llama} → vendor/${motorKlasor}`);
  rmSync(path.join(vendor, 'motor'), { recursive: true, force: true });
  kopyala(llama, path.join(vendor, ...motorKlasor.split('/')));
  log(`VC++ CRT: ${crt}`);
  kopyala(crt, path.join(vendor, 'motor', 'vc-crt'));
  // Görsel üretimi (isteğe bağlı): HTTP sunucusu ve betikleri gerekmez (Gateway sd-cli çalıştırır)
  const sd = arg('sd');
  const sdSurum = sd ? gerekli('sd-surum') : null;
  const sdKlasor = sdSurum ? `motor/sd.cpp-${sdSurum}` : null;
  if (sd && sdKlasor) {
    log(`Görsel üretimi: ${sd} → vendor/${sdKlasor}`);
    kopyala(sd, path.join(vendor, ...sdKlasor.split('/')), (rel) => !/^(sd-server(\.exe)?|start-server\.(bat|sh))$/i.test(rel));
  } else {
    log('UYARI: --sd verilmedi; görsel üretimi motor paketine girmeyecek.');
  }

  log(`vc_redist: ${vcRedist}`);
  rmSync(path.join(vendor, 'bagimliliklar'), { recursive: true, force: true });
  mkdirSync(path.join(vendor, 'bagimliliklar'), { recursive: true });
  cpSync(vcRedist, path.join(vendor, 'bagimliliklar', 'vc_redist.x64.exe'));

  log(`Araçlar: ${araclar} → vendor/araclar (QEMU yalnızca Arm/RISC-V)`);
  kopyala(araclar, path.join(vendor, 'araclar'), (rel) => {
    const [ust, ...geri] = rel.split(path.sep);
    return ust!.toLowerCase() === 'qemu' && geri.length ? qemuGerekli(geri.join('/')) : true;
  });

  const liste: ParcaListesi = { bicim: 1, parcaBoyutu: PARCA_BOYUTU, dosyalar: [] };
  for (const yol of buyukDosyalar(vendor)) {
    const d = bol(vendor, yol);
    liste.dosyalar.push(d);
    log(`  parçalandı: ${yol} (${(d.boyut / 1048576).toFixed(0)} MB → ${d.parca} parça)`);
  }
  writeFileSync(path.join(vendor, PARCA_KLASORU, LISTE_DOSYASI), `${JSON.stringify(liste, null, 2)}\n`);
  writeFileSync(path.join(vendor, PARCA_KLASORU, BIRLESTIR_CMD), birlestirCmd(liste));
  gitignoreYaz(liste);

  const s: Surumler = {
    node: nodeSurum,
    motor: { klasor: motorKlasor, llama: llamaSurum, cuda },
    ...(sdKlasor && sdSurum ? { gorsel: { klasor: sdKlasor, surum: sdSurum } } : {}),
    araclar: araclarSurum,
    bagimliliklar: araclarSurum,
  };
  writeFileSync(path.join(vendor, 'surumler.json'), `${JSON.stringify(s, null, 2)}\n`);
  if (existsSync(path.join(vendor, NPM_ARSIVI))) log(`  vendor/${NPM_ARSIVI}: ${(statSync(path.join(vendor, NPM_ARSIVI)).size / 1048576).toFixed(0)} MB`);
  for (const d of ['node', 'motor', 'bagimliliklar', 'araclar', PARCA_KLASORU]) {
    if (existsSync(path.join(vendor, d))) log(`  vendor/${d}: ${boyutMB(path.join(vendor, d))}`);
  }
  log('Tamam. Denetim: git status; sonra kur.bat ile temiz bir klonda deneyin.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
