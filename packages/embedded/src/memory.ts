// Flash/RAM kullanımı: linker script MEMORY bölgeleri + ELF program başlıkları.
// Kural (bağlayıcının yaptığı gibi): bir LOAD segmenti dosyadaki içeriği kadar (filesz) yükleme adresindeki (LMA)
// bölgeyi, bellekteki boyu kadar (memsz) çalışma adresindeki (VMA) bölgeyi kullanır. Böylece .data hem FLASH'ta
// (ilk değerler) hem RAM'de sayılır; .bss yalnızca RAM'de.
import type { MemoryRegionUsage, MemoryReport, MemorySection, MemorySymbol } from '@yonga/protocol';
import { PF_W, PT_LOAD, SHF_ALLOC, SHF_EXEC, SHT_NOBITS, type ElfInfo } from './elf.ts';

export interface LinkerRegion {
  name: string;
  attrs: string;
  origin: number;
  length: number;
}

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

/** Basit ifade değerlendirici: sayılar (0x.., ondalık, K/M/G son ekli), + - * / ve parantez, bilinen semboller. */
export function evalLinkerExpr(expr: string, vars: Map<string, string>, depth = 0): number {
  const tokens = expr.match(/0[xX][0-9a-fA-F]+[kKmMgG]?|\d+[kKmMgG]?|[A-Za-z_.$][\w.$]*|[()+\-*/]/g) ?? [];
  let i = 0;
  const num = (t: string): number => {
    const m = /^(0[xX][0-9a-fA-F]+|\d+)([kKmMgG]?)$/.exec(t);
    if (m) {
      const base = Number(m[1]);
      const mul = { k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[m[2]!.toLowerCase() as 'k' | 'm' | 'g'] ?? 1;
      return base * mul;
    }
    const v = vars.get(t);
    if (v !== undefined && depth < 8) return evalLinkerExpr(v, vars, depth + 1);
    return NaN;
  };
  const primary = (): number => {
    const t = tokens[i++];
    if (t === undefined) return NaN;
    if (t === '(') {
      const v = sum();
      i++; // ')'
      return v;
    }
    if (t === '-') return -primary();
    return num(t);
  };
  const product = (): number => {
    let v = primary();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++];
      const r = primary();
      v = op === '*' ? v * r : Math.floor(v / r);
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++];
      const r = product();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  return i === tokens.length ? v : NaN;
}

/** Linker script'teki MEMORY { ... } bölgeleri. Çözülemeyen ifadeli bölgeler atlanır. */
export function parseLinkerMemory(script: string): LinkerRegion[] {
  const text = stripComments(script);
  const vars = new Map<string, string>();
  for (const m of text.matchAll(/(?:^|[;{}\s])([A-Za-z_][\w.$]*)\s*=\s*([^;=]+);/g)) vars.set(m[1]!, m[2]!.trim());
  const regions: LinkerRegion[] = [];
  for (const block of text.matchAll(/\bMEMORY\s*\{([\s\S]*?)\}/g)) {
    for (const m of block[1]!.matchAll(/([A-Za-z_][\w.$]*)\s*(?:\(([^)]*)\))?\s*:\s*(?:ORIGIN|org|o)\s*=\s*([^,]+?)\s*,\s*(?:LENGTH|len|l)\s*=\s*([^\n]+)/g)) {
      const origin = evalLinkerExpr(m[3]!, vars);
      const length = evalLinkerExpr(m[4]!.replace(/[,;]\s*$/, ''), vars);
      if (Number.isFinite(origin) && Number.isFinite(length) && length > 0) regions.push({ name: m[1]!, attrs: (m[2] ?? '').trim(), origin, length });
    }
  }
  return regions;
}

export interface PreviousUsage {
  regions?: Record<string, number>;
  image?: number;
  ram?: number;
}

export function buildMemoryReport(
  elf: ElfInfo,
  elfPath: string,
  regions: LinkerRegion[],
  linkerScript: string | null,
  prev: PreviousUsage | null,
): MemoryReport {
  const regionOf = (a: number) => regions.find((r) => a >= r.origin && a < r.origin + r.length) ?? null;
  const used = new Map<string, number>(regions.map((r) => [r.name, 0]));
  let image = 0;
  let ram = 0;
  for (const s of elf.segments) {
    if (s.type !== PT_LOAD || (!s.filesz && !s.memsz)) continue;
    image += s.filesz;
    if (s.flags & PF_W) ram += s.memsz;
    const lma = regionOf(s.paddr);
    const vma = regionOf(s.vaddr);
    if (lma && vma && lma === vma) used.set(lma.name, used.get(lma.name)! + Math.max(s.filesz, s.memsz));
    else {
      if (lma && s.filesz) used.set(lma.name, used.get(lma.name)! + s.filesz);
      if (vma && s.memsz) used.set(vma.name, used.get(vma.name)! + s.memsz);
    }
  }

  const regionUsage: MemoryRegionUsage[] = regions.map((r) => ({
    name: r.name,
    origin: r.origin,
    size: r.length,
    used: used.get(r.name)!,
    delta: prev?.regions && prev.regions[r.name] !== undefined ? used.get(r.name)! - prev.regions[r.name]! : null,
  }));

  const sections: MemorySection[] = elf.sections
    .filter((s) => s.flags & SHF_ALLOC && s.size > 0)
    .map((s) => ({ name: s.name, addr: s.addr, size: s.size, region: regionOf(s.addr)?.name ?? null, nobits: s.type === SHT_NOBITS }))
    .sort((a, b) => a.addr - b.addr);

  // En büyük semboller (takma adlar: aynı adres ve boyda ilk ad).
  const seen = new Set<string>();
  const top: MemorySymbol[] = [];
  const allocIdx = new Set(elf.sections.map((s, i) => (s.flags & SHF_ALLOC ? i : -1)).filter((i) => i >= 0));
  const execIdx = new Set(elf.sections.map((s, i) => (s.flags & SHF_EXEC ? i : -1)).filter((i) => i >= 0));
  for (const sym of [...elf.symbols].filter((x) => (x.type === 1 || x.type === 2) && x.size > 0 && allocIdx.has(x.shndx)).sort((a, b) => b.size - a.size)) {
    const key = `${sym.value & ~1}:${sym.size}`;
    if (seen.has(key)) continue;
    seen.add(key);
    top.push({ name: sym.name, size: sym.size, kind: sym.type === 2 || execIdx.has(sym.shndx) ? 'kod' : 'veri' });
    if (top.length >= 20) break;
  }

  return {
    elf: elfPath,
    arch: elf.machine,
    linkerScript,
    regions: regionUsage,
    totals: {
      image,
      ram,
      imageDelta: prev?.image !== undefined ? image - prev.image : null,
      ramDelta: prev?.ram !== undefined ? ram - prev.ram : null,
    },
    sections,
    top,
  };
}

export function usageSnapshot(r: MemoryReport): PreviousUsage {
  return { regions: Object.fromEntries(r.regions.map((x) => [x.name, x.used])), image: r.totals.image, ram: r.totals.ram };
}

const kb = (n: number) => (Math.abs(n) >= 1024 ? `${(n / 1024).toFixed(n % 1024 ? 1 : 0)} KB` : `${n} B`);
const signed = (n: number | null) => (n === null || n === 0 ? '' : ` (${n > 0 ? '+' : '−'}${kb(Math.abs(n))})`);

/** Modele gösterilecek özet. */
export function formatMemoryReport(r: MemoryReport): string {
  const lines: string[] = [`${r.elf} · ${r.arch}${r.linkerScript ? ` · ${r.linkerScript}` : ''}`];
  if (r.regions.length) {
    for (const g of r.regions) {
      const pct = g.size ? ((g.used / g.size) * 100).toFixed(1) : '?';
      lines.push(`${g.name.padEnd(10)} ${kb(g.used).padStart(9)} / ${kb(g.size).padEnd(8)} %${pct}${signed(g.delta)}${g.used > g.size ? '  TAŞMA!' : ''}`);
    }
  } else {
    lines.push(`Görüntü (flash) ${kb(r.totals.image)}${signed(r.totals.imageDelta)} · RAM (data+bss) ${kb(r.totals.ram)}${signed(r.totals.ramDelta)}  [linker script bulunamadı: bölge doluluğu hesaplanamadı]`);
  }
  if (r.top.length) {
    lines.push('En büyük semboller:');
    for (const s of r.top.slice(0, 12)) lines.push(`  ${kb(s.size).padStart(9)}  ${s.kind}  ${s.name}`);
  }
  return lines.join('\n');
}
