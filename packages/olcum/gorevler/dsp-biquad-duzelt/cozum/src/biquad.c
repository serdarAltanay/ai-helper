#include "biquad.h"

void biquad_baslat(biquad_t *b, const int16_t katsayi[5])
{
    b->b0 = katsayi[0];
    b->b1 = katsayi[1];
    b->b2 = katsayi[2];
    b->a1 = katsayi[3];
    b->a2 = katsayi[4];
    b->x1 = 0;
    b->x2 = 0;
    b->y1 = 0;
    b->y2 = 0;
}

int16_t biquad_isle(biquad_t *b, int16_t x)
{
    int64_t acc = (int64_t)b->b0 * x + (int64_t)b->b1 * b->x1 + (int64_t)b->b2 * b->x2 -
                  (int64_t)b->a1 * b->y1 - (int64_t)b->a2 * b->y2;
    acc = (acc + (1 << 13)) >> 14;
    int16_t y;
    if (acc > INT16_MAX) {
        y = INT16_MAX;
    } else if (acc < INT16_MIN) {
        y = INT16_MIN;
    } else {
        y = (int16_t)acc;
    }

    b->x2 = b->x1;
    b->x1 = x;
    b->y2 = b->y1;
    b->y1 = y;
    return y;
}

void biquad_blok(biquad_t *b, const int16_t *giris, int16_t *cikis, size_t n)
{
    for (size_t i = 0; i < n; i++) {
        cikis[i] = biquad_isle(b, giris[i]);
    }
}

int16_t biquad_kaskad_isle(biquad_kaskad_t *k, int16_t x)
{
    int16_t y = x;
    for (uint8_t i = 0; i < k->adet; i++) {
        y = biquad_isle(&k->katlar[i], y);
    }
    return y;
}
