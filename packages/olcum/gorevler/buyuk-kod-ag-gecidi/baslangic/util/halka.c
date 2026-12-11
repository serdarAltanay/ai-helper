#include "util/halka.h"

void halka_baslat(halka_t *h, uint8_t *tampon, size_t kapasite)
{
    h->tampon = tampon;
    h->kapasite = kapasite;
    h->bas = 0;
    h->adet = 0;
}

size_t halka_adet(const halka_t *h) { return h->adet; }

size_t halka_bos_yer(const halka_t *h) { return h->kapasite - h->adet; }

bool halka_yaz(halka_t *h, const uint8_t *veri, size_t n)
{
    if (n > halka_bos_yer(h)) {
        return false;
    }
    size_t konum = (h->bas + h->adet) % h->kapasite;
    for (size_t i = 0; i < n; ++i) {
        h->tampon[konum] = veri[i];
        konum = konum + 1u == h->kapasite ? 0u : konum + 1u;
    }
    h->adet += n;
    return true;
}

bool halka_oku(halka_t *h, uint8_t *bayt)
{
    if (h->adet == 0u) {
        return false;
    }
    *bayt = h->tampon[h->bas];
    h->bas = h->bas + 1u == h->kapasite ? 0u : h->bas + 1u;
    h->adet--;
    return true;
}

void halka_bosalt(halka_t *h)
{
    h->bas = 0;
    h->adet = 0;
}
