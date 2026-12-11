#include "olaycu.h"

#include <stddef.h>

void olaycu_baslat(void) {}

gorev_no_t gorev_olustur(uint8_t oncelik, isleyici_t isleyici, void *baglam, olay_t *kuyruk, uint8_t kuyruk_boyu)
{
    (void)oncelik;
    (void)isleyici;
    (void)baglam;
    (void)kuyruk;
    (void)kuyruk_boyu;
    return -1;
}

uint8_t gorev_bekleyen(gorev_no_t g)
{
    (void)g;
    return 0;
}

uint32_t gorev_kayip(gorev_no_t g)
{
    (void)g;
    return 0;
}

int olay_gonder(gorev_no_t hedef, uint16_t sinyal, uint32_t veri)
{
    (void)hedef;
    (void)sinyal;
    (void)veri;
    return -2;
}

int olay_one_gonder(gorev_no_t hedef, uint16_t sinyal, uint32_t veri)
{
    (void)hedef;
    (void)sinyal;
    (void)veri;
    return -2;
}

int abone_ol(gorev_no_t g, uint16_t sinyal)
{
    (void)g;
    (void)sinyal;
    return -1;
}

int abonelik_birak(gorev_no_t g, uint16_t sinyal)
{
    (void)g;
    (void)sinyal;
    return -1;
}

int olay_yayinla(uint16_t sinyal, uint32_t veri)
{
    (void)sinyal;
    (void)veri;
    return -1;
}

zaman_no_t zaman_olayi_kur(gorev_no_t hedef, uint16_t sinyal, uint32_t ilk_tik, uint32_t periyot_tik)
{
    (void)hedef;
    (void)sinyal;
    (void)ilk_tik;
    (void)periyot_tik;
    return -1;
}

int zaman_olayi_iptal(zaman_no_t z)
{
    (void)z;
    return -1;
}

void olaycu_tik(void) {}

uint32_t olaycu_zaman(void) { return 0; }

int gorev_erteleme_ayarla(gorev_no_t g, olay_t *depo, uint8_t boyu)
{
    (void)g;
    (void)depo;
    (void)boyu;
    return -1;
}

int olay_ertele(gorev_no_t g, const olay_t *o)
{
    (void)g;
    (void)o;
    return -1;
}

bool olay_geri_cagir(gorev_no_t g)
{
    (void)g;
    return false;
}

bool olaycu_bir_adim(void) { return false; }

uint32_t olaycu_calistir(uint32_t azami_adim, void (*bosta)(void))
{
    (void)azami_adim;
    (void)bosta;
    return 0;
}
