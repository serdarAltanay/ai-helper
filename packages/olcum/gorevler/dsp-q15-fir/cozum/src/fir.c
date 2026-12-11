#include "fir.h"

int fir_q15_baslat(fir_q15_t *f, const int16_t *h, int16_t *durum, uint16_t n)
{
    if (f == NULL || h == NULL || durum == NULL || n == 0u) {
        return -1;
    }
    f->h = h;
    f->gecmis = durum;
    f->n = n;
    f->indeks = 0u;
    for (uint16_t i = 0; i < n; i++) {
        durum[i] = 0;
    }
    return 0;
}

int16_t fir_q15_isle(fir_q15_t *f, int16_t x)
{
    f->gecmis[f->indeks] = x;
    int64_t acc = 0;
    uint16_t j = f->indeks;
    for (uint16_t k = 0; k < f->n; k++) {
        acc += (int32_t)f->h[k] * f->gecmis[j];
        j = (j == 0u) ? (uint16_t)(f->n - 1u) : (uint16_t)(j - 1u);
    }
    f->indeks = (uint16_t)((f->indeks + 1u) % f->n);
    acc = (acc + (1 << 14)) >> 15;
    if (acc > INT16_MAX) {
        return INT16_MAX;
    }
    if (acc < INT16_MIN) {
        return INT16_MIN;
    }
    return (int16_t)acc;
}

void fir_q15_blok(fir_q15_t *f, const int16_t *giris, int16_t *cikis, size_t adet)
{
    for (size_t i = 0; i < adet; i++) {
        cikis[i] = fir_q15_isle(f, giris[i]);
    }
}
