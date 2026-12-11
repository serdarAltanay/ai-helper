#include "sunucu.h"

void sunucu_baslat(sunucu_t *s, gonder_fn gonder)
{
    alici_baslat(&s->alici);
    for (size_t i = 0u; i < PARAM_SAYISI; i++) {
        s->durum.param[i] = 0u;
    }
    for (size_t i = 0u; i < FLASH_BOYUT; i++) {
        s->durum.flash[i] = 0xFFu;
    }
    s->gonder = gonder;
}

void sunucu_bayt(sunucu_t *s, uint8_t bayt)
{
    if (alici_bayt(&s->alici, bayt) == 1) {
        uint8_t yanit_yuk[PROTOKOL_AZAMI_YUK];
        uint8_t cerceve[PROTOKOL_AZAMI_CERCEVE];
        const size_t n = komut_isle(&s->durum, &s->alici.cerceve, yanit_yuk);
        const size_t m = yanit_kodla((uint8_t)(s->alici.cerceve.komut | 0x80u), yanit_yuk, n, cerceve, sizeof cerceve);
        if (m > 0u) {
            s->gonder(cerceve, m);
        }
    }
}
