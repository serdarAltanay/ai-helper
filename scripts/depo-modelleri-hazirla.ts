// Bakım (geliştirme bilgisayarında): küçük modelleri depoya parçalı koyar → modeller/parcalar/<model>/<dosya>.001 …
// GitHub dosya başına 100 MB'tan büyüğünü kabul etmez; vendor/ ile aynı 45 MB'lık parçalar ve liste.json. kur.bat ve
// modelleri-indir.bat parçaları birleştirip SHA-256 ile doğrular. Kaynak dosyalar önce katalogdaki boyut ve özetle
// denetlenir; bütün hâlleri depoya kopyalanmaz, doğrudan kaynaktan bölünür.
//
//   node scripts/depo-modelleri-hazirla.ts <model klasörü>      (<klasör>\<model kimliği>\<dosya> ya da <klasör>\<dosya>)
//
// Sonra: git add modeller && git commit (bir commit'te 2 GB'tan fazla yeni veri olmasın: GitHub'ın push sınırı).
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bundledKatalog, findModel } from '../packages/kurulum/src/katalog.ts';
import { bol, dosyaOzeti, LISTE_DOSYASI, PARCA_BOYUTU, PARCA_KLASORU, type ParcaListesi } from '../packages/kurulum/src/parcalar.ts';

/** Depoya giren modeller: her katmanda gereken küçük embedding ve rerank modelleri (toplam ~1,3 GB). */
export const DEPO_MODEL_KIMLIKLERI = ['qwen3-embedding-0.6b-q8', 'qwen3-reranker-0.6b-q8'];

const kok = path.resolve(import.meta.dirname, '..');
const modeller = path.join(kok, 'modeller');

function main(): void {
  const kaynak = process.argv[2];
  if (!kaynak || !existsSync(kaynak)) throw new Error('Kullanım: node scripts/depo-modelleri-hazirla.ts <model klasörü>');
  const k = bundledKatalog();
  const liste: ParcaListesi = { bicim: 1, parcaBoyutu: PARCA_BOYUTU, dosyalar: [] };
  const isler: { yol: string; src: string }[] = [];
  for (const id of DEPO_MODEL_KIMLIKLERI) {
    for (const d of findModel(k, id).dosyalar) {
      const src = [path.join(kaynak, id, d.ad), path.join(kaynak, d.ad)].find((p) => existsSync(p));
      if (!src) throw new Error(`${id}\\${d.ad} kaynakta yok: ${kaynak}`);
      if (statSync(src).size !== d.boyut || !d.sha256 || dosyaOzeti(src) !== d.sha256) throw new Error(`${src}: boyut ya da SHA-256 katalogla tutmuyor.`);
      isler.push({ yol: `${id}/${d.ad}`, src });
    }
  }
  rmSync(path.join(modeller, PARCA_KLASORU), { recursive: true, force: true });
  mkdirSync(path.join(modeller, PARCA_KLASORU), { recursive: true });
  for (const { yol, src } of isler) {
    const d = bol(modeller, yol, PARCA_BOYUTU, src);
    liste.dosyalar.push(d);
    console.log(`  ${yol}: ${(d.boyut / 1048576).toFixed(0)} MB → ${d.parca} parça`);
  }
  writeFileSync(path.join(modeller, PARCA_KLASORU, LISTE_DOSYASI), `${JSON.stringify(liste, null, 2)}\n`);
  console.log(`Tamam: ${path.join(modeller, PARCA_KLASORU)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    main();
  } catch (e) {
    console.error(`HATA: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
