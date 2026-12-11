#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define TEST_AYRI_ZAMAN_ASIMI_SN 10
#include "aralik.h"
#include "test_ayri.h"

#define ARALIK_ESIT(b, s, x)                                                                       \
    do {                                                                                           \
        TEST_ESIT_HEX((uint32_t)(b), (x).bas);                                                     \
        TEST_ESIT_HEX((uint32_t)(s), (x).son);                                                     \
    } while (0)

static void bos_ve_tek(void)
{
    aralik_t a[1] = {{7, 7}};
    TEST_ESIT(0, aralik_birlestir(a, 0));
    TEST_ESIT(7u, a[0].bas);
    TEST_ESIT(1, aralik_birlestir(a, 1));
    ARALIK_ESIT(7, 7, a[0]);
    TEST_KONTROL(!aralik_iceriyor(a, 0, 7));
    TEST_KONTROL(aralik_iceriyor(a, 1, 7));
    TEST_KONTROL(!aralik_iceriyor(a, 1, 6));
    TEST_KONTROL(!aralik_iceriyor(a, 1, 8));
}

static void birlestirme(void)
{
    aralik_t a[] = {{100, 200}, {150, 160}, {201, 210}, {300, 400}, {50, 60}, {61, 61},
                    {62, 99},   {500, 500}, {502, 502}, {300, 400}, {399, 450}, {600, 700}};
    TEST_ESIT(5, aralik_birlestir(a, sizeof a / sizeof a[0]));
    ARALIK_ESIT(50, 210, a[0]); /* 50-60, 61, 62-99, 100-200, 201-210 bitişik zincir */
    ARALIK_ESIT(300, 450, a[1]);
    ARALIK_ESIT(500, 500, a[2]); /* 501 boşluk: birleşmez */
    ARALIK_ESIT(502, 502, a[3]);
    ARALIK_ESIT(600, 700, a[4]);
}

static void ozel_siralar(void)
{
    aralik_t ters[8];
    for (uint32_t i = 0; i < 8u; ++i) {
        ters[i].bas = 70u - 10u * i;
        ters[i].son = 75u - 10u * i;
    }
    TEST_ESIT(8, aralik_birlestir(ters, 8));
    for (uint32_t i = 0; i < 8u; ++i) {
        ARALIK_ESIT(10u * i, 10u * i + 5u, ters[i]);
    }
    aralik_t ayni[5] = {{3, 9}, {3, 9}, {3, 9}, {3, 9}, {3, 9}};
    TEST_ESIT(1, aralik_birlestir(ayni, 5));
    ARALIK_ESIT(3, 9, ayni[0]);
    aralik_t ic_ice[4] = {{40, 41}, {0, 1000}, {999, 999}, {5, 6}};
    TEST_ESIT(1, aralik_birlestir(ic_ice, 4));
    ARALIK_ESIT(0, 1000, ic_ice[0]);
}

static void adres_uzayi_siniri(void)
{
    aralik_t a[] = {{0xFFFFFFF0u, 0xFFFFFFFFu}, {0, 0}, {0xFFFFFFFFu, 0xFFFFFFFFu}};
    TEST_ESIT(2, aralik_birlestir(a, 3));
    ARALIK_ESIT(0, 0, a[0]);
    ARALIK_ESIT(0xFFFFFFF0u, 0xFFFFFFFFu, a[1]);

    aralik_t b[] = {{0, 0xFFFFFFFFu}, {5, 10}, {0xFFFFFF00u, 0xFFFFFFFFu}};
    TEST_ESIT(1, aralik_birlestir(b, 3));
    ARALIK_ESIT(0, 0xFFFFFFFFu, b[0]);

    aralik_t c[] = {{0xFFFFFFFFu, 0xFFFFFFFFu}, {1, 0xFFFFFFFEu}, {0, 0}};
    TEST_ESIT(1, aralik_birlestir(c, 3));
    ARALIK_ESIT(0, 0xFFFFFFFFu, c[0]);

    aralik_t d[] = {{0x80000000u, 0xFFFFFFFFu}, {0x10, 0x7FFFFFFEu}};
    TEST_ESIT(2, aralik_birlestir(d, 2));
    ARALIK_ESIT(0x10, 0x7FFFFFFEu, d[0]);
    ARALIK_ESIT(0x80000000u, 0xFFFFFFFFu, d[1]);
    TEST_KONTROL(aralik_iceriyor(d, 2, 0xFFFFFFFFu));
    TEST_KONTROL(aralik_iceriyor(d, 2, 0x80000000u));
    TEST_KONTROL(!aralik_iceriyor(d, 2, 0x7FFFFFFFu));
    TEST_KONTROL(!aralik_iceriyor(d, 2, 0));
    TEST_KONTROL(aralik_iceriyor(c, 1, 0));
    TEST_KONTROL(aralik_iceriyor(c, 1, 0xFFFFFFFFu));
}

static void gecersiz(void)
{
    aralik_t a[] = {{30, 40}, {10, 20}, {25, 24}, {0, 5}};
    const aralik_t once[] = {{30, 40}, {10, 20}, {25, 24}, {0, 5}};
    TEST_ESIT(-1, aralik_birlestir(a, 4));
    TEST_KONTROL(memcmp(a, once, sizeof a) == 0);
    aralik_t b[] = {{1, 1}, {0xFFFFFFFFu, 0}};
    TEST_ESIT(-1, aralik_birlestir(b, 2));
    ARALIK_ESIT(1, 1, b[0]);
}

static void iceriyor_sinirlar(void)
{
    const aralik_t k[] = {{10, 19}, {30, 30}, {40, 59}, {100, 0xFFFFFFF0u}};
    static const struct {
        uint32_t adres;
        bool beklenen;
    } s[] = {{0, false},  {9, false},  {10, true},   {15, true},   {19, true},   {20, false},
             {29, false}, {30, true},  {31, false},  {39, false},  {40, true},   {59, true},
             {60, false}, {99, false}, {100, true},  {0xFFFFFFF0u, true}, {0xFFFFFFF1u, false},
             {0xFFFFFFFFu, false}};
    for (size_t i = 0; i < sizeof s / sizeof s[0]; ++i) {
        TEST_ESIT(s[i].beklenen, aralik_iceriyor(k, 4, s[i].adres));
    }
    TEST_KONTROL(!aralik_iceriyor(k, 0, 15));
    TEST_KONTROL(aralik_iceriyor(k, 1, 15));
    TEST_KONTROL(!aralik_iceriyor(k, 1, 40));
}

/* ---- büyük rastgele: 2^26 bitlik harita ile karşılaştırma ---- */

#define UZAY_BIT 26u
#define UZAY (1u << UZAY_BIT)

static uint32_t tohum;
static uint32_t rastgele(void)
{
    tohum ^= tohum << 13;
    tohum ^= tohum >> 17;
    tohum ^= tohum << 5;
    return tohum;
}

static uint8_t *harita_kur(aralik_t *a, size_t n, uint32_t azami_uzunluk)
{
    uint8_t *harita = (uint8_t *)calloc(UZAY / 8u, 1u);
    if (harita == NULL) {
        return NULL;
    }
    for (size_t i = 0; i < n; ++i) {
        const uint32_t bas = rastgele() % (UZAY - azami_uzunluk);
        const uint32_t son = bas + rastgele() % azami_uzunluk;
        a[i].bas = bas;
        a[i].son = son;
        for (uint32_t x = bas; x <= son; ++x) {
            harita[x >> 3] = (uint8_t)(harita[x >> 3] | (1u << (x & 7u)));
        }
    }
    return harita;
}

static int bit(const uint8_t *harita, uint32_t x) { return (harita[x >> 3] >> (x & 7u)) & 1; }

static void buyuk_rastgele(void)
{
    const size_t n = 1000000u;
    aralik_t *a = (aralik_t *)malloc(n * sizeof *a);
    tohum = 0x12345678u;
    uint8_t *harita = a != NULL ? harita_kur(a, n, 16u) : NULL;
    TEST_KONTROL(harita != NULL);
    if (harita == NULL) {
        free(a);
        return;
    }
    const ptrdiff_t m = aralik_birlestir(a, n);
    /* Haritadaki ardışık 1 dizileri beklenen sonuçtur. */
    ptrdiff_t k = 0;
    int uyumsuz = 0;
    for (uint32_t x = 0; x < UZAY && !uyumsuz;) {
        if (!bit(harita, x)) {
            ++x;
            continue;
        }
        uint32_t y = x;
        while (y + 1u < UZAY && bit(harita, y + 1u)) {
            ++y;
        }
        if (k >= m || a[k].bas != x || a[k].son != y) {
            uyumsuz = 1;
        }
        ++k;
        x = y + 1u;
    }
    TEST_ESIT(0, uyumsuz);
    TEST_ESIT(k, m);
    free(harita);
    free(a);
}

static void hizli_sorgu(void)
{
    const size_t n = 200000u;
    aralik_t *a = (aralik_t *)malloc(n * sizeof *a);
    tohum = 0x9E3779B9u;
    uint8_t *harita = a != NULL ? harita_kur(a, n, 8u) : NULL;
    TEST_KONTROL(harita != NULL);
    if (harita == NULL) {
        free(a);
        return;
    }
    const ptrdiff_t m = aralik_birlestir(a, n);
    TEST_KONTROL(m > 150000);
    int yanlis = 0;
    if (m > 0) {
        for (uint32_t i = 0; i < 3000000u; ++i) {
            const uint32_t x = rastgele() % UZAY;
            if (aralik_iceriyor(a, (size_t)m, x) != (bit(harita, x) != 0)) {
                ++yanlis;
            }
        }
    }
    TEST_ESIT(0, yanlis);
    free(harita);
    free(a);
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(bos_ve_tek),         TEST_AYRI(birlestirme),       TEST_AYRI(ozel_siralar),
    TEST_AYRI(adres_uzayi_siniri), TEST_AYRI(gecersiz),          TEST_AYRI(iceriyor_sinirlar),
    TEST_AYRI(buyuk_rastgele),     TEST_AYRI(hizli_sorgu),
};

int main(int argc, char **argv) { return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER)); }
