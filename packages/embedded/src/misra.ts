// MISRA C:2012 kural metinleri. Kural metinleri telifli olduğu için cppcheck'le gelmez; kullanıcı lisanslı
// belgesinden bir metin dosyası hazırlar (YONGA.md "misra-kurallari:"). Biçim cppcheck'in misra.py eklentisiyle aynı:
//
//   Appendix A Summary of guidelines
//   Rule 1.1 Required
//   The program shall contain no violations of the standard C syntax and constraints
//   Rule 1.2
//   Advisory
//   Language extensions should not be used
//   ...
//   Appendix B
//
// Ayrıştırıcı misra.py'den hoşgörülüdür: "Appendix A" başlığı yoksa dosyanın başından okur, Dir satırlarını da
// alır, metin kuralla aynı satırda olabilir. Bulgular bu tabloyla zenginleştirilir (metin, kategori, önem);
// misra.py'ye --rule-texts verilmez, böylece metin dosyasının biçimi tek yerde (burada) denetlenir.
import { readFileSync } from 'node:fs';
import type { Diagnostic } from '@yonga/protocol';

export type MisraCategory = 'Mandatory' | 'Required' | 'Advisory';

export interface MisraRule {
  /** "10.4" ya da yönerge için "D4.6" */
  id: string;
  category: MisraCategory | null;
  text: string;
}

export interface MisraRuleSet {
  rules: Map<string, MisraRule>;
  counts: { rules: number; dirs: number; mandatory: number; required: number; advisory: number; noCategory: number; noText: number };
  /** "Appendix A Summary of guidelines" başlığı bulundu mu (misra.py yalnızca bu başlıktan sonrasını okur). */
  appendixA: boolean;
  warnings: string[];
}

const HEAD = /^\s*(Rule|Dir(?:ective)?)\s+(\d+)\.(\d+)\b\s*(.*)$/i;
const CATEGORY = /\b(Mandatory|Required|Advisory)\b/i;
const CATEGORY_ONLY = /^\s*(Mandatory|Required|Advisory)\s*$/i;

function norm(c: string): MisraCategory {
  const l = c.toLowerCase();
  return l === 'mandatory' ? 'Mandatory' : l === 'required' ? 'Required' : 'Advisory';
}

// Windows-1252'nin 0x80–0x9F aralığı (Node'un TextDecoder'ı bu aralığı latin1 gibi bırakıyor). PDF'ten
// kopyalanan metinlerde ’ “ ” – — sık geçer.
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ';

/** UTF-8 değilse Windows-1252 (misra.py de bu iki kodlamayı dener). */
export function decodeRuleTexts(buf: Buffer): string {
  let s: string;
  try {
    s = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    s = '';
    for (const b of buf) s += b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80]! : String.fromCharCode(b);
  }
  return s.replace(/^\uFEFF/, '');
}

export function parseMisraRuleTexts(content: string): MisraRuleSet {
  const lines = content.split(/\r?\n/);
  let start = lines.findIndex((l) => /Appendix A/.test(l) && /Summary of guidelines/i.test(l));
  const appendixA = start >= 0;
  start = appendixA ? start + 1 : 0;
  const rules = new Map<string, MisraRule>();
  const warnings: string[] = [];
  let cur: MisraRule | null = null;
  // Kategori kural satırında ya da hemen sonraki satırda olabilir (misra.py ile aynı).
  let awaitingCategory = false;
  let textDone = false;

  const finish = () => {
    if (cur) {
      cur.text = cur.text.replace(/\s+/g, ' ').trim();
      if (rules.has(cur.id)) warnings.push(`${cur.id} birden çok kez tanımlı; sonuncusu kullanıldı.`);
      rules.set(cur.id, cur);
    }
    cur = null;
  };

  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!.trimEnd();
    if (/^\s*Appendix B\b/.test(line)) break;
    const h = HEAD.exec(line);
    if (h) {
      finish();
      const isDir = /^dir/i.test(h[1]!);
      cur = { id: `${isDir ? 'D' : ''}${Number(h[2])}.${Number(h[3])}`, category: null, text: '' };
      let rest = h[4]!.trim();
      const c = CATEGORY.exec(rest);
      if (c && c.index <= 2) {
        // "Rule 10.4 Required Both operands…" — kategori kimlikten hemen sonra
        cur.category = norm(c[1]!);
        rest = rest.slice(c.index + c[0].length).replace(/^[\s:–-]+/, '');
      } else if (c && rest.slice(c.index + c[0].length).trim() === '') {
        // "Rule 10.4 Both operands… Required" — kategori satır sonunda
        cur.category = norm(c[1]!);
        rest = rest.slice(0, c.index).trim();
      }
      awaitingCategory = !cur.category;
      cur.text = rest;
      textDone = false;
      continue;
    }
    if (!cur) continue;
    const r: MisraRule = cur;
    if (!line.trim()) {
      if (r.text) textDone = true;
      continue;
    }
    if (awaitingCategory) {
      awaitingCategory = false;
      const only = CATEGORY_ONLY.exec(line);
      if (only) {
        r.category = norm(only[1]!);
        continue;
      }
    }
    if (textDone) continue;
    if (!r.text) r.text = line.trim();
    // misra.py: devam satırı küçük harfle başlar. Büyük harfle başlayan satır yeni bir bölüm başlığıdır.
    else if (/^\s*[\p{Ll}(,;]/u.test(line)) r.text += ` ${line.trim()}`;
    else textDone = true;
  }
  finish();

  const all = [...rules.values()];
  const counts = {
    rules: all.filter((r) => !r.id.startsWith('D')).length,
    dirs: all.filter((r) => r.id.startsWith('D')).length,
    mandatory: all.filter((r) => r.category === 'Mandatory').length,
    required: all.filter((r) => r.category === 'Required').length,
    advisory: all.filter((r) => r.category === 'Advisory').length,
    noCategory: all.filter((r) => !r.category).length,
    noText: all.filter((r) => !r.text).length,
  };
  if (!all.length) warnings.push('Hiç kural bulunamadı. Her kural "Rule 10.4 Required" biçiminde bir satırla başlamalı, metni sonraki satırda olmalı.');
  if (counts.noCategory) warnings.push(`${counts.noCategory} kuralın kategorisi (Mandatory/Required/Advisory) yok.`);
  if (counts.noText) warnings.push(`${counts.noText} kuralın metni yok.`);
  return { rules, counts, appendixA, warnings };
}

const cache = new Map<string, { mtime: number; set: MisraRuleSet }>();

/** Dosyadan (mtime ile önbellekli) okur. */
export function loadMisraRuleTexts(file: string, mtimeMs: number): MisraRuleSet {
  const hit = cache.get(file);
  if (hit && hit.mtime === mtimeMs) return hit.set;
  const set = parseMisraRuleTexts(decodeRuleTexts(readFileSync(file)));
  cache.set(file, { mtime: mtimeMs, set });
  return set;
}

/** "misra-c2012-10.4" / "misra-c2012-dir-4.6" / "misra-c2012-D4.6" → "10.4" / "D4.6" */
export function misraRuleId(code: string | null | undefined): string | null {
  const m = /^misra-c2012-(?:(dir-?|d)\s*)?(\d+)\.(\d+)$/i.exec(code ?? '');
  if (!m) return null;
  return `${m[1] ? 'D' : ''}${Number(m[2])}.${Number(m[3])}`;
}

const SEVERITY: Record<MisraCategory, Diagnostic['severity']> = { Mandatory: 'hata', Required: 'uyari', Advisory: 'not' };

/**
 * misra.py bulgularına kural metnini ve kategoriyi ekler. Önem kategoriden gelir:
 * Mandatory → hata (sapma yapılamaz), Required → uyarı (belgelenmiş sapmayla kabul edilebilir), Advisory → not.
 */
export function annotateMisra(ds: Diagnostic[], set: MisraRuleSet | null): Diagnostic[] {
  return ds.map((d) => {
    const id = misraRuleId(d.code);
    if (!id) return d;
    const rule = set?.rules.get(id);
    if (!rule) {
      // Metin yoksa misra.py'nin "--rule-texts kullanın" iletisi yerine kısa ve doğru bir ileti.
      return /misra violation/i.test(d.message) ? { ...d, message: `MISRA C:2012 ${id.startsWith('D') ? 'Dir' : 'Rule'} ${id.replace(/^D/, '')} ihlali${set ? ' (kural metni dosyasında yok)' : ''}` } : d;
    }
    const tag = rule.category ? ` (${rule.category})` : '';
    return {
      ...d,
      message: `${id.startsWith('D') ? 'Dir' : 'Rule'} ${id.replace(/^D/, '')}${tag}: ${rule.text || 'metin yok'}`,
      severity: rule.category ? SEVERITY[rule.category] : d.severity,
    };
  });
}

/** Bulguların kategori ve kural dağılımı: "Mandatory 2 · Required 14 · Advisory 5; en sık: 10.4×6, 15.5×3" */
export function misraSummary(ds: Diagnostic[], set: MisraRuleSet | null): string | null {
  const byRule = new Map<string, number>();
  const byCat = new Map<string, number>();
  for (const d of ds) {
    const id = misraRuleId(d.code);
    if (!id) continue;
    byRule.set(id, (byRule.get(id) ?? 0) + 1);
    const cat = set?.rules.get(id)?.category ?? 'kategorisiz';
    byCat.set(cat, (byCat.get(cat) ?? 0) + 1);
  }
  if (!byRule.size) return null;
  const order = ['Mandatory', 'Required', 'Advisory', 'kategorisiz'];
  const cats = order.filter((c) => byCat.has(c)).map((c) => `${c} ${byCat.get(c)}`);
  const top = [...byRule].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k}×${n}`);
  const total = [...byRule.values()].reduce((a, b) => a + b, 0);
  return `MISRA: ${total} ihlal, ${byRule.size} kural${set ? ` · ${cats.join(' · ')}` : ''}; en sık: ${top.join(', ')}`;
}

/** Metin dosyasının özeti: "143 kural + 17 yönerge (Mandatory 16 · Required 109 · Advisory 35)" */
export function describeRuleSet(set: MisraRuleSet): string {
  const c = set.counts;
  return `${c.rules} kural${c.dirs ? ` + ${c.dirs} yönerge` : ''} (Mandatory ${c.mandatory} · Required ${c.required} · Advisory ${c.advisory})`;
}
