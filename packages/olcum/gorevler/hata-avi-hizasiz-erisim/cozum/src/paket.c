#include "paket.h"

#include <string.h>

static uint16_t le16(const uint8_t *p)
{
    return (uint16_t)((uint16_t)p[0] | (uint16_t)((uint16_t)p[1] << 8));
}

static uint32_t le32(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

int paket_baslik_oku(const uint8_t *tampon, size_t boyut, paket_baslik_t *b)
{
    if (boyut < 8u) {
        return -1;
    }
    b->tip = le16(tampon);
    b->uzunluk = le16(tampon + 2);
    b->zaman = le32(tampon + 4);
    return 0;
}

size_t paket_ayikla(const uint8_t *akis, size_t boyut, paket_t *paketler, size_t azami, size_t *adet)
{
    size_t ofs = 0;
    *adet = 0;
    while ((*adet < azami) && (boyut - ofs >= 8u)) {
        paket_baslik_t b;
        (void)paket_baslik_oku(akis + ofs, boyut - ofs, &b);
        if ((size_t)b.uzunluk > boyut - ofs - 8u) {
            break;
        }
        paketler[*adet].baslik = b;
        paketler[*adet].yuk = akis + ofs + 8u;
        ++*adet;
        ofs += 8u + (size_t)b.uzunluk;
    }
    return ofs;
}

uint32_t paket_toplam_kontrol(const uint8_t *veri, size_t n)
{
    uint32_t toplam = 0;
    size_t i;
    for (i = 0; i + 4u <= n; i += 4u) {
        toplam += le32(veri + i);
    }
    if (i < n) {
        uint8_t son[4] = {0, 0, 0, 0};
        memcpy(son, veri + i, n - i);
        toplam += le32(son);
    }
    return toplam;
}

float paket_float_oku(const uint8_t *p)
{
    const uint32_t u = le32(p);
    float f;
    memcpy(&f, &u, sizeof f);
    return f;
}
