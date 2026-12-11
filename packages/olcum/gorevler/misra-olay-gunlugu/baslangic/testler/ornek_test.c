#include <stdint.h>

#include "gunluk.h"
#include "test.h"

static void ekle_ve_seri(void)
{
    uint8_t b[GUNLUK_KAYIT_BOYU];
    olay_t o;
    gunluk_sifirla();
    gunluk_ekle(0x01020304u, SEVIYE_UYARI, 0x0A0B, 1.5f, "test");
    TEST_ESIT(1, gunluk_adet());
    TEST_KONTROL(gunluk_seri(0, b));
    TEST_ESIT(0x04, b[0]);
    TEST_ESIT(0x3F, b[11]);
    TEST_KONTROL(gunluk_coz(b, &o));
    TEST_METIN("test", o.mesaj);
}

int main(void)
{
    TEST_CALISTIR(ekle_ve_seri);
    return TEST_SONUC();
}
