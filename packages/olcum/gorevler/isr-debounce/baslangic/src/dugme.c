#include "dugme.h"

void dugme_baslat(dugme_t *d, uint16_t kararlilik_ms, uint16_t uzun_basma_ms)
{
    (void)kararlilik_ms;
    (void)uzun_basma_ms;
    d->yer_tutucu = 0; /* TODO */
}

dugme_olay_t dugme_tik(dugme_t *d, int ham)
{
    (void)d;
    (void)ham;
    return DUGME_OLAY_YOK; /* TODO */
}

int dugme_basili(const dugme_t *d)
{
    (void)d;
    return 0; /* TODO */
}
