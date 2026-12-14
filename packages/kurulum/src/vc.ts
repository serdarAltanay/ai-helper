// Microsoft Visual C++ çalışma zamanı (MSVCP140 / VCRUNTIME140 / VCRUNTIME140_1).
//
// llama.cpp'nin Windows derlemesi bu DLL'leri ister ama klasöründe taşımaz (b13007'de llvm-objdump ile görüldü):
// temiz bir Windows'ta llama-server "DLL bulunamadı" (0xC0000135) ile açılmaz. İki yolla karşılanır:
//   1. Motor paketi DLL'lerin yerel kopyasını taşır (uygulama klasörüne yerel dağıtım; yönetici izni gerekmez).
//   2. yonga-bagimliliklar paketi vc_redist.x64.exe taşır; kurulum sistemde yoksa ya da eskiyse sessizce kurar.
// Her ikisi de geliştirme bilgisayarındaki Visual Studio'nun Redist klasöründen alınır (indirme yok).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const VC_DLL = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'] as const;
/**
 * En düşük sürüm. VS 2022 17.10 (14.40) ile derlenen programlar daha eski msvcp140.dll ile std::mutex'te çöker
 * (Microsoft'un STL değişikliği); llama.cpp güncel MSVC ile derlenir.
 */
export const VC_EN_AZ = '14.40';

/** "14.50.35719.0" ≥ "14.40" (eksik parçalar 0 sayılır). */
export function surumEnAz(have: string | null | undefined, need: string): boolean {
  if (!have) return false;
  const a = have.split('.').map((x) => Number.parseInt(x, 10) || 0);
  const b = need.split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return true;
}

/**
 * PE dosyasının (exe/dll) sürüm bilgisi: VS_FIXEDFILEINFO imzasını (0xFEEF04BD) arayıp dosya sürümünü okur.
 * PowerShell'e gerek kalmaz; bulunamazsa null.
 */
export function peSurumu(file: string): string | null {
  let b: Buffer;
  try {
    b = readFileSync(file);
  } catch {
    return null;
  }
  const sig = Buffer.from([0xbd, 0x04, 0xef, 0xfe]);
  for (let i = b.indexOf(sig); i >= 0 && i + 16 <= b.length; i = b.indexOf(sig, i + 1)) {
    // dwStrucVersion 0x00010000 olmalı (rastgele eşleşmeleri eler)
    if (b.readUInt32LE(i + 4) !== 0x00010000) continue;
    const ms = b.readUInt32LE(i + 8);
    const ls = b.readUInt32LE(i + 12);
    return `${ms >>> 16}.${ms & 0xffff}.${ls >>> 16}.${ls & 0xffff}`;
  }
  return null;
}

/** Klasördeki üç VC DLL'inin en düşük sürümü; biri eksikse ya da sürümü okunamazsa null. */
export function vcSurumu(dir: string): string | null {
  let min: string | null = null;
  for (const f of VC_DLL) {
    const v = peSurumu(path.join(dir, f));
    if (!v) return null;
    if (!min || !surumEnAz(v, min)) min = v;
  }
  return min;
}

function subdirs(dir: string): string[] {
  try {
    return readdirSync(dir).filter((n) => {
      try {
        return statSync(path.join(dir, n)).isDirectory();
      } catch {
        return false;
      }
    });
  } catch {
    return [];
  }
}

/** Visual Studio Redist\MSVC\<sürüm> klasörleri, en yeni önce (yalnızca sayısal sürüm adları). */
export function vsRedistKlasorleri(roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter((x): x is string => !!x)): string[] {
  const out: { dir: string; v: string }[] = [];
  for (const pf of roots) {
    const vs = path.join(pf, 'Microsoft Visual Studio');
    for (const year of subdirs(vs)) {
      for (const edition of subdirs(path.join(vs, year))) {
        const msvc = path.join(vs, year, edition, 'VC', 'Redist', 'MSVC');
        for (const v of subdirs(msvc)) if (/^\d+(\.\d+)+$/.test(v)) out.push({ dir: path.join(msvc, v), v });
      }
    }
  }
  return out.sort((x, y) => (surumEnAz(x.v, y.v) ? (x.v === y.v ? 0 : -1) : 1)).map((x) => x.dir);
}

/** En yeni Visual Studio'nun x64 CRT klasörü (Microsoft.VC14x.CRT); yoksa null. */
export function vsCrtKlasoru(redist = vsRedistKlasorleri()): string | null {
  for (const r of redist) {
    const x64 = path.join(r, 'x64');
    const crt = subdirs(x64).find((n) => /^Microsoft\.VC\d+\.CRT$/i.test(n));
    if (crt && VC_DLL.every((f) => existsSync(path.join(x64, crt, f)))) return path.join(x64, crt);
  }
  return null;
}

/** En yeni Visual Studio'nun vc_redist.x64.exe dosyası; yoksa null. */
export function vsVcRedist(redist = vsRedistKlasorleri()): string | null {
  for (const r of redist) {
    const f = path.join(r, 'vc_redist.x64.exe');
    if (existsSync(f)) return f;
  }
  return null;
}
