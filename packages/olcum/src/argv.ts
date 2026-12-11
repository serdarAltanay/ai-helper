// Küçük komut satırı ayrıştırıcı: --ad deger, --ad=deger, tekrarlanabilir bayraklar, konumsal bağımsız değişkenler.

export interface Argumanlar {
  pos: string[];
  /** Son verilen değer (bayrak tekrarlanırsa sonuncusu); değersiz bayrak için true. */
  get(ad: string): string | true | undefined;
  /** Değerli bayrak: yoksa varsayılan. */
  str(ad: string, varsayilan?: string): string | undefined;
  num(ad: string, varsayilan?: number): number | undefined;
  has(ad: string): boolean;
  /** Tekrarlanan bayrağın bütün değerleri (virgülle ayrılanlar da açılır). */
  list(ad: string, virgulleBol?: boolean): string[];
}

export class ArgumanHatasi extends Error {}

/** degerli: değer alan bayraklar (ör. "hedef"). Diğer "--x" bayrakları değersizdir. */
export function argumanlariAyristir(argv: string[], degerli: readonly string[]): Argumanlar {
  const flags = new Map<string, (string | true)[]>();
  const pos: string[] = [];
  const add = (k: string, v: string | true) => {
    const a = flags.get(k) ?? [];
    a.push(v);
    flags.set(k, a);
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      const k = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (eq > 0) add(k, a.slice(eq + 1));
      else if (degerli.includes(k)) {
        const v = argv[i + 1];
        if (v === undefined) throw new ArgumanHatasi(`--${k} bir değer bekliyor.`);
        add(k, v);
        i++;
      } else add(k, true);
    } else if (a === '-h') add('yardim', true);
    else pos.push(a);
  }
  const last = (k: string) => {
    const a = flags.get(k);
    return a ? a[a.length - 1] : undefined;
  };
  return {
    pos,
    get: last,
    has: (k) => flags.has(k),
    str(k, d) {
      const v = last(k);
      if (v === true) throw new ArgumanHatasi(`--${k} bir değer bekliyor.`);
      return v ?? d;
    },
    num(k, d) {
      const v = last(k);
      if (v === undefined) return d;
      const n = Number(v);
      if (v === true || !Number.isFinite(n)) throw new ArgumanHatasi(`--${k} bir sayı bekliyor.`);
      return n;
    },
    list(k, virgulleBol = true) {
      return (flags.get(k) ?? [])
        .filter((v): v is string => typeof v === 'string')
        .flatMap((v) => (virgulleBol ? v.split(',') : [v]))
        .map((s) => s.trim())
        .filter(Boolean);
    },
  };
}

/** "1k,8k,32k" → [1024, 8192, 32768]; düz sayılar da olur. */
export function boyutListesi(s: string): number[] {
  return s
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .map((x) => {
      const m = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(x);
      if (!m) throw new ArgumanHatasi(`Geçersiz boyut: "${x}" (ör. 8k, 32768)`);
      const n = Number(m[1]) * (m[2] === 'k' ? 1024 : m[2] === 'm' ? 1024 * 1024 : 1);
      return Math.round(n);
    });
}

export function sayiListesi(s: string): number[] {
  return s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const n = Number(x);
      if (!Number.isInteger(n) || n < 1) throw new ArgumanHatasi(`Geçersiz sayı: "${x}"`);
      return n;
    });
}
