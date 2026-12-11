#include "aralik.h"

#include <stdlib.h>

static int karsilastir(const void *x, const void *y)
{
    const aralik_t *a = (const aralik_t *)x;
    const aralik_t *b = (const aralik_t *)y;
    if (a->bas != b->bas) {
        return a->bas < b->bas ? -1 : 1;
    }
    if (a->son != b->son) {
        return a->son < b->son ? -1 : 1;
    }
    return 0;
}

ptrdiff_t aralik_birlestir(aralik_t *a, size_t n)
{
    for (size_t i = 0; i < n; ++i) {
        if (a[i].bas > a[i].son) {
            return -1;
        }
    }
    if (n == 0u) {
        return 0;
    }
    qsort(a, n, sizeof a[0], karsilastir);
    size_t yaz = 0;
    for (size_t i = 1; i < n; ++i) {
        aralik_t *const son = &a[yaz];
        /* son->son + 1 taşabilir: 0xFFFFFFFF'e ulaşan aralık her şeyi yutar. */
        if (son->son == UINT32_MAX || a[i].bas <= son->son + 1u) {
            if (a[i].son > son->son) {
                son->son = a[i].son;
            }
        } else {
            a[++yaz] = a[i];
        }
    }
    return (ptrdiff_t)(yaz + 1u);
}

bool aralik_iceriyor(const aralik_t *kume, size_t n, uint32_t adres)
{
    size_t alt = 0;
    size_t ust = n; /* [alt, ust) içinde bas <= adres olan son aralığı ara */
    while (alt < ust) {
        const size_t orta = alt + (ust - alt) / 2u;
        if (kume[orta].bas <= adres) {
            alt = orta + 1u;
        } else {
            ust = orta;
        }
    }
    return alt > 0u && adres <= kume[alt - 1u].son;
}
