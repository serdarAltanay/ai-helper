#include "protokol/cerceve.h"

#include "util/bayt_sirasi.h"
#include "util/crc16.h"

enum { D_SOF, D_UZUNLUK, D_TIP, D_YUK, D_CRC1, D_CRC2 };

static uint8_t tampon_[CERCEVE_AZAMI_YUK + CERCEVE_EK_BAYT];

const uint8_t *cerceve_olustur(uint8_t tip, const uint8_t *yuk, size_t n, size_t *boy)
{
    if (n > CERCEVE_AZAMI_YUK) {
        return NULL;
    }
    tampon_[0] = CERCEVE_SOF;
    tampon_[1] = (uint8_t)n;
    tampon_[2] = tip;
    for (size_t i = 0; i < n; ++i) {
        tampon_[3u + i] = yuk[i];
    }
    be16_yaz(&tampon_[3u + n], crc16_ccitt(&tampon_[1], n + 2u, CRC16_BASLANGIC));
    *boy = n + CERCEVE_EK_BAYT;
    return tampon_;
}

void cerceve_ayristirici_baslat(cerceve_ayristirici_t *a)
{
    a->durum = D_SOF;
    a->uzunluk = 0;
    a->tip = 0;
    a->alinan = 0;
    a->crc_ust = 0;
}

static uint16_t hesapla(const cerceve_ayristirici_t *a)
{
    const uint8_t bas[2] = {a->uzunluk, a->tip};
    return crc16_ccitt(a->yuk, a->uzunluk, crc16_ccitt(bas, 2u, CRC16_BASLANGIC));
}

int cerceve_bayt_isle(cerceve_ayristirici_t *a, uint8_t bayt)
{
    switch (a->durum) {
    case D_SOF:
        if (bayt == CERCEVE_SOF) {
            a->durum = D_UZUNLUK;
        }
        return 0;
    case D_UZUNLUK:
        if (bayt > CERCEVE_AZAMI_YUK) {
            a->durum = D_SOF;
            return -1;
        }
        a->uzunluk = bayt;
        a->alinan = 0;
        a->durum = D_TIP;
        return 0;
    case D_TIP:
        a->tip = bayt;
        a->durum = a->uzunluk > 0u ? D_YUK : D_CRC1;
        return 0;
    case D_YUK:
        a->yuk[a->alinan++] = bayt;
        if (a->alinan == a->uzunluk) {
            a->durum = D_CRC1;
        }
        return 0;
    case D_CRC1:
        a->crc_ust = bayt;
        a->durum = D_CRC2;
        return 0;
    default:
        a->durum = D_SOF;
        return (uint16_t)(((uint16_t)a->crc_ust << 8) | bayt) == hesapla(a) ? 1 : -1;
    }
}
