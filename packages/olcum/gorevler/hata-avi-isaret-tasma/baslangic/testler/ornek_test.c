#include <stdint.h>

#include "test.h"
#include "veri.h"

static void temel(void)
{
    const uint8_t a[] = {0x01, 0x02, 0x03, 0x04};
    const int16_t d[] = {2, 4, 6};
    TEST_ESIT(0x0102, be16_oku(a));
    TEST_ESIT(0x010203, be24_oku(a));
    TEST_ESIT_HEX(0x01020304u, be32_oku(a));
    TEST_ESIT(4, ortalama16(d, 3));
    TEST_ESIT(50, olcekle(100, 1, 2));
    TEST_ESIT_HEX(0x9u, bit_ayarla(1u, 3));
    TEST_ESIT(1, en_buyuk_sicrama(d, 3));
    TEST_ESIT(3, fark_mutlak(1, 4));
}

int main(void)
{
    TEST_CALISTIR(temel);
    return TEST_SONUC();
}
