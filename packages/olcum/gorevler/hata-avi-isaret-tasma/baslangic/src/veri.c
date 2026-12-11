#include "veri.h"

#include <stdlib.h>

int16_t be16_oku(const uint8_t *p)
{
    return (int16_t)((p[0] << 8) | p[1]);
}

int32_t be24_oku(const uint8_t *p)
{
    return (p[0] << 16) | (p[1] << 8) | p[2];
}

uint32_t be32_oku(const uint8_t *p)
{
    return (p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3];
}

int32_t ortalama16(const int16_t *d, size_t n)
{
    int32_t toplam = 0;
    for (size_t i = 0; i < n; ++i) {
        toplam += d[i];
    }
    if (n == 0) {
        return 0;
    }
    return (toplam + (int32_t)(n / 2)) / (int32_t)n;
}

int32_t olcekle(int32_t ham, int32_t pay, int32_t payda)
{
    return ham * pay / payda;
}

uint32_t bit_ayarla(uint32_t r, unsigned bit)
{
    return r | (1 << bit);
}

size_t en_buyuk_sicrama(const int16_t *d, size_t n)
{
    size_t en = 0;
    int en_fark = -1;
    for (size_t i = 0; i < n - 1; ++i) {
        int f = abs(d[i + 1] - d[i]);
        if (f > en_fark) {
            en_fark = f;
            en = i + 1;
        }
    }
    return en;
}

int32_t fark_mutlak(int32_t a, int32_t b)
{
    int32_t f = a - b;
    return (f < 0) ? -f : f;
}
