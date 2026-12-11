#include "protokol.h"

void alici_baslat(alici_t *a)
{
    a->durum = AL_BASLA;
    a->sayac = 0u;
    a->crc = 0xFFFFu;
    a->crc_l = 0u;
    a->hatali = 0u;
}

int alici_bayt(alici_t *a, uint8_t bayt)
{
    switch (a->durum) {
    case AL_BASLA:
        if (bayt == PROTOKOL_BASLA) {
            a->crc = 0xFFFFu;
            a->sayac = 0u;
            a->durum = AL_UZ;
        }
        break;

    case AL_UZ:
        a->cerceve.uz = bayt;
        a->crc = crc16_ccitt(a->crc, &bayt, 1u);
        a->durum = AL_KOMUT;
        break;

    case AL_KOMUT:
        a->cerceve.komut = bayt;
        a->crc = crc16_ccitt(a->crc, &bayt, 1u);
        a->durum = AL_YUK;
        break;

    case AL_YUK:
        a->cerceve.yuk[a->sayac] = bayt;
        a->sayac++;
        a->crc = crc16_ccitt(a->crc, &bayt, 1u);
        if (a->sayac == a->cerceve.uz) {
            a->durum = AL_CRC_L;
        }
        break;

    case AL_CRC_L:
        a->crc_l = bayt;
        a->durum = AL_CRC_H;
        break;

    case AL_CRC_H:
        a->durum = AL_BASLA;
        if ((uint16_t)(((uint16_t)a->crc_l << 8) | bayt) == a->crc) {
            return 1;
        }
        a->hatali++;
        break;

    default:
        a->durum = AL_BASLA;
        break;
    }
    return 0;
}
