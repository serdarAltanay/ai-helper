#include "dugme.h"

void dugme_baslat(dugme_t *d, uint16_t kararlilik_ms, uint16_t uzun_basma_ms)
{
    d->kararlilik = (kararlilik_ms == 0u) ? 1u : kararlilik_ms;
    d->uzun = uzun_basma_ms;
    d->sayac = 0u;
    d->basili_sure = 0u;
    d->kararli = 0u;
    d->uzun_verildi = 0u;
}

dugme_olay_t dugme_tik(dugme_t *d, int ham)
{
    const uint8_t seviye = (ham != 0) ? 1u : 0u;
    if (seviye != d->kararli) {
        d->sayac++;
        if (d->sayac >= d->kararlilik) {
            d->kararli = seviye;
            d->sayac = 0u;
            if (seviye) {
                d->basili_sure = 0u;
                d->uzun_verildi = 0u;
                return DUGME_BASILDI;
            }
            return DUGME_BIRAKILDI;
        }
    } else {
        d->sayac = 0u;
    }
    if (d->kararli && d->uzun != 0u && !d->uzun_verildi) {
        d->basili_sure++;
        if (d->basili_sure >= d->uzun) {
            d->uzun_verildi = 1u;
            return DUGME_UZUN_BASMA;
        }
    }
    return DUGME_OLAY_YOK;
}

int dugme_basili(const dugme_t *d) { return d->kararli; }
