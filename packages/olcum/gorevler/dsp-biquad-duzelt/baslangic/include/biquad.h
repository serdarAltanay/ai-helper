/* biquad.h - Q14 katsayılı, doğrudan biçim I (DF-I) ikinci derece süzgeç (biquad) ve kaskadı.
 * Katsayılar a0 = 1 olacak şekilde normalize edilmiştir; Q14'te 1.0 = 16384 (|katsayı| < 2).
 *   y[n] = (b0·x[n] + b1·x[n-1] + b2·x[n-2] − a1·y[n-1] − a2·y[n-2]) / 2^14
 * Bölme en yakın tamsayıya yuvarlanır (tam yarıda yukarı), sonuç int16 aralığına doyurulur ve
 * geri besleme durumu (y[n-1]) bu doyurulmuş çıktıyla güncellenir. Toplam tam duyarlıkla hesaplanır. */
#ifndef BIQUAD_H
#define BIQUAD_H

#include <stddef.h>
#include <stdint.h>

typedef struct {
    int16_t b0, b1, b2, a1, a2;
    int16_t x1, x2, y1, y2;
} biquad_t;

/* katsayi = {b0, b1, b2, a1, a2}; durum sıfırlanır. */
void biquad_baslat(biquad_t *b, const int16_t katsayi[5]);
int16_t biquad_isle(biquad_t *b, int16_t x);
void biquad_blok(biquad_t *b, const int16_t *giris, int16_t *cikis, size_t n);

typedef struct {
    biquad_t *katlar;
    uint8_t adet;
} biquad_kaskad_t;

/* Kat i'nin çıktısı kat i+1'in girdisidir; son katın çıktısı döner. */
int16_t biquad_kaskad_isle(biquad_kaskad_t *k, int16_t x);

#endif
