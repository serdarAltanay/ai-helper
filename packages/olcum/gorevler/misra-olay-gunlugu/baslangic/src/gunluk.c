#include <stdlib.h>
#include <string.h>

#include "gunluk.h"

#define SONRAKI(i) ((i + 1) % GUNLUK_KAPASITE)

typedef union {
    float f;
    uint32_t u;
} sayi_t;

static olay_t *kayitlar;
static uint32_t bas, adet;

static void le32_yaz(uint8_t *p, uint32_t v)
{
    *p++ = v;
    *p++ = v >> 8;
    *p++ = v >> 16;
    *p = v >> 24;
}

static uint32_t le32_oku(const uint8_t *p)
{
    return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24;
}

void gunluk_sifirla(void)
{
    if (kayitlar)
        free(kayitlar);
    kayitlar = 0;
    bas = adet = 0;
}

void gunluk_ekle(uint32_t zaman, seviye_t seviye, uint16_t kod, float deger, const char *mesaj)
{
    olay_t *o;

    if (!kayitlar) {
        kayitlar = (olay_t *)calloc(GUNLUK_KAPASITE, sizeof(olay_t));
        if (!kayitlar)
            return;
    }
    if (adet == GUNLUK_KAPASITE) {
        o = kayitlar + bas;
        bas = SONRAKI(bas);
    } else {
        o = kayitlar + (bas + adet) % GUNLUK_KAPASITE;
        adet++;
    }
    o->zaman = zaman;
    o->seviye = seviye > SEVIYE_HATA ? SEVIYE_HATA : seviye;
    o->kod = kod;
    o->deger = deger;
    memset(o->mesaj, 0, GUNLUK_MESAJ);
    if (mesaj)
        strncpy(o->mesaj, mesaj, GUNLUK_MESAJ - 1);
}

uint32_t gunluk_adet(void)
{
    return adet;
}

bool gunluk_al(uint32_t i, olay_t *cikti)
{
    if (i >= adet)
        return false;
    memcpy(cikti, &kayitlar[(bas + i) % GUNLUK_KAPASITE], sizeof *cikti);
    return true;
}

uint32_t gunluk_say(seviye_t en_az)
{
    uint32_t i, n = 0;

    for (i = 0; i < adet; i++)
        if (kayitlar[(bas + i) % GUNLUK_KAPASITE].seviye >= en_az)
            n++;
    return n;
}

bool gunluk_seri(uint32_t i, uint8_t cikti[GUNLUK_KAYIT_BOYU])
{
    olay_t *o;
    sayi_t s;
    uint8_t *p = cikti;

    if (i >= adet)
        return false;
    o = &kayitlar[(bas + i) % GUNLUK_KAPASITE];
    le32_yaz(p, o->zaman);
    p += 4;
    *p++ = o->seviye;
    *p++ = 0;
    *p++ = o->kod & 0xFF;
    *p++ = o->kod >> 8;
    s.f = o->deger;
    le32_yaz(p, s.u);
    p += 4;
    memcpy(p, o->mesaj, GUNLUK_MESAJ);
    return true;
}

bool gunluk_coz(const uint8_t girdi[GUNLUK_KAYIT_BOYU], olay_t *cikti)
{
    sayi_t s;
    const uint8_t *m = girdi + 12;
    uint32_t n = 0;

    if (girdi[5] || girdi[4] > SEVIYE_HATA)
        return false;
    while (n < GUNLUK_MESAJ && m[n])
        n++;
    if (n == GUNLUK_MESAJ)
        return false;
    cikti->zaman = le32_oku(girdi);
    cikti->seviye = (seviye_t)girdi[4];
    cikti->kod = girdi[6] | girdi[7] << 8;
    s.u = le32_oku(girdi + 8);
    cikti->deger = s.f;
    memset(cikti->mesaj, 0, GUNLUK_MESAJ);
    memcpy(cikti->mesaj, (char *)m, n);
    return true;
}
