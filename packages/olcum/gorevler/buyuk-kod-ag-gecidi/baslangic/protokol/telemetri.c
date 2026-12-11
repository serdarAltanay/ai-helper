#include "protokol/telemetri.h"

#include "util/bayt_sirasi.h"

size_t telemetri_kodla(const telemetri_t *t, uint8_t *cikti, size_t kapasite)
{
    if (kapasite < TELEMETRI_YUK_BOYU) {
        return 0;
    }
    cikti[0] = t->kimlik;
    be16_yaz(&cikti[1], t->sira);
    be32_yaz(&cikti[3], t->zaman_ms);
    be16_yaz(&cikti[7], (uint16_t)t->sicaklik_ort);
    be16_yaz(&cikti[9], (uint16_t)t->sicaklik_min);
    be16_yaz(&cikti[11], (uint16_t)t->sicaklik_max);
    be16_yaz(&cikti[13], t->nem_ort);
    be16_yaz(&cikti[15], t->pil_mv);
    cikti[17] = t->ornek_sayisi;
    cikti[18] = t->bayraklar;
    return TELEMETRI_YUK_BOYU;
}
