/* fir.h - Q15 katsayılı, dairesel tamponlu FIR süzgeç. */
#ifndef FIR_H
#define FIR_H

#include <stddef.h>
#include <stdint.h>

typedef struct {
    const int16_t *h;   /* n adet Q15 katsayı: h[0] en yeni örneğe uygulanır */
    int16_t *gecmis;    /* çağıranın sağladığı n elemanlık durum tamponu */
    uint16_t n;
    uint16_t indeks;
} fir_q15_t;

/* Durumu sıfırlar. n == 0 ya da işaretçilerden biri NULL ise -1, değilse 0. */
int fir_q15_baslat(fir_q15_t *f, const int16_t *h, int16_t *durum, uint16_t n);

/* Bir örnek işler: y = Σ h[k]·x[i-k] (k = 0..n-1), sonuç Q15'e en yakına yuvarlanır (yarıda yukarı)
 * ve int16 aralığına doyurulur. */
int16_t fir_q15_isle(fir_q15_t *f, int16_t x);

/* adet örneği sırayla işler; giris == cikis (yerinde işleme) desteklenir. */
void fir_q15_blok(fir_q15_t *f, const int16_t *giris, int16_t *cikis, size_t adet);

#endif
