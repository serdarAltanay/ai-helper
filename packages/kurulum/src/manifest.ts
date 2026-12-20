// İmzalı manifest: paketteki her dosyanın boyutu ve SHA-256 özeti, Ed25519 ile imzalanır.
//
//   MANIFEST.json   dosya listesi + sürüm bilgisi (imzalanan bayt dizisi tam olarak bu dosyadır)
//   MANIFEST.sig    MANIFEST.json baytlarının Ed25519 imzası (base64)
//
// Doğrulama sırası: imza → JSON → her dosyanın özeti. İmza doğrulanmadan JSON'a güvenilmez.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const MANIFEST = 'MANIFEST.json';
export const SIGNATURE = 'MANIFEST.sig';
/** Paketin içindeki açık anahtar (yalnızca ilk kurulumda güven çapası olarak kullanılır). */
export const PACKAGE_KEY = 'imza-anahtari.pem';

export type Product = 'yonga' | 'yonga-araclar' | 'yonga-motor' | 'yonga-modeller' | 'yonga-bagimliliklar';

/**
 * Bağımlılık paketindeki bir sistem bileşeni kurulumu (VC++ çalışma zamanı, NVIDIA sürücüsü…). Tanım imzalı
 * manifestin içindedir: kurulum yalnızca imzası doğrulanmış, özeti tutan dosyayı çalıştırır.
 */
export interface KurulumOgesi {
  /** Bağımlılık adı (bagimlilik.ts): vc-calisma-zamani | nvidia-surucu */
  ad: string;
  baslik: string;
  /** Paket içindeki göreli yol (ileri eğik çizgi), ör. dosyalar/vc_redist.x64.exe */
  dosya: string;
  argumanlar: string[];
  /** Başarı sayılan çıkış kodları (1638: daha yeni sürüm zaten kurulu, 3010: yeniden başlatma gerekir) */
  basariKodlari: number[];
  /** Kurulumdan sonra yeniden başlatma önerilir */
  yenidenBaslatma: boolean;
  /** Bileşenin sürümü (dosyadan okunabildiyse) */
  surum?: string;
}

/** Motor paketi (llama.cpp derlemesi) bilgisi. */
export interface EngineMeta {
  /** llama.cpp sürüm etiketi, ör. b13007 */
  llamaCpp: string;
  arka: 'cuda' | 'cpu' | 'vulkan';
  /** CUDA derlemesinin istediği en düşük sürücü CUDA sürümü, ör. 12.4 */
  cuda?: string;
  /** Görsel üretimi için stable-diffusion.cpp derlemesi (motor\gorsel\), ör. master-1278-f5917dd */
  sd?: string;
}

/** Model paketi bilgisi. */
export interface ModelsMeta {
  katman: string;
  /** Pakete konan katalog.json sürümü */
  katalog: string;
  modeller: string[];
}

/** Platformdan bağımsız paketlerin (model dosyaları) platform değeri. */
export const ANY_PLATFORM = 'hepsi';

export interface ManifestFile {
  boyut: number;
  sha256: string;
}

export interface Manifest {
  bicim: 1;
  urun: Product;
  surum: string;
  platform: string;
  /** Pakete konan Node.js sürümü (yalnızca ajan paketi). */
  node?: string;
  motor?: EngineMeta;
  modeller?: ModelsMeta;
  /** Sistem bileşeni kurulumları (yalnızca yonga-bagimliliklar paketi). */
  bagimliliklar?: KurulumOgesi[];
  olusturma: string;
  /** İmzalayan anahtarın parmak izi (bilgi amaçlı; doğrulama anahtarın kendisiyle yapılır). */
  anahtar: string;
  /** Göreli yol (ileri eğik çizgi) → boyut + özet. */
  dosyalar: Record<string, ManifestFile>;
}

export class PackageError extends Error {}

/** Paket türü ve platform denetimi. */
export function checkManifest(m: Manifest, product: Product): void {
  if (m.urun !== product) throw new PackageError(`Bu bir ${product} paketi değil (${m.urun}).`);
  if (m.platform !== PLATFORM && m.platform !== ANY_PLATFORM) throw new PackageError(`Paket ${m.platform} için; bu bilgisayar ${PLATFORM}.`);
}

export const PLATFORM = `${process.platform}-${process.arch}`;

// ------------------------------------------------------------------ anahtarlar

export function generateKeys(): { publicPem: string; privatePem: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

/** Açık anahtarın parmak izi: SHA-256(SPKI DER) ilk 16 bayt, 4'lü gruplar. */
export function fingerprint(publicPem: string): string {
  const der = createPublicKey(publicPem).export({ type: 'spki', format: 'der' });
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32).toUpperCase();
  return hex.match(/.{4}/g)!.join(' ');
}

export function publicFromPrivate(privatePem: string): string {
  return createPublicKey(createPrivateKey(privatePem)).export({ type: 'spki', format: 'pem' }).toString();
}

export function signBytes(data: Buffer, privatePem: string): string {
  return sign(null, data, createPrivateKey(privatePem)).toString('base64');
}

export function verifyBytes(data: Buffer, signatureB64: string, publicPem: string): boolean {
  try {
    return verify(null, data, createPublicKey(publicPem), Buffer.from(signatureB64.trim(), 'base64'));
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ yollar ve sürümler

/**
 * Manifest yolu güvenli mi? Uzaktan gelen manifestle dosya yazılacağı için klasör dışına çıkan,
 * mutlak, sürücü harfli veya ters eğik çizgili yollar reddedilir.
 */
export function isSafeRelPath(rel: string): boolean {
  if (!rel || rel.length > 400) return false;
  if (rel.includes('\\') || rel.includes('\0') || rel.includes(':')) return false;
  if (rel.startsWith('/')) return false;
  return rel.split('/').every((p) => p !== '' && p !== '.' && p !== '..' && !/[<>"|?*]/.test(p) && !/[. ]$/.test(p));
}

/** Sürüm karşılaştırma (1.2.10 > 1.2.9). Sayısal olmayan parçalar metin olarak karşılaştırılır. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/);
  const pb = b.split(/[.-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0';
    const y = pb[i] ?? '0';
    const nx = /^\d+$/.test(x) ? Number(x) : NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : NaN;
    const c = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
    if (c !== 0) return Math.sign(c);
  }
  return 0;
}

export function isValidVersion(v: string): boolean {
  return /^\d+(\.\d+){1,3}$/.test(v);
}

// ------------------------------------------------------------------ dosyalar

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file)
      .on('data', (c) => h.update(c))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

/** Klasördeki tüm dosyalar (göreli, ileri eğik çizgi). Kökteki MANIFEST dosyaları hariç. */
export function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(abs, e.name), r);
      else if (e.isFile() && r !== MANIFEST && r !== SIGNATURE) out.push(r);
    }
  };
  walk(dir, '');
  return out.sort();
}

/**
 * Sınırlı eşzamanlılıkla iş kuyruğu. İlk hatada yeni iş alınmaz, verilen AbortController iptal edilir
 * (süren indirmeler kesilir) ve tüm işler bittikten sonra ilk hata fırlatılır. Böylece hata anında arkada
 * açık soket/akış kalmaz.
 */
export async function pool<T>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<void>,
  abort?: AbortController,
): Promise<void> {
  let next = 0;
  let failed = false;
  let first: unknown;
  const worker = async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try {
        await fn(items[i]!, i);
      } catch (err) {
        if (!failed) {
          failed = true;
          first = err;
          abort?.abort();
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed) throw first;
}

export async function buildManifest(
  dir: string,
  meta: { urun: Product; surum: string; node?: string; anahtar: string; platform?: string; motor?: EngineMeta; modeller?: ModelsMeta; bagimliliklar?: KurulumOgesi[] },
  onProgress?: (done: number, total: number) => void,
): Promise<Manifest> {
  const files = listFiles(dir);
  const dosyalar: Record<string, ManifestFile> = {};
  let done = 0;
  await pool(files, 8, async (rel) => {
    if (!isSafeRelPath(rel)) throw new PackageError(`Pakete konamayacak dosya adı: ${rel}`);
    const abs = path.join(dir, ...rel.split('/'));
    dosyalar[rel] = { boyut: statSync(abs).size, sha256: await sha256File(abs) };
    onProgress?.(++done, files.length);
  });
  const sorted: Record<string, ManifestFile> = {};
  for (const k of Object.keys(dosyalar).sort()) sorted[k] = dosyalar[k]!;
  return {
    bicim: 1,
    urun: meta.urun,
    surum: meta.surum,
    platform: meta.platform ?? PLATFORM,
    ...(meta.node ? { node: meta.node } : {}),
    ...(meta.motor ? { motor: meta.motor } : {}),
    ...(meta.modeller ? { modeller: meta.modeller } : {}),
    ...(meta.bagimliliklar ? { bagimliliklar: meta.bagimliliklar } : {}),
    olusturma: new Date().toISOString(),
    anahtar: meta.anahtar,
    dosyalar: sorted,
  };
}

export function manifestBytes(m: Manifest): Buffer {
  return Buffer.from(JSON.stringify(m, null, 1) + '\n', 'utf8');
}

/** İmzayı doğrular, sonra JSON'u ayrıştırıp yapısını denetler. */
export function parseSignedManifest(bytes: Buffer, signatureB64: string, publicPem: string): Manifest {
  if (!verifyBytes(bytes, signatureB64, publicPem)) {
    throw new PackageError(
      `Paket imzası doğrulanamadı. Paket değiştirilmiş, bozulmuş ya da başka bir anahtarla imzalanmış olabilir ` +
        `(güvenilen anahtar: ${fingerprint(publicPem)}).`,
    );
  }
  let m: Manifest;
  try {
    m = JSON.parse(bytes.toString('utf8')) as Manifest;
  } catch {
    throw new PackageError('MANIFEST.json okunamadı.');
  }
  if (m.bicim !== 1 || typeof m.surum !== 'string' || !isValidVersion(m.surum) || typeof m.dosyalar !== 'object' || m.dosyalar === null) {
    throw new PackageError('MANIFEST.json biçimi tanınmadı (daha yeni bir paket biçimi olabilir).');
  }
  for (const [rel, f] of Object.entries(m.dosyalar)) {
    if (!isSafeRelPath(rel) || typeof f?.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256) || !Number.isSafeInteger(f.boyut)) {
      throw new PackageError(`MANIFEST.json geçersiz kayıt içeriyor: ${rel}`);
    }
  }
  return m;
}

/** Klasördeki imzalı manifesti okur ve imzasını doğrular. */
export function readSignedManifest(dir: string, publicPem: string): { manifest: Manifest; bytes: Buffer; signature: string } {
  const mf = path.join(dir, MANIFEST);
  const sf = path.join(dir, SIGNATURE);
  if (!existsSync(mf) || !existsSync(sf)) throw new PackageError(`${dir} bir kurulum paketi değil (MANIFEST.json / MANIFEST.sig yok).`);
  const bytes = readFileSync(mf);
  const signature = readFileSync(sf, 'utf8');
  return { manifest: parseSignedManifest(bytes, signature, publicPem), bytes, signature };
}

export interface VerifyResult {
  missing: string[];
  changed: string[];
  ok: boolean;
}

/** Klasördeki dosyaları manifestle karşılaştırır (boyut + SHA-256). */
export async function verifyFiles(
  dir: string,
  m: Manifest,
  onProgress?: (done: number, total: number) => void,
): Promise<VerifyResult> {
  const missing: string[] = [];
  const changed: string[] = [];
  const entries = Object.entries(m.dosyalar);
  let done = 0;
  await pool(entries, 8, async ([rel, f]) => {
    const abs = path.join(dir, ...rel.split('/'));
    try {
      const st = statSync(abs);
      if (!st.isFile()) missing.push(rel);
      else if (st.size !== f.boyut || (await sha256File(abs)) !== f.sha256) changed.push(rel);
    } catch {
      missing.push(rel);
    }
    onProgress?.(++done, entries.length);
  });
  missing.sort();
  changed.sort();
  return { missing, changed, ok: !missing.length && !changed.length };
}

export function totalSize(m: Manifest): number {
  return Object.values(m.dosyalar).reduce((s, f) => s + f.boyut, 0);
}
