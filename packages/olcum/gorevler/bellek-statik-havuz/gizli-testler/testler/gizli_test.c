#include <string.h>

#include "havuz.h"
#include "test.h"
#include "test_ayri.h"

static uint64_t alan[2048]; /* 16 KiB, 8 bayt hizalı */

static void boyut_yuvarlama(void)
{
    havuz_t h;
    TEST_ESIT(0, havuz_baslat(&h, alan, 160, 12));
    TEST_ESIT(16, havuz_blok_boyutu(&h));
    TEST_ESIT(10, havuz_toplam_blok(&h));
    TEST_ESIT(0, havuz_baslat(&h, alan, 160, 1));
    TEST_ESIT(sizeof(void *) < 8 ? 8 : ((sizeof(void *) + 7) & ~(size_t)7), havuz_blok_boyutu(&h));
    TEST_ESIT(0, havuz_baslat(&h, alan, 160, 40));
    TEST_ESIT(40, havuz_blok_boyutu(&h));
    TEST_ESIT(4, havuz_toplam_blok(&h));
}

static void hizasiz_bellek(void)
{
    havuz_t h;
    uint8_t *b = (uint8_t *)alan + 3;
    TEST_ESIT(0, havuz_baslat(&h, b, 100, 16)); /* 5 bayt kayma, 95 / 16 = 5 blok */
    TEST_ESIT(5, havuz_toplam_blok(&h));
    for (int i = 0; i < 5; i++) {
        uint8_t *p = (uint8_t *)havuz_al(&h);
        TEST_KONTROL(p != NULL);
        TEST_ESIT(0, ((uintptr_t)p) % HAVUZ_HIZALAMA);
        TEST_KONTROL(p >= b + 5 && p + 16 <= b + 100);
    }
    TEST_KONTROL(havuz_al(&h) == NULL);
}

static void baslatma_hatalari(void)
{
    havuz_t h;
    TEST_ESIT(-1, havuz_baslat(&h, NULL, 100, 8));
    TEST_ESIT(-1, havuz_baslat(&h, alan, 100, 0));
    TEST_ESIT(-1, havuz_baslat(&h, alan, 15, 16));
    TEST_ESIT(-1, havuz_baslat(&h, (uint8_t *)alan + 1, 14, 8)); /* kayma sonrası 7 bayt kalır */
    TEST_ESIT(-1, havuz_baslat(NULL, alan, 100, 8));
    TEST_ESIT(0, havuz_baslat(&h, (uint8_t *)alan + 1, 15, 8));
    TEST_ESIT(1, havuz_toplam_blok(&h));
}

static void azami_blok(void)
{
    havuz_t h;
    TEST_ESIT(0, havuz_baslat(&h, alan, sizeof alan, 8));
    TEST_ESIT(HAVUZ_AZAMI_BLOK, havuz_toplam_blok(&h));
    size_t n = 0;
    while (havuz_al(&h) != NULL) {
        n++;
    }
    TEST_ESIT(HAVUZ_AZAMI_BLOK, n);
}

static void cakisma_yok(void)
{
    havuz_t h;
    enum { N = 50 };
    uint8_t *p[N];
    TEST_ESIT(0, havuz_baslat(&h, alan, N * 24, 24));
    for (int i = 0; i < N; i++) {
        p[i] = (uint8_t *)havuz_al(&h);
        TEST_KONTROL(p[i] != NULL);
        if (p[i] == NULL) {
            return;
        }
        memset(p[i], i, 24);
    }
    TEST_KONTROL(havuz_al(&h) == NULL);
    TEST_ESIT(0, havuz_bos_blok(&h));
    for (int i = 0; i < N; i++) {
        for (int k = 0; k < 24; k++) {
            if (p[i][k] != (uint8_t)i) {
                TEST_KONTROL(!"bloklar cakisiyor");
                return;
            }
        }
    }
}

static void karisik_sira(void)
{
    havuz_t h;
    enum { N = 32 };
    void *p[N];
    TEST_ESIT(0, havuz_baslat(&h, alan, N * 16, 16));
    for (int tur = 0; tur < 20; tur++) {
        for (int i = 0; i < N; i++) {
            p[i] = havuz_al(&h);
            TEST_KONTROL(p[i] != NULL);
        }
        for (int i = 0; i < N; i++) {
            int j = (i * 7 + tur) % N;
            TEST_ESIT(0, havuz_birak(&h, p[j]));
        }
        TEST_ESIT(N, havuz_bos_blok(&h));
    }
    /* hepsi yine farklı ve havuz içinde */
    for (int i = 0; i < N; i++) {
        p[i] = havuz_al(&h);
    }
    for (int i = 0; i < N; i++) {
        for (int j = i + 1; j < N; j++) {
            TEST_KONTROL(p[i] != p[j]);
        }
    }
}

static void yabanci_isaretci(void)
{
    havuz_t h;
    TEST_ESIT(0, havuz_baslat(&h, alan, 10 * 32, 32));
    uint8_t *p = (uint8_t *)havuz_al(&h);
    TEST_ESIT(-1, havuz_birak(&h, NULL));
    TEST_ESIT(-1, havuz_birak(&h, p + 8));
    TEST_ESIT(-1, havuz_birak(&h, (uint8_t *)alan + 10 * 32));
    TEST_ESIT(-1, havuz_birak(&h, (uint8_t *)alan + 4096));
    static uint64_t baska[4];
    TEST_ESIT(-1, havuz_birak(&h, baska));
    TEST_ESIT(9, havuz_bos_blok(&h));
    TEST_ESIT(0, havuz_birak(&h, p));
}

static void cift_birakma(void)
{
    havuz_t h;
    TEST_ESIT(0, havuz_baslat(&h, alan, 4 * 16, 16));
    void *a = havuz_al(&h);
    void *b = havuz_al(&h);
    TEST_ESIT(0, havuz_birak(&h, a));
    TEST_ESIT(-2, havuz_birak(&h, a));
    TEST_ESIT(3, havuz_bos_blok(&h));
    /* hiç alınmamış blok da bırakılamaz */
    TEST_ESIT(-2, havuz_birak(&h, (uint8_t *)alan + 3 * 16));
    TEST_ESIT(0, havuz_birak(&h, b));
    TEST_ESIT(4, havuz_bos_blok(&h));
    int n = 0;
    while (havuz_al(&h) != NULL) {
        n++;
    }
    TEST_ESIT(4, n);
}

static void bagimsiz_havuzlar(void)
{
    havuz_t a;
    havuz_t b;
    TEST_ESIT(0, havuz_baslat(&a, alan, 64, 16));
    TEST_ESIT(0, havuz_baslat(&b, (uint8_t *)alan + 64, 64, 32));
    void *pa = havuz_al(&a);
    void *pb = havuz_al(&b);
    TEST_ESIT(-1, havuz_birak(&a, pb));
    TEST_ESIT(-1, havuz_birak(&b, pa));
    TEST_ESIT(3, havuz_bos_blok(&a));
    TEST_ESIT(1, havuz_bos_blok(&b));
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(boyut_yuvarlama),
    TEST_AYRI(hizasiz_bellek),
    TEST_AYRI(baslatma_hatalari),
    TEST_AYRI(azami_blok),
    TEST_AYRI(cakisma_yok),
    TEST_AYRI(karisik_sira),
    TEST_AYRI(yabanci_isaretci),
    TEST_AYRI(cift_birakma),
    TEST_AYRI(bagimsiz_havuzlar),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
