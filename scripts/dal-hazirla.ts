// client / server dallarını hazırlar: bütün rolleri taşıyan bir daldan (main, modeller-elle) o rolde kullanılmayan
// bağımlılıkları çıkarır ve vendor/ listelerini yeniden yazar. Yalnızca geliştirme bilgisayarında:
//
//   git checkout client
//   git merge --no-commit main                 (server için: git merge --no-commit modeller-elle)
//   node scripts/dal-hazirla.ts --rol istemci  (server için: --rol sunucu)
//   git status                                 denetleyin, temiz bir klonda kur.bat ile deneyin, sonra commit edin
//
// Yalnızca git'in izlediği dosyalar silinir (modeller\ klasörüne indirdiğiniz büyük modellere dokunulmaz) ve
// vendor\parcalar\ içindeki parçalardan birleştirilmiş kopyalar. Yeniden çalıştırmak zararsızdır.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIRLESTIR_CMD, birlestirCmd, LISTE_DOSYASI, listeOku, PARCA_KLASORU, type ParcaListesi } from '../packages/kurulum/src/parcalar.ts';
import { TEK_ROL, tekRol, type TekRol } from '../packages/kurulum/src/tek-rol.ts';
import { gitignoreYaz, type Surumler } from './vendor-hazirla.ts';

/** Rolde kullanılmayan vendor dosyaları listeden ve sürüm kaydından çıkar. */
export function rolVendoru(liste: ParcaListesi, surumler: Surumler, rol: TekRol): { liste: ParcaListesi; surumler: Surumler; cikan: string[] } {
  const disarida = (yol: string) => TEK_ROL[rol].gerekmeyen.some((g) => `vendor/${yol}`.startsWith(`${g}/`));
  const s: Surumler = { ...surumler, rol };
  if (rol === 'istemci') {
    delete s.motor;
    delete s.gorsel;
  } else delete s.araclar;
  return {
    liste: { ...liste, dosyalar: liste.dosyalar.filter((d) => !disarida(d.yol)) },
    surumler: s,
    cikan: liste.dosyalar.filter((d) => disarida(d.yol)).map((d) => d.yol),
  };
}

function main(): void {
  const i = process.argv.indexOf('--rol');
  const rol = tekRol(i > 0 ? process.argv[i + 1] : null);
  if (!rol) throw new Error('Kullanım: node scripts/dal-hazirla.ts --rol istemci|sunucu');
  const kok = path.resolve(import.meta.dirname, '..');
  const vendor = path.join(kok, 'vendor');

  const r = rolVendoru(listeOku(vendor), JSON.parse(readFileSync(path.join(vendor, 'surumler.json'), 'utf8')) as Surumler, rol);
  const g = spawnSync('git', ['rm', '-r', '-q', '-f', '--sparse', '--ignore-unmatch', '--', ...TEK_ROL[rol].gerekmeyen], { cwd: kok, stdio: 'inherit' });
  if (g.status !== 0) throw new Error(`git rm başarısız (${g.status ?? g.error?.message}).`);
  for (const yol of r.cikan) rmSync(path.join(vendor, ...yol.split('/')), { force: true });

  writeFileSync(path.join(vendor, PARCA_KLASORU, LISTE_DOSYASI), `${JSON.stringify(r.liste, null, 2)}\n`);
  writeFileSync(path.join(vendor, PARCA_KLASORU, BIRLESTIR_CMD), birlestirCmd(r.liste));
  writeFileSync(path.join(vendor, 'surumler.json'), `${JSON.stringify(r.surumler, null, 2)}\n`);
  gitignoreYaz(r.liste);
  console.log(`"${TEK_ROL[rol].dal}" dalı hazır (rol: ${rol}). Çıkarılan: ${TEK_ROL[rol].gerekmeyen.join(', ')}`);
  console.log(`Depoda kalan büyük dosyalar: ${r.liste.dosyalar.map((d) => d.yol).join(', ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
