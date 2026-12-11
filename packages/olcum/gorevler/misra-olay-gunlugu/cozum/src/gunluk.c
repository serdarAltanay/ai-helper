#include <string.h>

#include "gunluk.h"

static olay_t kayitlar[GUNLUK_KAPASITE];
static uint32_t bas;
static uint32_t adet;

static uint32_t konum(uint32_t i)
{
    return (bas + i) % GUNLUK_KAPASITE;
}

static void le32_yaz(uint8_t p[], uint32_t v)
{
    p[0] = (uint8_t)(v & 0xFFU);
    p[1] = (uint8_t)((v >> 8U) & 0xFFU);
    p[2] = (uint8_t)((v >> 16U) & 0xFFU);
    p[3] = (uint8_t)((v >> 24U) & 0xFFU);
}

/* float'ın IEEE-754 bit deseni. Karakter türüne işaretçi dönüşümü (Kural 11.3 istisnası); hedef ve
 * kablo biçimi küçük uçlu olduğundan baytlar sırayla birleştirilir. */
static uint32_t float_bitleri(const float *f)
{
    const uint8_t *const b = (const uint8_t *)f;

    return (uint32_t)b[0] | ((uint32_t)b[1] << 8U) | ((uint32_t)b[2] << 16U) | ((uint32_t)b[3] << 24U);
}

static void float_yaz(float *f, uint32_t bitler)
{
    uint8_t *const b = (uint8_t *)f;

    b[0] = (uint8_t)(bitler & 0xFFU);
    b[1] = (uint8_t)((bitler >> 8U) & 0xFFU);
    b[2] = (uint8_t)((bitler >> 16U) & 0xFFU);
    b[3] = (uint8_t)((bitler >> 24U) & 0xFFU);
}

static uint32_t le32_oku(const uint8_t p[])
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8U) | ((uint32_t)p[2] << 16U) | ((uint32_t)p[3] << 24U);
}

void gunluk_sifirla(void)
{
    (void)memset(kayitlar, 0, sizeof(kayitlar));
    bas = 0U;
    adet = 0U;
}

void gunluk_ekle(uint32_t zaman, seviye_t seviye, uint16_t kod, float deger, const char *mesaj)
{
    olay_t *o;

    if (adet == GUNLUK_KAPASITE) {
        o = &kayitlar[bas];
        bas = (bas + 1U) % GUNLUK_KAPASITE;
    } else {
        o = &kayitlar[konum(adet)];
        adet++;
    }
    o->zaman = zaman;
    if (seviye > SEVIYE_HATA) {
        o->seviye = SEVIYE_HATA;
    } else {
        o->seviye = seviye;
    }
    o->kod = kod;
    o->deger = deger;
    (void)memset(o->mesaj, 0, GUNLUK_MESAJ);
    if (mesaj != NULL) {
        uint32_t n = 0U;

        while ((n < (GUNLUK_MESAJ - 1U)) && (mesaj[n] != '\0')) {
            o->mesaj[n] = mesaj[n];
            n++;
        }
    }
}

uint32_t gunluk_adet(void)
{
    return adet;
}

bool gunluk_al(uint32_t i, olay_t *cikti)
{
    bool sonuc = false;

    if (i < adet) {
        *cikti = kayitlar[konum(i)];
        sonuc = true;
    }
    return sonuc;
}

uint32_t gunluk_say(seviye_t en_az)
{
    uint32_t i;
    uint32_t n = 0U;

    for (i = 0U; i < adet; i++) {
        if (kayitlar[konum(i)].seviye >= en_az) {
            n++;
        }
    }
    return n;
}

bool gunluk_seri(uint32_t i, uint8_t cikti[GUNLUK_KAYIT_BOYU])
{
    bool sonuc = false;

    if (i < adet) {
        const olay_t *const o = &kayitlar[konum(i)];
        const uint32_t bitler = float_bitleri(&o->deger);
        uint32_t k;

        le32_yaz(&cikti[0], o->zaman);
        cikti[4] = (uint8_t)o->seviye;
        cikti[5] = 0U;
        cikti[6] = (uint8_t)(o->kod & 0xFFU);
        cikti[7] = (uint8_t)((uint32_t)o->kod >> 8U);
        le32_yaz(&cikti[8], bitler);
        for (k = 0U; k < GUNLUK_MESAJ; k++) {
            cikti[12U + k] = (uint8_t)o->mesaj[k];
        }
        sonuc = true;
    }
    return sonuc;
}

bool gunluk_coz(const uint8_t girdi[GUNLUK_KAYIT_BOYU], olay_t *cikti)
{
    bool sonuc = false;
    uint32_t n = 0U;

    while ((n < GUNLUK_MESAJ) && (girdi[12U + n] != 0U)) {
        n++;
    }
    if ((girdi[5] == 0U) && (girdi[4] <= (uint8_t)SEVIYE_HATA) && (n < GUNLUK_MESAJ)) {
        const uint32_t bitler = le32_oku(&girdi[8]);
        uint32_t k;

        cikti->zaman = le32_oku(&girdi[0]);
        switch (girdi[4]) {
        case 0U:
            cikti->seviye = SEVIYE_BILGI;
            break;
        case 1U:
            cikti->seviye = SEVIYE_UYARI;
            break;
        default:
            cikti->seviye = SEVIYE_HATA;
            break;
        }
        cikti->kod = (uint16_t)((uint32_t)girdi[6] | ((uint32_t)girdi[7] << 8U));
        float_yaz(&cikti->deger, bitler);
        for (k = 0U; k < GUNLUK_MESAJ; k++) {
            if (k < n) {
                cikti->mesaj[k] = (char)girdi[12U + k];
            } else {
                cikti->mesaj[k] = '\0';
            }
        }
        sonuc = true;
    }
    return sonuc;
}
