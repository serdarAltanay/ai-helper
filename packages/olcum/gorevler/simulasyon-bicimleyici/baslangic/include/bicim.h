#ifndef BICIM_H
#define BICIM_H

/*
 * C kütüphanesi olmayan ortam (Cortex-M4, -ffreestanding -nostdlib) için küçük biçimleyici.
 *
 * Biçim belirteci: %[bayraklar][genişlik][uzunluk]dönüşüm
 *   bayraklar : '-' sola yasla, '0' sıfırla doldur (yalnız d i u x X p'de; '-' varsa yok sayılır).
 *               Sıfır doldurmada eksi işareti dolgunun önüne gelir: "%05d", -42 → "-0042".
 *   genişlik  : ondalık sayı ya da '*' (int bağımsız değişkenden; negatifse '-' bayrağı + mutlak değer).
 *               Genişlik en az uzunluktur, metin kesilmez.
 *   uzunluk   : 'l' (long, 32 bit) ya da 'll' (long long, 64 bit); d i u x X ile.
 *   dönüşüm   : d i (işaretli onluk), u (işaretsiz onluk), x X (onaltılık, küçük/büyük harf, önek yok),
 *               c (karakter), s (metin; NULL ise "(null)"), p (işaretçi: "0x" + 8 küçük onaltılık rakam),
 *               % (yüzde işareti).
 * Hassasiyet ('.') desteklenmez. Tanınmayan bir dönüşüm karakteri, '%' ile birlikte aynen yazılır
 * ("%q" → "%q"); biçimin sonunda yalnız kalan '%' aynen yazılır.
 *
 * Dönüş: hedef sınırsız olsaydı yazılacak karakter sayısı (NUL hariç). boyut > 0 ise hedefe en fazla
 * boyut - 1 karakter ve NUL yazılır; boyut == 0 ise hedefe hiç dokunulmaz (hedef NULL olabilir).
 */

#include <stdarg.h>
#include <stddef.h>

int bicimle(char *hedef, size_t boyut, const char *bicim, ...);
int vbicimle(char *hedef, size_t boyut, const char *bicim, va_list ap);

#endif
