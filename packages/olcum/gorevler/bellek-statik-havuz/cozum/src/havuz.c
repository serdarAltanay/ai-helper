#include "havuz.h"

#include <string.h>

int havuz_baslat(havuz_t *h, void *bellek, size_t bellek_boyut, size_t blok_boyut)
{
    if (h == NULL || bellek == NULL || blok_boyut == 0u) {
        return -1;
    }
    size_t bb = blok_boyut < sizeof(void *) ? sizeof(void *) : blok_boyut;
    if (bb > SIZE_MAX - (HAVUZ_HIZALAMA - 1u)) {
        return -1;
    }
    bb = (bb + HAVUZ_HIZALAMA - 1u) & ~(size_t)(HAVUZ_HIZALAMA - 1u);
    const uintptr_t adres = (uintptr_t)bellek;
    const uintptr_t hizali = (adres + HAVUZ_HIZALAMA - 1u) & ~(uintptr_t)(HAVUZ_HIZALAMA - 1u);
    const size_t kayma = (size_t)(hizali - adres);
    if (kayma >= bellek_boyut) {
        return -1;
    }
    size_t adet = (bellek_boyut - kayma) / bb;
    if (adet > HAVUZ_AZAMI_BLOK) {
        adet = HAVUZ_AZAMI_BLOK;
    }
    if (adet == 0u) {
        return -1;
    }
    h->ilk = (uint8_t *)bellek + kayma;
    h->blok_boyutu = bb;
    h->blok_sayisi = adet;
    h->bos_sayisi = adet;
    memset(h->dolu, 0, sizeof h->dolu);
    /* serbest liste: her boş blok bir sonrakinin adresini tutar */
    for (size_t i = 0; i < adet; i++) {
        void *sonraki = (i + 1u < adet) ? (void *)(h->ilk + (i + 1u) * bb) : NULL;
        memcpy(h->ilk + i * bb, &sonraki, sizeof sonraki);
    }
    h->serbest = h->ilk;
    return 0;
}

void *havuz_al(havuz_t *h)
{
    if (h == NULL || h->serbest == NULL) {
        return NULL;
    }
    uint8_t *p = (uint8_t *)h->serbest;
    void *sonraki;
    memcpy(&sonraki, p, sizeof sonraki);
    h->serbest = sonraki;
    const size_t i = (size_t)(p - h->ilk) / h->blok_boyutu;
    h->dolu[i / 32u] |= (uint32_t)1u << (i % 32u);
    h->bos_sayisi--;
    return p;
}

int havuz_birak(havuz_t *h, void *p)
{
    if (h == NULL || p == NULL) {
        return -1;
    }
    const uintptr_t a = (uintptr_t)p;
    const uintptr_t bas = (uintptr_t)h->ilk;
    if (a < bas) {
        return -1;
    }
    const size_t fark = (size_t)(a - bas);
    if (fark % h->blok_boyutu != 0u) {
        return -1;
    }
    const size_t i = fark / h->blok_boyutu;
    if (i >= h->blok_sayisi) {
        return -1;
    }
    const uint32_t bit = (uint32_t)1u << (i % 32u);
    if ((h->dolu[i / 32u] & bit) == 0u) {
        return -2;
    }
    h->dolu[i / 32u] &= ~bit;
    memcpy(p, &h->serbest, sizeof h->serbest);
    h->serbest = p;
    h->bos_sayisi++;
    return 0;
}

size_t havuz_bos_blok(const havuz_t *h) { return h->bos_sayisi; }
size_t havuz_toplam_blok(const havuz_t *h) { return h->blok_sayisi; }
size_t havuz_blok_boyutu(const havuz_t *h) { return h->blok_boyutu; }
