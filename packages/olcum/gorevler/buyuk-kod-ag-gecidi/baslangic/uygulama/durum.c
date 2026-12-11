#include "uygulama/durum.h"

static durum_t durum_;

durum_t *durum(void) { return &durum_; }

void durum_sifirla(void)
{
    durum_.gonderilen = 0;
    durum_.crc_hata = 0;
    durum_.sensor_hata = 0;
    durum_.kuyruk_dolu = 0;
}
