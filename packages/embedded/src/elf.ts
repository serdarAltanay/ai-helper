// ELF okuyucu (32/64 bit, küçük/büyük endian). Harici araç (size, nm, objdump) gerekmez; ARM, RISC-V, Xtensa,
// AArch64 ve x86 dosyalarında aynı çalışır. Yalnızca bellek raporu için gereken kısımlar okunur.

export interface ElfSection {
  name: string;
  type: number;
  flags: number;
  addr: number;
  size: number;
}

export interface ElfSegment {
  type: number;
  flags: number;
  vaddr: number;
  paddr: number;
  filesz: number;
  memsz: number;
}

export interface ElfSymbol {
  name: string;
  value: number;
  size: number;
  /** 1 = OBJECT, 2 = FUNC */
  type: number;
  shndx: number;
}

export interface ElfInfo {
  bits: 32 | 64;
  little: boolean;
  machine: string;
  sections: ElfSection[];
  segments: ElfSegment[];
  symbols: ElfSymbol[];
}

export const SHT_NOBITS = 8;
export const SHF_WRITE = 1;
export const SHF_ALLOC = 2;
export const SHF_EXEC = 4;
export const PT_LOAD = 1;
export const PF_W = 2;

const MACHINES: Record<number, string> = {
  3: 'x86',
  8: 'MIPS',
  20: 'PowerPC',
  40: 'ARM',
  62: 'x86-64',
  83: 'AVR',
  94: 'Xtensa',
  105: 'MSP430',
  183: 'AArch64',
  243: 'RISC-V',
  258: 'LoongArch',
};

export class ElfError extends Error {}

export function parseElf(buf: Buffer): ElfInfo {
  if (buf.length < 52 || buf.readUInt32BE(0) !== 0x7f454c46) throw new ElfError('ELF dosyası değil.');
  const bits = buf[4] === 2 ? 64 : 32;
  const little = buf[5] !== 2;
  const u16 = (o: number) => (little ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o: number) => (little ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const u64 = (o: number) => Number(little ? buf.readBigUInt64LE(o) : buf.readBigUInt64BE(o));

  const machine = MACHINES[u16(18)] ?? `makine ${u16(18)}`;
  const phoff = bits === 64 ? u64(32) : u32(28);
  const shoff = bits === 64 ? u64(40) : u32(32);
  const phentsize = u16(bits === 64 ? 54 : 42);
  const phnum = u16(bits === 64 ? 56 : 44);
  const shentsize = u16(bits === 64 ? 58 : 46);
  const shnum = u16(bits === 64 ? 60 : 48);
  const shstrndx = u16(bits === 64 ? 62 : 50);
  const inRange = (off: number, len: number) => off >= 0 && off + len <= buf.length;

  const segments: ElfSegment[] = [];
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize;
    if (!inRange(o, phentsize)) break;
    if (bits === 64) {
      segments.push({ type: u32(o), flags: u32(o + 4), vaddr: u64(o + 16), paddr: u64(o + 24), filesz: u64(o + 32), memsz: u64(o + 40) });
    } else {
      segments.push({ type: u32(o), vaddr: u32(o + 8), paddr: u32(o + 12), filesz: u32(o + 16), memsz: u32(o + 20), flags: u32(o + 24) });
    }
  }

  interface RawSec extends ElfSection {
    nameOff: number;
    offset: number;
    link: number;
    entsize: number;
  }
  const raw: RawSec[] = [];
  for (let i = 0; i < shnum; i++) {
    const o = shoff + i * shentsize;
    if (!inRange(o, shentsize)) break;
    if (bits === 64) {
      raw.push({ nameOff: u32(o), type: u32(o + 4), flags: u64(o + 8), addr: u64(o + 16), offset: u64(o + 24), size: u64(o + 32), link: u32(o + 40), entsize: u64(o + 56), name: '' });
    } else {
      raw.push({ nameOff: u32(o), type: u32(o + 4), flags: u32(o + 8), addr: u32(o + 12), offset: u32(o + 16), size: u32(o + 20), link: u32(o + 24), entsize: u32(o + 36), name: '' });
    }
  }
  const cstr = (off: number) => {
    if (off < 0 || off >= buf.length) return '';
    const end = buf.indexOf(0, off);
    return buf.toString('latin1', off, end < 0 ? buf.length : end);
  };
  const shstr = raw[shstrndx];
  for (const s of raw) s.name = shstr && shstr.type !== SHT_NOBITS ? cstr(shstr.offset + s.nameOff) : '';

  const symbols: ElfSymbol[] = [];
  const symtab = raw.find((s) => s.type === 2) ?? raw.find((s) => s.type === 11); // SYMTAB, yoksa DYNSYM
  if (symtab && raw[symtab.link]) {
    const strOff = raw[symtab.link]!.offset;
    const ent = symtab.entsize || (bits === 64 ? 24 : 16);
    for (let o = symtab.offset; o + ent <= symtab.offset + symtab.size && inRange(o, ent); o += ent) {
      if (bits === 64) {
        const info = buf[o + 4]!;
        symbols.push({ name: cstr(strOff + u32(o)), type: info & 0xf, shndx: u16(o + 6), value: u64(o + 8), size: u64(o + 16) });
      } else {
        const info = buf[o + 12]!;
        symbols.push({ name: cstr(strOff + u32(o)), value: u32(o + 4), size: u32(o + 8), type: info & 0xf, shndx: u16(o + 14) });
      }
    }
  }

  return {
    bits,
    little,
    machine,
    sections: raw.map(({ name, type, flags, addr: a, size }) => ({ name, type, flags, addr: a, size })),
    segments,
    symbols,
  };
}
