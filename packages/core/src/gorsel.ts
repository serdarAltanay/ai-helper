// Görsel dosyalarını ilk baytlarından tanıma (model sunucusu llama.cpp yalnızca PNG, JPEG, GIF ve BMP okur).
import path from 'node:path';

export interface GorselBasligi {
  mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/bmp';
  genislik: number;
  yukseklik: number;
}

/** Dosyanın ilk baytlarından görsel türü ve boyutu; desteklenen bir görsel değilse null. */
export function gorselBasligi(b: Buffer): GorselBasligi | null {
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) {
    return { mime: 'image/png', genislik: b.readUInt32BE(16), yukseklik: b.readUInt32BE(20) };
  }
  if (b.length >= 10 && (b.toString('latin1', 0, 6) === 'GIF87a' || b.toString('latin1', 0, 6) === 'GIF89a')) {
    return { mime: 'image/gif', genislik: b.readUInt16LE(6), yukseklik: b.readUInt16LE(8) };
  }
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) {
    return { mime: 'image/bmp', genislik: Math.abs(b.readInt32LE(18)), yukseklik: Math.abs(b.readInt32LE(22)) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1]!;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) {
        i += m === 0xff ? 1 : 2;
        continue;
      }
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { mime: 'image/jpeg', yukseklik: b.readUInt16BE(i + 5), genislik: b.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
    return { mime: 'image/jpeg', genislik: 0, yukseklik: 0 };
  }
  return null;
}

/** Tarayıcının çevirmesi gereken (llama.cpp'nin okuyamadığı) görsel biçimleri. */
export function cevrilmesiGereken(b: Buffer, ad: string): string | null {
  const ext = path.extname(ad).toLowerCase();
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'WebP';
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp') {
    const brand = b.toString('latin1', 8, 12);
    if (/^avi[fs]$/.test(brand)) return 'AVIF';
    if (/^(heic|heix|hevc|mif1|msf1)$/.test(brand)) return 'HEIC';
  }
  if (b.length >= 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 0x2a))) return 'TIFF';
  if (ext === '.svg' || ext === '.ico' || ext === '.tif' || ext === '.tiff' || ext === '.heic' || ext === '.avif' || ext === '.webp') return ext.slice(1).toUpperCase();
  return null;
}
