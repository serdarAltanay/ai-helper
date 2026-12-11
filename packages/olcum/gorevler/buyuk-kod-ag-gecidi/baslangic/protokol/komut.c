#include "protokol/komut.h"

#include "util/bayt_sirasi.h"
#include "uygulama/ayarlar.h"
#include "uygulama/durum.h"

size_t komut_isle(uint8_t tip, const uint8_t *yuk, size_t n, uint8_t *yanit)
{
    switch (tip) {
    case KOMUT_PERIYOT:
        if (n != 2u || ayarlar_periyot_ayarla(be16_oku(yuk)) != 0) {
            yanit[0] = KOMUT_GECERSIZ;
        } else {
            yanit[0] = KOMUT_TAMAM;
        }
        return 1;
    case KOMUT_DURUM: {
        if (n != 0u) {
            yanit[0] = KOMUT_GECERSIZ;
            return 1;
        }
        const durum_t *d = durum();
        yanit[0] = KOMUT_TAMAM;
        be32_yaz(&yanit[1], d->gonderilen);
        be16_yaz(&yanit[5], d->crc_hata);
        be16_yaz(&yanit[7], d->sensor_hata);
        return 9;
    }
    case KOMUT_SAYAC_SIFIRLA:
        if (n != 0u) {
            yanit[0] = KOMUT_GECERSIZ;
            return 1;
        }
        durum_sifirla();
        yanit[0] = KOMUT_TAMAM;
        return 1;
    default:
        yanit[0] = KOMUT_BILINMIYOR;
        return 1;
    }
}
