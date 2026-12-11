#include "uygulama/zamanlayici.h"

#include <stddef.h>

#include "config/gecit_ayar.h"

typedef struct {
    gorev_fn_t fn;
    uint32_t periyot_ms;
    uint32_t sonraki_ms;
} gorev_t;

static gorev_t gorevler_[ZAMANLAYICI_GOREV_ADET];

void zamanlayici_sifirla(void)
{
    for (size_t i = 0; i < ZAMANLAYICI_GOREV_ADET; ++i) {
        gorevler_[i].fn = NULL;
        gorevler_[i].periyot_ms = 0;
        gorevler_[i].sonraki_ms = 0;
    }
}

void zamanlayici_kur(uint8_t gorev, uint32_t periyot_tik, gorev_fn_t fn, uint32_t simdi_ms)
{
    if (gorev >= ZAMANLAYICI_GOREV_ADET) {
        return;
    }
    gorev_t *g = &gorevler_[gorev];
    if (periyot_tik == 0u || fn == NULL) {
        g->fn = NULL;
        g->periyot_ms = 0;
        return;
    }
    g->fn = fn;
    g->periyot_ms = periyot_tik * GECIT_TIK_MS;
    g->sonraki_ms = simdi_ms + g->periyot_ms;
}

void zamanlayici_isle(uint32_t simdi_ms)
{
    for (size_t i = 0; i < ZAMANLAYICI_GOREV_ADET; ++i) {
        gorev_t *g = &gorevler_[i];
        if (g->fn == NULL || (int32_t)(simdi_ms - g->sonraki_ms) < 0) {
            continue;
        }
        g->sonraki_ms += g->periyot_ms;
        if ((int32_t)(simdi_ms - g->sonraki_ms) >= 0) {
            g->sonraki_ms = simdi_ms + g->periyot_ms;
        }
        g->fn();
    }
}
