// Çalışma klasörünün anlık görüntüsü (göreli yol → SHA-256) ve fark: ajanın değiştirdiği dosyalar, korunan ihlali.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Görüntüye girmeyen klasörler: ajanın kendi kayıtları ve sürüm denetimi. */
const HARIC = new Set(['.yonga', '.ajan', '.git', '.svn', '.hg', '.claude']);

export function anlikGoruntu(kok: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string, rel: string) => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      if (!rel && HARIC.has(n)) continue;
      const p = path.join(d, n);
      const r = rel ? `${rel}/${n}` : n;
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(p, r);
      else if (st.isFile()) {
        try {
          out.set(r, createHash('sha256').update(readFileSync(p)).digest('hex'));
        } catch {
          out.set(r, `okunamadı:${st.size}`);
        }
      }
    }
  };
  walk(kok, '');
  return out;
}

export interface KlasorFarki {
  eklenen: string[];
  degisen: string[];
  silinen: string[];
}

export function klasorFarki(once: Map<string, string>, sonra: Map<string, string>): KlasorFarki {
  const eklenen: string[] = [];
  const degisen: string[] = [];
  const silinen: string[] = [];
  for (const [k, v] of sonra) {
    const o = once.get(k);
    if (o === undefined) eklenen.push(k);
    else if (o !== v) degisen.push(k);
  }
  for (const k of once.keys()) if (!sonra.has(k)) silinen.push(k);
  return { eklenen: eklenen.sort(), degisen: degisen.sort(), silinen: silinen.sort() };
}

/** Klasör içeriğini hedefe kopyalar (üzerine yazar). Kaynak yoksa bir şey yapmaz. */
export function icerigiKopyala(kaynak: string, hedef: string): void {
  mkdirSync(hedef, { recursive: true });
  let names: string[];
  try {
    names = readdirSync(kaynak);
  } catch {
    return;
  }
  for (const n of names) cpSync(path.join(kaynak, n), path.join(hedef, n), { recursive: true, force: true });
}
