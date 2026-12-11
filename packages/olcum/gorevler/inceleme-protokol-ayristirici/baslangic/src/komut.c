#include <string.h>

#include "protokol.h"

static uint32_t le32_oku(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static void le32_yaz(uint8_t *p, uint32_t v)
{
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
    p[2] = (uint8_t)((v >> 16) & 0xFFu);
    p[3] = (uint8_t)(v >> 24);
}

static size_t durum_yaniti(uint8_t *yanit, uint8_t durum)
{
    yanit[0] = durum;
    return 1u;
}

static size_t param_yaz(cihaz_durum_t *d, const cerceve_t *c, uint8_t *yanit)
{
    tlv_t no;
    tlv_t deger;

    if ((tlv_bul(c->yuk, c->uz, TLV_PARAM_NO, &no) != 0) || (no.uz != 1u) ||
        (tlv_bul(c->yuk, c->uz, TLV_U32, &deger) != 0)) {
        return durum_yaniti(yanit, DURUM_BICIM);
    }
    if (no.deger[0] >= PARAM_SAYISI) {
        return durum_yaniti(yanit, DURUM_ARALIK);
    }
    d->param[no.deger[0]] = le32_oku(deger.deger);
    return durum_yaniti(yanit, DURUM_TAMAM);
}

static size_t param_oku(const cihaz_durum_t *d, const cerceve_t *c, uint8_t *yanit)
{
    tlv_t no;

    if ((tlv_bul(c->yuk, c->uz, TLV_PARAM_NO, &no) != 0) || (no.uz != 1u)) {
        return durum_yaniti(yanit, DURUM_BICIM);
    }
    if (no.deger[0] >= PARAM_SAYISI) {
        return durum_yaniti(yanit, DURUM_ARALIK);
    }
    yanit[0] = DURUM_TAMAM;
    yanit[1] = TLV_U32;
    yanit[2] = 4u;
    le32_yaz(&yanit[3], d->param[no.deger[0]]);
    return 7u;
}

static size_t flash_yaz(cihaz_durum_t *d, const cerceve_t *c, uint8_t *yanit)
{
    tlv_t adres;
    tlv_t veri;

    if ((tlv_bul(c->yuk, c->uz, TLV_ADRES, &adres) != 0) || (adres.uz != 4u) ||
        (tlv_bul(c->yuk, c->uz, TLV_VERI, &veri) != 0) || (veri.uz == 0u)) {
        return durum_yaniti(yanit, DURUM_BICIM);
    }
    const uint32_t a = le32_oku(adres.deger);
    if (a + veri.uz > FLASH_BOYUT) {
        return durum_yaniti(yanit, DURUM_ARALIK);
    }
    memcpy(&d->flash[a], veri.deger, veri.uz);
    return durum_yaniti(yanit, DURUM_TAMAM);
}

size_t komut_isle(cihaz_durum_t *d, const cerceve_t *c, uint8_t *yanit)
{
    switch (c->komut) {
    case KOMUT_PARAM_YAZ:
        return param_yaz(d, c, yanit);
    case KOMUT_PARAM_OKU:
        return param_oku(d, c, yanit);
    case KOMUT_FLASH_YAZ:
        return flash_yaz(d, c, yanit);
    default:
        return durum_yaniti(yanit, DURUM_KOMUT);
    }
}
