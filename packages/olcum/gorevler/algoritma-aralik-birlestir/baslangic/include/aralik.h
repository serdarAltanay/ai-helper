#ifndef ARALIK_H
#define ARALIK_H

/*
 * Adres aralığı kümeleri (ör. flash'ta silinecek bölgeler, MPU bölgeleri, kirli önbellek satırları).
 *
 * Bir aralık iki ucu da dahil [bas, son] biçimindedir ve 32 bit adres uzayının tamamını kapsayabilir
 * ([0, 0xFFFFFFFF]). Geçerli bir aralıkta bas <= son'dur.
 */

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint32_t bas;
    uint32_t son;
} aralik_t;

/*
 * a[0..n) aralıklarını yerinde normalleştirir: çakışan ya da bitişik (birinin son + 1'i diğerinin bas'ı)
 * aralıklar birleştirilir, sonuç a'nın başına bas'a göre artan sırada yazılır ve sonuç aralık sayısı
 * döner. Sonuçta hiçbir iki aralık çakışmaz ya da bitişik olmaz. n = 0 ise 0 döner.
 * Geçersiz bir aralık (bas > son) varsa diziye dokunmadan -1 döner.
 * n bir milyona kadar olabilir: O(n log n) zaman, O(1) ek bellek (dinamik bellek kullanma).
 */
ptrdiff_t aralik_birlestir(aralik_t *a, size_t n);

/*
 * kume[0..n), aralik_birlestir'in ürettiği biçimde (artan, ayrık, bitişik olmayan) bir kümedir.
 * adres kümedeki bir aralığın içindeyse true döner. O(log n).
 */
bool aralik_iceriyor(const aralik_t *kume, size_t n, uint32_t adres);

#endif
