#include <stdint.h>
#include <string.h>

#include "paket.h"
#include "test.h"

static void tek_paket(void)
{
    static _Alignas(8) uint8_t akis[16] = {0x01, 0x00, 0x02, 0x00, 0x10, 0x00, 0x00, 0x00, 'o', 'k'};
    paket_t p[2];
    size_t adet = 0;
    TEST_ESIT(10, paket_ayikla(akis, 10, p, 2, &adet));
    TEST_ESIT(1, adet);
    TEST_ESIT(1, p[0].baslik.tip);
    TEST_ESIT(2, p[0].baslik.uzunluk);
    TEST_ESIT(16, p[0].baslik.zaman);
}

int main(void)
{
    TEST_CALISTIR(tek_paket);
    return TEST_SONUC();
}
