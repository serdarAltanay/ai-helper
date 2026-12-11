#include <string.h>

#include "protokol/cerceve.h"

_Static_assert(PROTOKOL_AZAMI_YUK <= 255, "UZ tek bayt");

size_t protokol_cerceve_boyutu(void)
{
    return sizeof(cerceve_t);
}

static uint16_t cerceve_crc(const cerceve_t *c)
{
    uint8_t tampon[2 + PROTOKOL_AZAMI_YUK];
    tampon[0] = c->komut;
    tampon[1] = c->uz;
    memcpy(&tampon[2], c->yuk, c->uz);
    return protokol_crc16(tampon, 2u + c->uz);
}

int protokol_cerceve_kur(cerceve_t *c, uint8_t komut, const uint8_t *yuk, size_t uz)
{
    if (uz > PROTOKOL_AZAMI_YUK) {
        return -1;
    }
    memset(c, 0, sizeof *c);
    c->komut = komut;
    c->uz = (uint8_t)uz;
    if (uz > 0u) {
        memcpy(c->yuk, yuk, uz);
    }
    c->crc = cerceve_crc(c);
    return 0;
}

size_t protokol_kodla(const cerceve_t *c, uint8_t *cikis, size_t kapasite)
{
    const size_t toplam = 4u + c->uz;
    if (c->uz > PROTOKOL_AZAMI_YUK || kapasite < toplam) {
        return 0;
    }
    cikis[0] = c->komut;
    cikis[1] = c->uz;
    memcpy(&cikis[2], c->yuk, c->uz);
    cikis[2u + c->uz] = (uint8_t)(c->crc & 0xFFu);
    cikis[3u + c->uz] = (uint8_t)(c->crc >> 8);
    return toplam;
}

int protokol_coz(const uint8_t *girdi, size_t n, cerceve_t *c)
{
    if (n < 4u || girdi[1] > PROTOKOL_AZAMI_YUK || n != 4u + girdi[1]) {
        return -1;
    }
    memset(c, 0, sizeof *c);
    c->komut = girdi[0];
    c->uz = girdi[1];
    memcpy(c->yuk, &girdi[2], c->uz);
    c->crc = (uint16_t)(girdi[2u + c->uz] | (girdi[3u + c->uz] << 8));
    return cerceve_crc(c) == c->crc ? 0 : -1;
}
