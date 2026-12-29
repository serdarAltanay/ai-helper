// Tek rollü dallar: `client` dalı yalnızca geliştirici bilgisayarını (istemci), `server` dalı yalnızca sunucuyu kurar.
// Rol vendor/surumler.json'daki "rol" alanında durur (scripts/dal-hazirla.ts yazar); öteki dallarda bu alan yoktur ve
// sihirbaz üç rolü de sorar. Uygulama kodu bütün dallarda aynıdır: değişen, hangi bağımlılıkların depoyla geldiği ve
// kurulumun hangi rolü kabul ettiğidir. Bu modül Node'un kendi modülleri dışında bağımlılık kullanmaz (kur.ts okur).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type TekRol = 'istemci' | 'sunucu';

export interface RolBilgisi {
  /** Depodaki dal */
  dal: string;
  /** "Bu paket yalnızca … kurar" */
  ad: string;
  /** Rolün kurulumunda kullanılmayan, dalda bulunmayan depo yolları */
  gerekmeyen: string[];
}

export const TEK_ROL: Record<TekRol, RolBilgisi> = {
  istemci: {
    dal: 'client',
    ad: 'geliştirici bilgisayarını (istemci)',
    gerekmeyen: ['vendor/motor', 'vendor/parcalar/motor', 'modeller', 'modelleri-indir.bat'],
  },
  sunucu: {
    dal: 'server',
    ad: 'sunucuyu',
    gerekmeyen: ['vendor/araclar', 'vendor/parcalar/araclar'],
  },
};

/** "istemci" | "sunucu" ya da null (boş); başka bir değer hatadır. */
export function tekRol(v: unknown): TekRol | null {
  if (v === undefined || v === null || v === '') return null;
  if (v === 'istemci' || v === 'sunucu') return v;
  throw new Error(`Geçersiz tek rol: ${String(v)} (istemci ya da sunucu olmalı)`);
}

/** Deponun rolü (vendor/surumler.json → rol); dosya ya da alan yoksa null. */
export function depoRolu(kok: string): TekRol | null {
  const f = path.join(kok, 'vendor', 'surumler.json');
  if (!existsSync(f)) return null;
  return tekRol((JSON.parse(readFileSync(f, 'utf8')) as { rol?: unknown }).rol);
}

/** İstenen rol bu paketin/dalın rolüne uymuyorsa hata metni, uyuyorsa null. */
export function rolUyusmazligi(yalniz: TekRol | null, istenen: string | null): string | null {
  if (!yalniz || !istenen || istenen === yalniz) return null;
  const b = TEK_ROL[yalniz];
  const oteki = istenen === 'istemci' ? '"client" dalını' : istenen === 'sunucu' ? '"server" dalını' : '"main" (ya da "modeller-elle") dalını';
  return `Bu paket ("${b.dal}" dalı) yalnızca ${b.ad} kurar; --rol ${istenen} için deponun ${oteki} kullanın.`;
}
