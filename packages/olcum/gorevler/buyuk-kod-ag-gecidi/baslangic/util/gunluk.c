#include "util/gunluk.h"

#include "config/gecit_ayar.h"
#include "hal/hal_saat.h"

static gunluk_kayit_t kayitlar_[GECIT_GUNLUK_KAYIT];
static size_t sonraki_;
static size_t adet_;

void gunluk_temizle(void)
{
    sonraki_ = 0;
    adet_ = 0;
}

void gunluk_yaz(gunluk_olay_t olay, uint32_t deger)
{
    kayitlar_[sonraki_].zaman_ms = hal_saat_ms();
    kayitlar_[sonraki_].olay = olay;
    kayitlar_[sonraki_].deger = deger;
    sonraki_ = (sonraki_ + 1u) % GECIT_GUNLUK_KAYIT;
    if (adet_ < GECIT_GUNLUK_KAYIT) {
        adet_++;
    }
}

size_t gunluk_oku(gunluk_kayit_t *kayitlar, size_t azami)
{
    const size_t n = adet_ < azami ? adet_ : azami;
    const size_t ilk = (sonraki_ + GECIT_GUNLUK_KAYIT - adet_) % GECIT_GUNLUK_KAYIT;
    for (size_t i = 0; i < n; ++i) {
        kayitlar[i] = kayitlar_[(ilk + i) % GECIT_GUNLUK_KAYIT];
    }
    return n;
}
