// Bir çalışma klasörünü görevin gizli testleriyle puanlar (gorev ve dogrula-set ortak yolu).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { komutHazirla, type AracSeti } from './araclar.ts';
import { icerigiKopyala } from './anlik.ts';
import { komutCalistir, surecOrtami } from './calistir.ts';
import { bulgulariOku, type Gorev } from './gorevSet.ts';
import { adimDegerlendir, adimlariPuanla, bulgulariPuanla, INCELE_BASARI_ESIGI, type AdimPuani, type AdimSonucu, type BulguPuani } from './puan.ts';

export interface CalismaPuani extends AdimPuani {
  adimlar: AdimSonucu[];
  inceleme?: Omit<BulguPuani, 'eslesmeler'> & { hata?: string };
}

/** Adımları sırayla çalıştırır; derleme gibi testsiz bir adım başarısız olursa kalanlar çalıştırılmaz (puan zaten 0). */
export async function adimlariCalistir(gorev: Gorev, calisma: string, arac: AracSeti): Promise<AdimSonucu[]> {
  const out: AdimSonucu[] = [];
  const env = surecOrtami({}, arac.pathOnu);
  for (const adim of gorev.tanim.adimlar) {
    const hz = komutHazirla(adim.komut, arac, gorev.ortak ? { ortak: gorev.ortak } : {});
    if (hz.eksik.length) {
      out.push({
        ad: adim.ad,
        komut: hz.gosterim,
        cikis: null,
        beklenenCikis: adim.beklenenCikis ?? 0,
        sureMs: 0,
        zamanAsimi: false,
        gecen: null,
        toplam: null,
        testler: [],
        eksikIcerik: [],
        ciktiDenetimi: false,
        tamam: false,
        ciktiSonu: '',
        atlandi: `araç bulunamadı: ${hz.eksik.join(', ')}`,
      });
      break;
    }
    const r = await komutCalistir(hz.argv ?? hz.kabuk!, { cwd: calisma, env, zamanAsimiMs: adim.zamanAsimiSn * 1000 });
    const s = adimDegerlendir(adim, hz.gosterim, r);
    out.push(s);
    if (!s.tamam && s.gecen === null && !s.ciktiDenetimi) break;
  }
  return out;
}

/** Gizli testleri kopyalar, adımları çalıştırır, puanlar. İnceleme görevinde bulgular.json F1 ile puanlanır. */
export async function calismayiPuanla(gorev: Gorev, calisma: string, arac: AracSeti): Promise<CalismaPuani> {
  const gizli = path.join(gorev.klasor, 'gizli-testler');
  if (existsSync(gizli)) icerigiKopyala(gizli, calisma);
  const adimlar = await adimlariCalistir(gorev, calisma, arac);
  const ap = adimlariPuanla(adimlar);
  if (gorev.tanim.tur !== 'incele') return { ...ap, adimlar };

  const beklenen = bulgulariOku(path.join(gorev.klasor, 'beklenen-bulgular.json'));
  let inceleme: CalismaPuani['inceleme'];
  const dosya = path.join(calisma, 'bulgular.json');
  if (!existsSync(dosya)) inceleme = { dogru: 0, yanlis: 0, kacan: beklenen.length, kesinlik: 0, duyarlilik: 0, f1: 0, hata: 'bulgular.json yazılmamış' };
  else {
    try {
      const { eslesmeler: _e, ...p } = bulgulariPuanla(bulgulariOku(dosya), beklenen);
      inceleme = p;
    } catch (err) {
      inceleme = { dogru: 0, yanlis: 0, kacan: beklenen.length, kesinlik: 0, duyarlilik: 0, f1: 0, hata: `bulgular.json geçersiz: ${(err as Error).message}` };
    }
  }
  const adimOk = !adimlar.length || ap.basari;
  const puan = adimOk ? inceleme.f1 : 0;
  const basari = adimOk && inceleme.f1 >= INCELE_BASARI_ESIGI;
  const neden = !adimOk ? ap.neden : inceleme.hata ?? (basari ? undefined : `F1 ${inceleme.f1.toFixed(2)} < ${INCELE_BASARI_ESIGI} (doğru ${inceleme.dogru}, yanlış ${inceleme.yanlis}, kaçan ${inceleme.kacan})`);
  return { puan, basari, gecen: inceleme.dogru, toplam: beklenen.length, ...(neden ? { neden } : {}), adimlar, inceleme };
}
