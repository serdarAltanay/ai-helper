#include <stdbool.h>

#include "sahte_hal.h"
#include "test.h"
#include "uygulama.h"

static void acilis_ve_ilk_yanma(void)
{
    sahte_sifirla();
    uygulama_baslat();
    TEST_METIN("basladi\r\n", sahte_uart());
    for (int i = 0; i < 500; ++i) {
        sahte_tik();
        uygulama_adim();
    }
    TEST_KONTROL(sahte_led());
    TEST_ESIT(0, sahte_hata_sayisi());
}

int main(void)
{
    TEST_CALISTIR(acilis_ve_ilk_yanma);
    return TEST_SONUC();
}
