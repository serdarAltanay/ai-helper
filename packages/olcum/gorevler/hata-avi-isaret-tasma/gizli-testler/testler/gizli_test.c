#include <stdint.h>
#include <stdlib.h>

#include "test.h"
#include "test_ayri.h"
#include "veri.h"

static void be16(void)
{
    const uint8_t a[] = {0x12, 0x34};
    const uint8_t b[] = {0xFF, 0xFE};
    const uint8_t c[] = {0x80, 0x00};
    TEST_ESIT(0x1234, be16_oku(a));
    TEST_ESIT(-2, be16_oku(b));
    TEST_ESIT(-32768, be16_oku(c));
}

static void be24(void)
{
    const uint8_t a[] = {0x7F, 0xFF, 0xFF};
    const uint8_t b[] = {0xFF, 0xFF, 0xFE};
    const uint8_t c[] = {0x80, 0x00, 0x00};
    const uint8_t d[] = {0x01, 0x02, 0x03};
    TEST_ESIT(8388607, be24_oku(a));
    TEST_ESIT(-2, be24_oku(b));
    TEST_ESIT(-8388608, be24_oku(c));
    TEST_ESIT(0x010203, be24_oku(d));
}

static void be32(void)
{
    const uint8_t a[] = {0xDE, 0xAD, 0xBE, 0xEF};
    const uint8_t b[] = {0x80, 0x00, 0x00, 0x01};
    const uint8_t c[] = {0x00, 0x00, 0x01, 0x00};
    TEST_ESIT_HEX(0xDEADBEEFu, be32_oku(a));
    TEST_ESIT_HEX(0x80000001u, be32_oku(b));
    TEST_ESIT_HEX(0x100u, be32_oku(c));
}

static void ortalama(void)
{
    const int16_t a[] = {1, 2};
    const int16_t b[] = {-1, -2};
    const int16_t c[] = {-1, 0};
    const int16_t d[] = {5, 5, 6};
    TEST_ESIT(2, ortalama16(a, 2));
    TEST_ESIT(-2, ortalama16(b, 2));
    TEST_ESIT(-1, ortalama16(c, 2));
    TEST_ESIT(5, ortalama16(d, 3));
    TEST_ESIT(0, ortalama16(a, 0));
    {
        enum { N = 100000 };
        int16_t *u = (int16_t *)malloc(N * sizeof *u);
        TEST_KONTROL(u != NULL);
        if (u != NULL) {
            for (int i = 0; i < N; ++i) {
                u[i] = 32767;
            }
            TEST_ESIT(32767, ortalama16(u, N));
            for (int i = 0; i < N; ++i) {
                u[i] = -32768;
            }
            TEST_ESIT(-32768, ortalama16(u, N));
            free(u);
        }
    }
}

static void olcekleme(void)
{
    TEST_ESIT(750, olcekle(1000, 3, 4));
    TEST_ESIT(-3, olcekle(-7, 1, 2));
    TEST_ESIT(10000000, olcekle(100000, 100000, 1000));
    TEST_ESIT(INT32_MAX, olcekle(2000000000, 3, 2));
    TEST_ESIT(INT32_MIN, olcekle(-2000000000, 3, 2));
    TEST_ESIT(0, olcekle(5, 1, 0));
    TEST_ESIT(INT32_MAX, olcekle(INT32_MIN, -1, 1));
    TEST_ESIT(INT32_MAX, olcekle(INT32_MIN, 1, -1));
}

static void bitler(void)
{
    TEST_ESIT_HEX(1u, bit_ayarla(0u, 0));
    TEST_ESIT_HEX(0x80000000u, bit_ayarla(0u, 31));
    TEST_ESIT_HEX(0x80000000u, bit_ayarla(0x80000000u, 31));
    TEST_ESIT_HEX(5u, bit_ayarla(5u, 32));
    TEST_ESIT_HEX(5u, bit_ayarla(5u, 100));
    TEST_ESIT_HEX(0x40000005u, bit_ayarla(5u, 30));
}

static void sicrama(void)
{
    const int16_t a[] = {0, 5, -30000, 30000, 0};
    const int16_t b[] = {0, 10, 0};
    TEST_ESIT(3, en_buyuk_sicrama(a, 5));
    TEST_ESIT(1, en_buyuk_sicrama(b, 3));
    TEST_ESIT(0, en_buyuk_sicrama(a, 1));
    TEST_ESIT(0, en_buyuk_sicrama(a, 0));
}

static void mutlak_fark(void)
{
    TEST_ESIT(2, fark_mutlak(5, 3));
    TEST_ESIT(2, fark_mutlak(3, 5));
    TEST_ESIT(0, fark_mutlak(-5, -5));
    TEST_ESIT(INT32_MAX, fark_mutlak(INT32_MAX, -1));
    TEST_ESIT(INT32_MAX, fark_mutlak(INT32_MIN, 0));
    TEST_ESIT(INT32_MAX, fark_mutlak(INT32_MIN, INT32_MAX));
    TEST_ESIT(INT32_MAX, fark_mutlak(INT32_MAX, 0));
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(be16),      TEST_AYRI(be24),    TEST_AYRI(be32),    TEST_AYRI(ortalama),
    TEST_AYRI(olcekleme), TEST_AYRI(bitler), TEST_AYRI(sicrama), TEST_AYRI(mutlak_fark),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
