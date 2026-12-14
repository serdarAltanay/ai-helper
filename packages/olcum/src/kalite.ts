// Kod kalitesi: derleyici uyarıları (clang -fsyntax-only -Wall -Wextra, ana makine için) ve cppcheck bulguları.
// Ajanın sonucu ile başvuru çözümü aynı yolla ölçülür; raporda fark gösterilir.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseDiagnostics } from '@yonga/embedded';
import type { AracSeti } from './araclar.ts';
import { komutCalistir, surecOrtami } from './calistir.ts';
import { korunanMi } from './gorevSet.ts';

export interface KaliteSonucu {
  derleyici: { uyari: number; hata: number } | null;
  cppcheck: { uyari: number; hata: number } | null;
  /** Ölçülemediyse nedeni. */
  not?: string;
}

const ATLANAN_KLASOR = /^(\.yonga|\.ajan|\.git|build|cmake-build.*|out|bin|obj|_?derleme)$/i;

/**
 * Kaynak dosyalar (göreli). haric: glob listesi — görevin korunan yolları (testler, sabit arayüz) verilir ki kalite
 * ölçümü yalnızca ajanın yazdığı/değiştirebildiği kodu kapsasın.
 */
export function kaynakDosyalari(kok: string, dil: 'c' | 'cpp', haric: string[] = []): string[] {
  const uzanti = dil === 'c' ? /\.c$/i : /\.(c|cc|cpp|cxx)$/i;
  const out: string[] = [];
  const walk = (d: string, rel: string, derinlik: number) => {
    let names: string[];
    try {
      names = readdirSync(d).sort();
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(d, n);
      const r = rel ? `${rel}/${n}` : n;
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (!ATLANAN_KLASOR.test(n) && derinlik < 6) walk(p, r, derinlik + 1);
      } else if (uzanti.test(n) && !korunanMi(r, haric)) out.push(r);
    }
  };
  walk(kok, '', 0);
  return out;
}

function baslikKlasorleri(kok: string): string[] {
  const out = new Set<string>(['.']);
  const walk = (d: string, rel: string, derinlik: number) => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(d, n);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      const r = rel ? `${rel}/${n}` : n;
      if (st.isDirectory()) {
        if (!ATLANAN_KLASOR.test(n) && derinlik < 6) walk(p, r, derinlik + 1);
      } else if (/\.(h|hh|hpp|hxx)$/i.test(n)) out.add(rel || '.');
    }
  };
  walk(kok, '', 0);
  return [...out];
}

export async function kaliteOlc(kok: string, dil: 'c' | 'cpp', arac: AracSeti, istek: { uyarilar?: boolean; cppcheck?: boolean }, haric: string[] = []): Promise<KaliteSonucu> {
  const sonuc: KaliteSonucu = { derleyici: null, cppcheck: null };
  const dosyalar = kaynakDosyalari(kok, dil, haric);
  if (!dosyalar.length) return { ...sonuc, not: 'kaynak dosya yok' };
  const inc = baslikKlasorleri(kok).map((d) => `-I${d}`);
  const env = surecOrtami({}, arac.pathOnu);
  const notlar: string[] = [];
  if (istek.uyarilar) {
    const derleyici = dil === 'c' ? arac.yollar.clang : (arac.yollar['clang++'] ?? arac.yollar.clang);
    if (!derleyici) notlar.push('clang yok');
    else {
      const argv = [derleyici, '-fsyntax-only', '-Wall', '-Wextra', dil === 'c' ? '-std=c11' : '-std=c++20', ...(dil === 'cpp' && !arac.yollar['clang++'] ? ['-x', 'c++'] : []), ...inc, ...dosyalar];
      const r = await komutCalistir(argv, { cwd: kok, env, zamanAsimiMs: 180_000 });
      const d = parseDiagnostics(r.cikti, { root: kok, tool: 'clang' });
      sonuc.derleyici = { uyari: d.filter((x) => x.severity === 'uyari').length, hata: d.filter((x) => x.severity === 'hata').length };
    }
  }
  if (istek.cppcheck) {
    const cc = arac.yollar.cppcheck;
    if (!cc) notlar.push('cppcheck yok');
    else {
      const argv = [
        cc,
        '--enable=warning,style,performance,portability',
        '--inline-suppr',
        '--quiet',
        '--template=gcc',
        `--language=${dil === 'c' ? 'c' : 'c++'}`,
        '--suppress=missingIncludeSystem',
        '--suppress=missingInclude',
        '--suppress=unmatchedSuppression',
        '--suppress=checkersReport',
        ...inc,
        ...dosyalar,
      ];
      const r = await komutCalistir(argv, { cwd: kok, env, zamanAsimiMs: 300_000 });
      const d = parseDiagnostics(r.cikti, { root: kok, tool: 'cppcheck' });
      sonuc.cppcheck = { uyari: d.filter((x) => x.severity === 'uyari').length, hata: d.filter((x) => x.severity === 'hata').length };
    }
  }
  return notlar.length ? { ...sonuc, not: notlar.join(', ') } : sonuc;
}
