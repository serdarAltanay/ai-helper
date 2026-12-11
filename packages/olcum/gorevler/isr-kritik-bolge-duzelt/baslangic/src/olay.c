#include "olay.h"

#include "kritik.h"

static struct {
    uint8_t veri[OLAY_KAPASITE];
    uint8_t yaz;
    uint8_t oku;
    uint8_t adet;
} kuyruk;

void olay_sifirla(void)
{
    kritik_gir();
    kuyruk.yaz = 0u;
    kuyruk.oku = 0u;
    kuyruk.adet = 0u;
    kritik_cik();
}

int olay_gonder(uint8_t olay)
{
    /* Kritik bölgeleri kısa tutuyoruz: yalnızca indeks okuma ve güncelleme korunuyor. */
    kritik_gir();
    uint8_t adet = kuyruk.adet;
    uint8_t yaz = kuyruk.yaz;
    kritik_cik();

    if (adet >= OLAY_KAPASITE) {
        return -1;
    }
    kuyruk.veri[yaz] = olay;

    kritik_gir();
    kuyruk.yaz = (uint8_t)((yaz + 1u) % OLAY_KAPASITE);
    kuyruk.adet = (uint8_t)(adet + 1u);
    kritik_cik();
    return 0;
}

int olay_al(uint8_t *olay)
{
    kritik_gir();
    uint8_t adet = kuyruk.adet;
    kritik_cik();

    if (adet == 0u) {
        return 0;
    }
    /* oku indeksini yalnızca ana bağlam değiştirir, korumaya gerek yok */
    *olay = kuyruk.veri[kuyruk.oku];
    kuyruk.oku = (uint8_t)((kuyruk.oku + 1u) % OLAY_KAPASITE);

    kritik_gir();
    kuyruk.adet = (uint8_t)(adet - 1u);
    kritik_cik();
    return 1;
}

uint8_t olay_sayisi(void)
{
    kritik_gir();
    uint8_t adet = kuyruk.adet;
    kritik_cik();
    return adet;
}
