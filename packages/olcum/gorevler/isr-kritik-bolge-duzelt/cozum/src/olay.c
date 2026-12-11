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
    int sonuc = -1;
    kritik_gir();
    if (kuyruk.adet < OLAY_KAPASITE) {
        kuyruk.veri[kuyruk.yaz] = olay;
        kuyruk.yaz = (uint8_t)((kuyruk.yaz + 1u) % OLAY_KAPASITE);
        kuyruk.adet++;
        sonuc = 0;
    }
    kritik_cik();
    return sonuc;
}

int olay_al(uint8_t *olay)
{
    int sonuc = 0;
    kritik_gir();
    if (kuyruk.adet != 0u) {
        *olay = kuyruk.veri[kuyruk.oku];
        kuyruk.oku = (uint8_t)((kuyruk.oku + 1u) % OLAY_KAPASITE);
        kuyruk.adet--;
        sonuc = 1;
    }
    kritik_cik();
    return sonuc;
}

uint8_t olay_sayisi(void)
{
    kritik_gir();
    uint8_t adet = kuyruk.adet;
    kritik_cik();
    return adet;
}
