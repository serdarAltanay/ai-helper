#include "havuz.h"

int havuz_baslat(havuz_t *h, void *bellek, size_t bellek_boyut, size_t blok_boyut)
{
    (void)h;
    (void)bellek;
    (void)bellek_boyut;
    (void)blok_boyut;
    return -1; /* TODO */
}

void *havuz_al(havuz_t *h)
{
    (void)h;
    return NULL; /* TODO */
}

int havuz_birak(havuz_t *h, void *p)
{
    (void)h;
    (void)p;
    return -1; /* TODO */
}

size_t havuz_bos_blok(const havuz_t *h) { (void)h; return 0; /* TODO */ }
size_t havuz_toplam_blok(const havuz_t *h) { (void)h; return 0; /* TODO */ }
size_t havuz_blok_boyutu(const havuz_t *h) { (void)h; return 0; /* TODO */ }
