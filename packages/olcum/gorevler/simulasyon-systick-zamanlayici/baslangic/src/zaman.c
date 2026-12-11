#include "zaman.h"

#include <stddef.h>

void zaman_baslat(uint32_t ilk_tik)
{
    (void)ilk_tik;
}

uint32_t zaman_simdi(void)
{
    return 0u;
}

void zaman_bekle(uint32_t ms)
{
    (void)ms;
}

int zaman_kur(zamanlayici_t *z, uint32_t ilk_ms, uint32_t periyot_ms, zaman_geri_t fn, void *baglam)
{
    (void)z;
    (void)ilk_ms;
    (void)periyot_ms;
    (void)fn;
    (void)baglam;
    return -1;
}

void zaman_iptal(zamanlayici_t *z)
{
    (void)z;
}

bool zaman_kurulu(const zamanlayici_t *z)
{
    (void)z;
    return false;
}
