// Metin dosyalarını kodlamasını ve satır sonunu koruyarak okuma/yazma.
// Gömülü projelerde eski Windows-1254 / Latin kaynak dosyaları ve CRLF yaygındır; bunları UTF-8/LF'ye
// çevirip geri yazmak dosyayı bozar. Model her zaman LF'li metin görür; yazarken özgün biçime dönülür.

export type TextEncodingName = 'utf8' | 'utf8bom' | 'utf16le' | 'windows-1254';

export interface TextFile {
  /** LF'ye normalize edilmiş içerik. */
  text: string;
  encoding: TextEncodingName;
  eol: '\n' | '\r\n';
}

const utf8Strict = new TextDecoder('utf-8', { fatal: true });
const win1254 = new TextDecoder('windows-1254');

let win1254Table: Map<string, number> | null = null;
function win1254Encode(s: string): Buffer {
  if (!win1254Table) {
    win1254Table = new Map();
    for (let b = 0; b < 256; b++) {
      const ch = win1254.decode(Uint8Array.of(b));
      if (!win1254Table.has(ch)) win1254Table.set(ch, b);
    }
  }
  const out = Buffer.alloc(s.length);
  let i = 0;
  for (const ch of s) {
    const b = win1254Table.get(ch);
    if (b === undefined) throw new Error(`"${ch}" karakteri dosyanın kodlamasında (Windows-1254) yok`);
    out[i++] = b;
  }
  return out.subarray(0, i);
}

/** İlk 8 KB'ta NUL baytı varsa ikili kabul edilir (UTF-16 BOM'lu dosyalar hariç). */
export function looksBinary(buf: Uint8Array): boolean {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return false;
  const n = Math.min(buf.length, 8192);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

/** İkili dosyada null döner. */
export function decodeText(buf: Buffer): TextFile | null {
  if (looksBinary(buf)) return null;
  let encoding: TextEncodingName;
  let raw: string;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    encoding = 'utf8bom';
    raw = buf.subarray(3).toString('utf8');
  } else if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    encoding = 'utf16le';
    raw = buf.subarray(2).toString('utf16le');
  } else {
    try {
      raw = utf8Strict.decode(buf);
      encoding = 'utf8';
    } catch {
      raw = win1254.decode(buf);
      encoding = 'windows-1254';
    }
  }
  const crlf = (raw.match(/\r\n/g) ?? []).length;
  const lf = (raw.match(/\n/g) ?? []).length;
  const eol = crlf > 0 && crlf * 2 >= lf ? '\r\n' : '\n';
  return { text: raw.replace(/\r\n/g, '\n'), encoding, eol };
}

export function encodeText(file: TextFile): Buffer {
  const raw = file.eol === '\r\n' ? file.text.replace(/\r?\n/g, '\r\n') : file.text;
  switch (file.encoding) {
    case 'utf8':
      return Buffer.from(raw, 'utf8');
    case 'utf8bom':
      return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(raw, 'utf8')]);
    case 'utf16le':
      return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(raw, 'utf16le')]);
    case 'windows-1254':
      return win1254Encode(raw);
  }
}

/** Model çıktısını sınırla: baştan ve sondan korur, ortayı atar. */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = Math.floor(max * 0.4);
  const tail = max - head;
  return `${s.slice(0, head)}\n\n… [${s.length - max} karakter kısaltıldı] …\n\n${s.slice(-tail)}`;
}
