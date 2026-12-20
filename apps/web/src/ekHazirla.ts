// Sohbete eklenen dosyaları yüklemeye hazırlar. Model sunucusu (llama.cpp) yalnızca PNG/JPEG/GIF/BMP okur; WebP, AVIF,
// SVG, ICO gibi biçimler ve çok büyük fotoğraflar tarayıcıda PNG/JPEG'e çevrilir ve küçültülür. Görsel modeli büyük
// görseli zaten küçültür; gereğinden büyük görsel yalnızca bağlamı (token) ve yükleme süresini artırır.

/** Görselin uzun kenarı en çok bu kadar piksel olur (datasheet sayfası okunaklı kalır, ~2000 token). */
export const GORSEL_UZUN_KENAR = 1600;
/** Bundan büyük dosya (bayt) çevrilmeden yüklenmez. */
const GORSEL_HAM_SINIR = 8 * 1024 * 1024;

const DOGRUDAN = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/bmp']);
const SAYDAM_OLABILIR = new Set(['image/png', 'image/gif', 'image/webp', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/avif']);
const GORSEL_UZANTI = /\.(png|jpe?g|gif|bmp|webp|avif|svg|ico|heic|heif|tiff?|jfif)$/i;
const TARAYICI_ACAMAZ = /\.(heic|heif|tiff?)$/i;

export interface HazirEk {
  veri: Blob;
  ad: string;
  /** Kullanıcıya gösterilecek not (ör. "WebP → PNG'ye çevrildi, 4032×3024 → 1600×1200"). */
  not: string | null;
}

export function gorselMi(f: File): boolean {
  return f.type.startsWith('image/') || GORSEL_UZANTI.test(f.name);
}

function yukle(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('çözülemedi'));
    img.src = url;
  });
}

function blobaCevir(c: HTMLCanvasElement, tur: string, kalite?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Görsel kodlanamadı.'))), tur, kalite));
}

function adiDegistir(ad: string, uzanti: string): string {
  const nokta = ad.lastIndexOf('.');
  return `${nokta > 0 ? ad.slice(0, nokta) : ad || 'gorsel'}.${uzanti}`;
}

/**
 * Görseli gerekirse çevirir/küçültür. Belge dosyaları olduğu gibi döner (sunucu metnini çıkarır).
 * Tarayıcının açamadığı biçimlerde (HEIC/TIFF) anlaşılır bir hata fırlatır.
 */
export async function ekHazirla(f: File): Promise<HazirEk> {
  if (!gorselMi(f)) return { veri: f, ad: f.name, not: null };
  const tur = f.type || (/\.svg$/i.test(f.name) ? 'image/svg+xml' : '');
  const url = URL.createObjectURL(f);
  try {
    let img: HTMLImageElement;
    try {
      img = await yukle(url);
    } catch {
      throw new Error(
        TARAYICI_ACAMAZ.test(f.name)
          ? `${f.name}: HEIC/TIFF görselleri tarayıcıda açılamıyor. Görseli PNG ya da JPEG olarak kaydedip yeniden ekleyin.`
          : `${f.name}: görsel açılamadı (dosya bozuk ya da biçim desteklenmiyor).`,
      );
    }
    // Boyutsuz SVG'de doğal boyut 0 olabilir
    let w = img.naturalWidth || 1024;
    let h = img.naturalHeight || 1024;
    const buyuk = Math.max(w, h) > GORSEL_UZUN_KENAR;
    if (DOGRUDAN.has(tur) && !buyuk && f.size <= GORSEL_HAM_SINIR) return { veri: f, ad: f.name, not: null };

    const once = `${w}×${h}`;
    if (buyuk) {
      const k = GORSEL_UZUN_KENAR / Math.max(w, h);
      w = Math.max(1, Math.round(w * k));
      h = Math.max(1, Math.round(h * k));
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Tarayıcı görseli işleyemedi (canvas yok).');
    const png = SAYDAM_OLABILIR.has(tur);
    if (!png) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    let veri = await blobaCevir(c, png ? 'image/png' : 'image/jpeg', 0.9);
    let uzanti = png ? 'png' : 'jpg';
    // Saydam olabilir diye PNG seçilen büyük fotoğraf (ör. WebP fotoğraf) çok büyük çıkarsa JPEG'e düş
    if (png && veri.size > GORSEL_HAM_SINIR) {
      const j = document.createElement('canvas');
      j.width = w;
      j.height = h;
      const jc = j.getContext('2d')!;
      jc.fillStyle = '#ffffff';
      jc.fillRect(0, 0, w, h);
      jc.drawImage(c, 0, 0);
      veri = await blobaCevir(j, 'image/jpeg', 0.9);
      uzanti = 'jpg';
    }
    const bicim = (tur.split('/')[1] ?? 'görsel').replace('svg+xml', 'svg').replace('x-icon', 'ico').replace('vnd.microsoft.icon', 'ico').toUpperCase();
    const notlar: string[] = [];
    if (!DOGRUDAN.has(tur)) notlar.push(`${bicim} → ${uzanti.toUpperCase()}`);
    if (buyuk) notlar.push(`${once} → ${w}×${h}`);
    return { veri, ad: adiDegistir(f.name, uzanti), not: notlar.length ? notlar.join(', ') : 'yeniden kodlandı' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
