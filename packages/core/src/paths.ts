// Proje kökü sınırı. Yazma işlemleri yalnızca açılan klasörün içinde yapılabilir.
// `..`, mutlak yollar, sembolik bağlar ve Windows junction'ları ile dışarı kaçış engellenir:
// yolun var olan en uzun öneki realpath ile çözülür ve kökle karşılaştırılır.
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

const WIN = process.platform === 'win32';
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Ajanın hiçbir modda yazamayacağı klasörler (köke göre ilk bileşen). */
const PROTECTED_TOP = new Set(['.git', '.yonga', '.ajan', '.svn', '.hg']);

function realOfExistingPrefix(abs: string): string {
  let cur = abs;
  const rest: string[] = [];
  while (!existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    rest.unshift(path.basename(cur));
    cur = parent;
  }
  let real = cur;
  try {
    real = realpathSync.native(cur);
  } catch {
    /* erişilemiyor: olduğu gibi */
  }
  return rest.length ? path.join(real, ...rest) : real;
}

export function isSubpath(root: string, p: string): boolean {
  const rel = path.relative(root, p);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export class PathGuard {
  /** Kökün gerçek (realpath) yolu. */
  readonly root: string;

  constructor(root: string) {
    this.root = realpathSync.native(path.resolve(root));
  }

  /** Modelin verdiği yolu (göreli veya mutlak) mutlak yola çevirir. */
  resolve(p: string): string {
    let s = p.trim();
    if (WIN) s = s.replace(/\//g, '\\');
    return path.resolve(this.root, s);
  }

  /** Köke göre, `/` ayraçlı gösterim yolu (kök dışındaysa mutlak yol). */
  rel(abs: string): string {
    if (!isSubpath(this.root, abs)) return abs;
    const r = path.relative(this.root, abs);
    return r ? r.split(path.sep).join('/') : '.';
  }

  /** Sembolik bağlar ve junction'lar çözüldükten sonra kökün içinde mi? */
  isInside(abs: string): boolean {
    return isSubpath(this.root, realOfExistingPrefix(abs));
  }

  /** Yazma için uygun değilse nedenini döner. */
  writeProblem(abs: string): string | null {
    if (!this.isInside(abs)) return 'Proje klasörünün dışına yazılamaz.';
    const rel = path.relative(this.root, abs);
    if (!rel) return 'Proje kökünün kendisine yazılamaz.';
    const parts = rel.split(path.sep);
    if (PROTECTED_TOP.has(parts[0]!.toLowerCase())) return `${parts[0]} klasörü korunuyor; ajan buraya yazamaz.`;
    if (WIN) {
      for (const part of parts) {
        if (part.includes(':')) return 'Alternatif veri akışı (":") içeren yollar kullanılamaz.';
        if (RESERVED.test(part)) return `"${part}" Windows'ta ayrılmış bir addır.`;
        if (/[. ]$/.test(part)) return 'Nokta veya boşlukla biten dosya adları Windows\'ta sorun çıkarır.';
      }
    }
    return null;
  }
}
