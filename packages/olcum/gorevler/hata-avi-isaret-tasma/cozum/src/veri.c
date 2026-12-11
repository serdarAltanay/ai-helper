#include "veri.h"

int16_t be16_oku(const uint8_t *p)
{
    const uint16_t u = (uint16_t)(((uint16_t)p[0] << 8) | (uint16_t)p[1]);
    return (int16_t)((int32_t)u - ((u & 0x8000u) ? 0x10000 : 0));
}

int32_t be24_oku(const uint8_t *p)
{
    const uint32_t u = ((uint32_t)p[0] << 16) | ((uint32_t)p[1] << 8) | (uint32_t)p[2];
    return (int32_t)u - ((u & 0x800000u) ? 0x1000000 : 0);
}

uint32_t be32_oku(const uint8_t *p)
{
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | (uint32_t)p[3];
}

int32_t ortalama16(const int16_t *d, size_t n)
{
    int64_t toplam = 0;
    int64_t adet;
    if (n == 0) {
        return 0;
    }
    for (size_t i = 0; i < n; ++i) {
        toplam += d[i];
    }
    adet = (int64_t)n;
    if (toplam >= 0) {
        return (int32_t)((toplam + adet / 2) / adet);
    }
    return (int32_t)(-((-toplam + adet / 2) / adet));
}

static int32_t doyur32(int64_t v)
{
    if (v > INT32_MAX) {
        return INT32_MAX;
    }
    if (v < INT32_MIN) {
        return INT32_MIN;
    }
    return (int32_t)v;
}

int32_t olcekle(int32_t ham, int32_t pay, int32_t payda)
{
    if (payda == 0) {
        return 0;
    }
    return doyur32(((int64_t)ham * (int64_t)pay) / (int64_t)payda);
}

uint32_t bit_ayarla(uint32_t r, unsigned bit)
{
    if (bit >= 32u) {
        return r;
    }
    return r | (UINT32_C(1) << bit);
}

size_t en_buyuk_sicrama(const int16_t *d, size_t n)
{
    size_t en = 0;
    int32_t en_fark = -1;
    if (n < 2u) {
        return 0;
    }
    for (size_t i = 1; i < n; ++i) {
        int32_t f = (int32_t)d[i] - (int32_t)d[i - 1];
        if (f < 0) {
            f = -f;
        }
        if (f > en_fark) {
            en_fark = f;
            en = i;
        }
    }
    return en;
}

int32_t fark_mutlak(int32_t a, int32_t b)
{
    int64_t f = (int64_t)a - (int64_t)b;
    if (f < 0) {
        f = -f;
    }
    return doyur32(f);
}
