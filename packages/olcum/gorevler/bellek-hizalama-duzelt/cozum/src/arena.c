#include "arena.h"

#include <string.h>

static int ikinin_kuvveti(size_t h)
{
    return (h != 0u) && ((h & (h - 1u)) == 0u);
}

/*
 * Doluluk konumundan sonra mutlak adresi h'nin katı olan ilk konumun ofsetini bulur.
 * Dolgu kalan alana sığmıyorsa 0 döner.
 */
static int hizali_ofset(const arena_t *a, size_t h, size_t *ofs)
{
    uintptr_t adres = (uintptr_t)a->taban + (uintptr_t)a->kullanilan;
    size_t dolgu = (size_t)((h - (adres & (h - 1u))) & (h - 1u));

    if (dolgu > (a->kapasite - a->kullanilan)) {
        return 0;
    }
    *ofs = a->kullanilan + dolgu;
    return 1;
}

void arena_baslat(arena_t *a, void *bellek, size_t boyut)
{
    a->taban = (unsigned char *)bellek;
    a->kapasite = (bellek != NULL) ? boyut : 0u;
    a->kullanilan = 0u;
    a->son = NULL;
}

void *arena_al(arena_t *a, size_t boyut, size_t hizalama)
{
    size_t ofs;

    if ((boyut == 0u) || !ikinin_kuvveti(hizalama)) {
        return NULL;
    }
    if (!hizali_ofset(a, hizalama, &ofs)) {
        return NULL;
    }
    if (boyut > (a->kapasite - ofs)) {
        return NULL;
    }
    a->kullanilan = ofs + boyut;
    a->son = a->taban + ofs;
    return a->son;
}

void *arena_dizi_al(arena_t *a, size_t adet, size_t boyut, size_t hizalama)
{
    if ((boyut != 0u) && (adet > (SIZE_MAX / boyut))) {
        return NULL;
    }
    return arena_al(a, adet * boyut, hizalama);
}

arena_isaret_t arena_isaret(const arena_t *a)
{
    return a->kullanilan;
}

void arena_geri_al(arena_t *a, arena_isaret_t isaret)
{
    if (isaret > a->kullanilan) {
        return;
    }
    a->kullanilan = isaret;
    a->son = NULL;
}

void *arena_yeniden_boyutla(arena_t *a, void *p, size_t eski_boyut, size_t yeni_boyut, size_t hizalama)
{
    void *yeni;

    if (p == NULL) {
        return arena_al(a, yeni_boyut, hizalama);
    }
    if ((yeni_boyut == 0u) || !ikinin_kuvveti(hizalama)) {
        return NULL;
    }
    if ((p == a->son) && (((uintptr_t)p & (hizalama - 1u)) == 0u)) {
        size_t ofs = (size_t)((unsigned char *)p - a->taban);
        if (yeni_boyut > (a->kapasite - ofs)) {
            return NULL;
        }
        a->kullanilan = ofs + yeni_boyut;
        return p;
    }
    yeni = arena_al(a, yeni_boyut, hizalama);
    if (yeni != NULL) {
        memcpy(yeni, p, (eski_boyut < yeni_boyut) ? eski_boyut : yeni_boyut);
    }
    return yeni;
}

size_t arena_bos(const arena_t *a)
{
    return a->kapasite - a->kullanilan;
}

void arena_sifirla(arena_t *a)
{
    a->kullanilan = 0u;
    a->son = NULL;
}
