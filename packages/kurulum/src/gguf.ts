// GGUF başlığından model bilgisi (yalnızca okuma; tensörlere bakılmaz). Katalogda olmayan bir model dosyası elle
// verildiğinde mimarisini, bağlam uzunluğunu, düşünme desteğini ve bölünmüş dosya parçalarını bulmak için.
//
// Biçim (GGUF v2/v3, küçük uçlu): "GGUF" · sürüm u32 · tensör sayısı u64 · anahtar sayısı u64 · anahtar/değer çiftleri.
// Anahtar: u64 uzunluk + UTF-8. Değer: tür u32 + değer (dizi: öğe türü u32 + sayı u64 + öğeler).
// Sözcük dağarcığı dizileri (yüz binlerce metin) okunmadan atlanır; başlık birkaç MB'ı geçmez.
import { closeSync, openSync, readSync } from 'node:fs';
import { PackageError } from './manifest.ts';

export interface GgufBilgi {
  surum: number;
  /** general.architecture (ör. qwen3, qwen35moe, gpt-oss; görsel kodlayıcıda clip) */
  mimari: string | null;
  /** general.name */
  ad: string | null;
  /** general.size_label (ör. 9B, 35B-A3B) */
  boyutEtiketi: string | null;
  /** <mimari>.context_length: modelin eğitildiği bağlam */
  baglam: number | null;
  /** Görsel kodlayıcı (mmproj) dosyası mı */
  mmproj: boolean;
  /** <mimari>.pooling_type var: embedding modeli olabilir */
  havuzlama: number | null;
  /** Sohbet şablonu düşünme (thinking/reasoning) içeriyor */
  dusunme: boolean;
  sablonVar: boolean;
  /** Bölünmüş dosya: split.count / split.no (0'dan) */
  parcaSayisi: number;
  parcaNo: number;
}

const SABIT_BOYUT: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
const METIN = 8;
const DIZI = 9;
/** Bundan uzun metinler saklanmaz (sohbet şablonu ~10–30 KB). */
const EN_UZUN_METIN = 1 << 20;

class Okuyucu {
  private buf = Buffer.alloc(1 << 20);
  private bas = 0; // tampondaki ilk baytın dosyadaki yeri
  private uz = 0; // tampondaki geçerli bayt
  pos = 0;
  private fd: number;
  private dosya: string;
  constructor(fd: number, dosya: string) {
    this.fd = fd;
    this.dosya = dosya;
  }

  private doldur(n: number): void {
    if (this.pos >= this.bas && this.pos + n <= this.bas + this.uz) return;
    if (n > this.buf.length) this.buf = Buffer.alloc(Math.max(n, this.buf.length * 2));
    this.bas = this.pos;
    this.uz = readSync(this.fd, this.buf, 0, this.buf.length, this.pos);
    if (this.uz < n) throw new PackageError(`${this.dosya}: GGUF başlığı yarım (dosya kesik).`);
  }
  private al(n: number): Buffer {
    this.doldur(n);
    const o = this.pos - this.bas;
    this.pos += n;
    return this.buf.subarray(o, o + n);
  }
  u32 = () => this.al(4).readUInt32LE(0);
  u64(): number {
    const v = this.al(8).readBigUInt64LE(0);
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new PackageError(`${this.dosya}: GGUF başlığında geçersiz uzunluk.`);
    return Number(v);
  }
  metin(sakla = true): string | null {
    const n = this.u64();
    if (!sakla || n > EN_UZUN_METIN) {
      this.pos += n;
      return null;
    }
    return this.al(n).toString('utf8');
  }
  sayi(tur: number): number | boolean {
    const b = this.al(SABIT_BOYUT[tur]!);
    switch (tur) {
      case 0: return b.readUInt8(0);
      case 1: return b.readInt8(0);
      case 2: return b.readUInt16LE(0);
      case 3: return b.readInt16LE(0);
      case 4: return b.readUInt32LE(0);
      case 5: return b.readInt32LE(0);
      case 6: return b.readFloatLE(0);
      case 7: return b.readUInt8(0) !== 0;
      case 10: return Number(b.readBigUInt64LE(0));
      case 11: return Number(b.readBigInt64LE(0));
      default: return b.readDoubleLE(0);
    }
  }
  /** Değeri okur; diziler atlanır (null döner). */
  deger(tur: number): string | number | boolean | null {
    if (tur === METIN) return this.metin();
    if (tur === DIZI) {
      const ogeTur = this.u32();
      const n = this.u64();
      if (ogeTur === METIN) for (let i = 0; i < n; i++) this.metin(false);
      else if (SABIT_BOYUT[ogeTur] !== undefined) this.pos += n * SABIT_BOYUT[ogeTur]!;
      else throw new PackageError(`${this.dosya}: GGUF dizisinde desteklenmeyen öğe türü ${ogeTur}.`);
      return null;
    }
    if (SABIT_BOYUT[tur] === undefined) throw new PackageError(`${this.dosya}: GGUF'ta bilinmeyen değer türü ${tur}.`);
    return this.sayi(tur);
  }
}

export function ggufOku(dosya: string): GgufBilgi {
  const fd = openSync(dosya, 'r');
  try {
    const m = Buffer.alloc(4);
    if (readSync(fd, m, 0, 4, 0) < 4 || m.toString('latin1') !== 'GGUF') throw new PackageError(`${dosya}: GGUF dosyası değil.`);
    const r = new Okuyucu(fd, dosya);
    r.pos = 4;
    const surum = r.u32();
    if (surum < 2 || surum > 3) throw new PackageError(`${dosya}: desteklenmeyen GGUF sürümü ${surum}.`);
    r.u64(); // tensör sayısı
    const n = r.u64();
    if (n > 100_000) throw new PackageError(`${dosya}: GGUF başlığında geçersiz anahtar sayısı.`);
    const kv = new Map<string, string | number | boolean>();
    for (let i = 0; i < n; i++) {
      const anahtar = r.metin() ?? '';
      const v = r.deger(r.u32());
      if (v !== null) kv.set(anahtar, v);
    }
    const str = (k: string) => (typeof kv.get(k) === 'string' ? (kv.get(k) as string) : null);
    const num = (k: string) => (typeof kv.get(k) === 'number' ? (kv.get(k) as number) : null);
    const mimari = str('general.architecture');
    const sablon = str('tokenizer.chat_template');
    return {
      surum,
      mimari,
      ad: str('general.name'),
      boyutEtiketi: str('general.size_label'),
      baglam: mimari ? num(`${mimari}.context_length`) : null,
      mmproj: mimari === 'clip' || str('general.type') === 'mmproj',
      havuzlama: mimari ? num(`${mimari}.pooling_type`) : null,
      dusunme: !!sablon && /<think>|enable_thinking|reasoning_effort|reasoning_content/.test(sablon),
      sablonVar: !!sablon,
      parcaSayisi: num('split.count') ?? 1,
      parcaNo: num('split.no') ?? 0,
    };
  } finally {
    closeSync(fd);
  }
}

/** "Model-00001-of-00003.gguf" → { kok: "Model", no: 1, sayi: 3 } (llama.cpp gguf-split adlandırması). */
export function parcaAdi(ad: string): { kok: string; no: number; sayi: number } | null {
  const m = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i.exec(ad);
  return m ? { kok: m[1]!, no: Number(m[2]), sayi: Number(m[3]) } : null;
}

export function parcaDosyaAdi(kok: string, no: number, sayi: number): string {
  return `${kok}-${String(no).padStart(5, '0')}-of-${String(sayi).padStart(5, '0')}.gguf`;
}
