#include <stdint.h>
#include <string.h>

#include "paket.h"
#include "test.h"
#include "test_ayri.h"

/* 8 bayt hizalı alan; testler bilerek hizasız adresler kullanır. */
static _Alignas(16) uint8_t alan[512];

static size_t paket_yaz(uint8_t *p, uint16_t tip, uint32_t zaman, const char *yuk, uint16_t n)
{
    p[0] = (uint8_t)(tip & 0xFFu);
    p[1] = (uint8_t)(tip >> 8);
    p[2] = (uint8_t)(n & 0xFFu);
    p[3] = (uint8_t)(n >> 8);
    p[4] = (uint8_t)(zaman & 0xFFu);
    p[5] = (uint8_t)((zaman >> 8) & 0xFFu);
    p[6] = (uint8_t)((zaman >> 16) & 0xFFu);
    p[7] = (uint8_t)(zaman >> 24);
    if (n > 0u) {
        memcpy(p + 8, yuk, n);
    }
    return 8u + n;
}

static void baslik_hizali(void)
{
    paket_baslik_t b;
    memset(alan, 0, sizeof alan);
    paket_yaz(alan, 0x1234, 0xA1B2C3D4u, "", 0);
    alan[2] = 0x05;
    TEST_ESIT(0, paket_baslik_oku(alan, 8, &b));
    TEST_ESIT_HEX(0x1234u, b.tip);
    TEST_ESIT(5, b.uzunluk);
    TEST_ESIT_HEX(0xA1B2C3D4u, b.zaman);
}

static void baslik_hizasiz(void)
{
    paket_baslik_t b;
    for (int k = 1; k < 8; ++k) {
        memset(alan, 0, sizeof alan);
        paket_yaz(alan + k, 0xBEEF, 0x01020304u, "", 0);
        TEST_ESIT(0, paket_baslik_oku(alan + k, 8, &b));
        TEST_ESIT_HEX(0xBEEFu, b.tip);
        TEST_ESIT_HEX(0x01020304u, b.zaman);
    }
    TEST_ESIT(-1, paket_baslik_oku(alan + 1, 7, &b));
}

static void ayikla_coklu(void)
{
    paket_t p[4];
    size_t adet = 99;
    size_t n = 0;
    uint8_t *akis = alan + 3;
    memset(alan, 0, sizeof alan);
    n += paket_yaz(akis + n, 1, 100, "abc", 3);
    n += paket_yaz(akis + n, 2, 200, "hello world", 11);
    n += paket_yaz(akis + n, 3, 300, "", 0);
    TEST_ESIT(n, paket_ayikla(akis, n, p, 4, &adet));
    TEST_ESIT(3, adet);
    if (adet == 3u) {
        TEST_ESIT(1, p[0].baslik.tip);
        TEST_ESIT(3, p[0].baslik.uzunluk);
        TEST_KONTROL(p[0].yuk == akis + 8);
        TEST_BELLEK("hello world", p[1].yuk, 11);
        TEST_ESIT(200, p[1].baslik.zaman);
        TEST_ESIT(3, p[2].baslik.tip);
        TEST_ESIT(0, p[2].baslik.uzunluk);
    }
}

static void tek_bos_paket(void)
{
    paket_t p[2];
    size_t adet = 99;
    memset(alan, 0, sizeof alan);
    paket_yaz(alan + 5, 7, 9, "", 0);
    TEST_ESIT(8, paket_ayikla(alan + 5, 8, p, 2, &adet));
    TEST_ESIT(1, adet);
    TEST_ESIT(0, paket_ayikla(alan + 5, 7, p, 2, &adet));
    TEST_ESIT(0, adet);
    TEST_ESIT(0, paket_ayikla(alan + 5, 0, p, 2, &adet));
    TEST_ESIT(0, adet);
}

static void ayikla_eksik(void)
{
    paket_t p[4];
    size_t adet = 99;
    size_t n = 0;
    uint8_t *akis = alan + 1;
    memset(alan, 0, sizeof alan);
    n += paket_yaz(akis + n, 1, 1, "xyz", 3);
    const size_t ilk = n;
    n += paket_yaz(akis + n, 2, 2, "0123456789", 10);
    TEST_ESIT(ilk, paket_ayikla(akis, n - 1, p, 4, &adet));
    TEST_ESIT(1, adet);
    TEST_ESIT(ilk, paket_ayikla(akis, ilk + 5, p, 4, &adet));
    TEST_ESIT(1, adet);
}

static void ayikla_kapasite(void)
{
    struct {
        paket_t p[2];
        uint8_t bekci[sizeof(paket_t)];
    } d;
    size_t adet = 99;
    size_t n = 0;
    size_t iki = 0;
    uint8_t *akis = alan + 2;
    memset(alan, 0, sizeof alan);
    memset(&d, 0x5A, sizeof d);
    for (int i = 0; i < 5; ++i) {
        n += paket_yaz(akis + n, (uint16_t)i, 0, "ab", 2);
        if (i == 1) {
            iki = n;
        }
    }
    TEST_ESIT(iki, paket_ayikla(akis, n, d.p, 2, &adet));
    TEST_ESIT(2, adet);
    for (size_t i = 0; i < sizeof d.bekci; ++i) {
        if (d.bekci[i] != 0x5A) {
            TEST_KONTROL(d.bekci[i] == 0x5A);
            break;
        }
    }
    TEST_ESIT(0, paket_ayikla(akis, n, d.p, 0, &adet));
    TEST_ESIT(0, adet);
}

static void toplam_kontrol(void)
{
    const uint8_t v[] = {1, 0, 0, 0, 2, 0, 0, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0x10, 0x20};
    for (int k = 0; k < 4; ++k) {
        memcpy(alan + 1 + k, v, sizeof v);
        TEST_ESIT_HEX(0x00002012u, paket_toplam_kontrol(alan + 1 + k, sizeof v));
        TEST_ESIT_HEX(0x00000003u, paket_toplam_kontrol(alan + 1 + k, 8));
        TEST_ESIT_HEX(0x00000001u, paket_toplam_kontrol(alan + 1 + k, 1));
    }
    TEST_ESIT_HEX(0u, paket_toplam_kontrol(alan, 0));
}

static void float_okuma(void)
{
    const uint8_t bir_bucuk[] = {0x00, 0x00, 0xC0, 0x3F};
    const uint8_t eksi_iki[] = {0x00, 0x00, 0x00, 0xC0};
    const uint8_t pi[] = {0xDB, 0x0F, 0x49, 0x40};
    for (int k = 0; k < 4; ++k) {
        memcpy(alan + 1 + k, bir_bucuk, 4);
        TEST_YAKIN(1.5, paket_float_oku(alan + 1 + k), 0.0);
        memcpy(alan + 1 + k, eksi_iki, 4);
        TEST_YAKIN(-2.0, paket_float_oku(alan + 1 + k), 0.0);
        memcpy(alan + 1 + k, pi, 4);
        TEST_YAKIN(3.14159265, paket_float_oku(alan + 1 + k), 1e-6);
    }
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(baslik_hizali), TEST_AYRI(baslik_hizasiz),  TEST_AYRI(ayikla_coklu),   TEST_AYRI(tek_bos_paket),
    TEST_AYRI(ayikla_eksik),  TEST_AYRI(ayikla_kapasite), TEST_AYRI(toplam_kontrol), TEST_AYRI(float_okuma),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
