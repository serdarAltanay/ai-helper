#include "paket.h"

#include <string.h>

int paket_baslik_oku(const uint8_t *tampon, size_t boyut, paket_baslik_t *b)
{
    if (boyut < 8u) {
        return -1;
    }
    const paket_baslik_t *h = (const paket_baslik_t *)tampon;
    b->tip = h->tip;
    b->uzunluk = h->uzunluk;
    b->zaman = h->zaman;
    return 0;
}

size_t paket_ayikla(const uint8_t *akis, size_t boyut, paket_t *paketler, size_t azami, size_t *adet)
{
    size_t ofs = 0;
    *adet = 0;
    while (ofs + 8u < boyut) {
        paket_baslik_t b;
        (void)paket_baslik_oku(akis + ofs, boyut - ofs, &b);
        if (ofs + 8u + b.uzunluk > boyut) {
            break;
        }
        if (*adet > azami) {
            break;
        }
        paketler[*adet].baslik = b;
        paketler[*adet].yuk = akis + ofs + 8u;
        ++*adet;
        ofs += 8u + b.uzunluk;
    }
    return ofs;
}

uint32_t paket_toplam_kontrol(const uint8_t *veri, size_t n)
{
    uint32_t toplam = 0;
    size_t i;
    for (i = 0; i + 4u <= n; i += 4u) {
        toplam += *(const uint32_t *)(veri + i);
    }
    if (i < n) {
        uint32_t son = 0;
        memcpy(&son, veri + i, n - i);
        toplam += son;
    }
    return toplam;
}

float paket_float_oku(const uint8_t *p)
{
    return *(const float *)p;
}
