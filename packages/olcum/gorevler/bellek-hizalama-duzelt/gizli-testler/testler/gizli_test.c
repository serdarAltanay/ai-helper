#include <stdint.h>
#include <string.h>

#include "arena.h"
#include "test.h"
#include "test_ayri.h"

static _Alignas(64) unsigned char alan[512];

static void mutlak_hizalama(void)
{
    arena_t a;
    arena_baslat(&a, alan + 1, 200);
    unsigned char *p = arena_al(&a, 3, 8);
    TEST_KONTROL(p == alan + 8);
    unsigned char *q = arena_al(&a, 1, 1);
    TEST_KONTROL(q == alan + 11);
    unsigned char *r = arena_al(&a, 4, 64);
    TEST_KONTROL(r == alan + 64);
    TEST_ESIT(200 - 67, arena_bos(&a));

    arena_t b;
    arena_baslat(&b, alan + 1, 10);
    TEST_KONTROL(arena_al(&b, 1, 1) == alan + 1);
    TEST_KONTROL(arena_al(&b, 1, 16) == NULL);
    TEST_ESIT(9, arena_bos(&b));
    TEST_KONTROL(arena_al(&b, 2, 2) == alan + 2);
    TEST_ESIT(7, arena_bos(&b));
}

static void hizalama_gecersiz(void)
{
    arena_t a;
    arena_baslat(&a, alan, 128);
    TEST_KONTROL(arena_al(&a, 4, 0) == NULL);
    TEST_KONTROL(arena_al(&a, 4, 3) == NULL);
    TEST_KONTROL(arena_al(&a, 4, 6) == NULL);
    TEST_KONTROL(arena_al(&a, 4, 24) == NULL);
    TEST_ESIT(128, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 4, 16) == alan);
    TEST_KONTROL(arena_dizi_al(&a, 2, 2, 5) == NULL);
    TEST_KONTROL(arena_yeniden_boyutla(&a, alan, 4, 8, 12) == NULL);
    TEST_ESIT(124, arena_bos(&a));
}

static void sinir_ve_sifir(void)
{
    arena_t a;
    arena_baslat(&a, alan, 64);
    TEST_KONTROL(arena_al(&a, 0, 4) == NULL);
    TEST_KONTROL(arena_al(&a, 60, 4) == alan);
    TEST_KONTROL(arena_al(&a, 5, 4) == NULL);
    TEST_KONTROL(arena_al(&a, 4, 4) == alan + 60);
    TEST_ESIT(0, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 1, 1) == NULL);
    arena_sifirla(&a);
    TEST_ESIT(64, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 1, 1) == alan);

    arena_baslat(&a, NULL, 100);
    TEST_ESIT(0, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 1, 1) == NULL);
}

static void buyuk_boyut_tasmasi(void)
{
    arena_t a;
    arena_baslat(&a, alan, 256);
    TEST_KONTROL(arena_al(&a, 16, 8) == alan);
    TEST_KONTROL(arena_al(&a, SIZE_MAX, 1) == NULL);
    TEST_KONTROL(arena_al(&a, SIZE_MAX - 8u, 8) == NULL);
    TEST_KONTROL(arena_al(&a, SIZE_MAX - 20u, 16) == NULL);
    TEST_ESIT(240, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 8, 8) == alan + 16);
    TEST_ESIT(232, arena_bos(&a));
}

static void dizi_tasmasi(void)
{
    arena_t a;
    arena_baslat(&a, alan, 256);
    uint32_t *d = arena_dizi_al(&a, 10, sizeof(uint32_t), _Alignof(uint32_t));
    TEST_KONTROL((unsigned char *)d == alan);
    TEST_ESIT(216, arena_bos(&a));
    /* çarpımlar size_t'de sarar: (SIZE_MAX/2+2)*2 -> 2, (SIZE_MAX/4+3)*8 -> 16 */
    TEST_KONTROL(arena_dizi_al(&a, (SIZE_MAX / 2u) + 2u, 2, 1) == NULL);
    TEST_KONTROL(arena_dizi_al(&a, (SIZE_MAX / 4u) + 3u, 8, 8) == NULL);
    TEST_KONTROL(arena_dizi_al(&a, 0, 4, 4) == NULL);
    TEST_KONTROL(arena_dizi_al(&a, 4, 0, 4) == NULL);
    TEST_ESIT(216, arena_bos(&a));
    TEST_KONTROL(arena_dizi_al(&a, 3, 8, 8) == alan + 40);
}

static void geri_alma(void)
{
    arena_t a;
    arena_baslat(&a, alan, 128);
    arena_isaret_t m0 = arena_isaret(&a);
    unsigned char *p = arena_al(&a, 10, 1);
    arena_isaret_t m1 = arena_isaret(&a);
    unsigned char *q = arena_al(&a, 20, 4);
    TEST_KONTROL(q == alan + 12);
    arena_geri_al(&a, m1);
    TEST_ESIT(118, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 20, 4) == q);
    TEST_ESIT(96, arena_bos(&a));

    arena_geri_al(&a, 1000);
    TEST_ESIT(96, arena_bos(&a));
    arena_geri_al(&a, (arena_isaret_t)(arena_isaret(&a) + 1u));
    TEST_ESIT(96, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 4, 4) == alan + 32);

    arena_geri_al(&a, m0);
    TEST_ESIT(128, arena_bos(&a));
    TEST_KONTROL(arena_al(&a, 1, 1) == p);
}

static void yerinde_boyutlama(void)
{
    arena_t a;
    arena_baslat(&a, alan, 64);
    unsigned char *p = arena_al(&a, 8, 8);
    memset(p, 0x11, 8);
    TEST_KONTROL(arena_yeniden_boyutla(&a, p, 8, 32, 8) == p);
    TEST_ESIT(32, arena_bos(&a));
    TEST_KONTROL(arena_yeniden_boyutla(&a, p, 32, 16, 8) == p);
    TEST_ESIT(48, arena_bos(&a));

    TEST_KONTROL(arena_yeniden_boyutla(&a, p, 16, 65, 8) == NULL);
    TEST_ESIT(48, arena_bos(&a));
    TEST_KONTROL(arena_yeniden_boyutla(&a, p, 16, SIZE_MAX, 8) == NULL);
    TEST_ESIT(48, arena_bos(&a));
    TEST_ESIT(0x11, p[0]);
    TEST_ESIT(0x11, p[7]);

    unsigned char *q = arena_al(&a, 8, 8);
    TEST_KONTROL(q == alan + 16);
    TEST_KONTROL(arena_yeniden_boyutla(&a, q, 8, 48, 8) == q);
    TEST_ESIT(0, arena_bos(&a));
    TEST_KONTROL(arena_yeniden_boyutla(&a, q, 48, 49, 8) == NULL);
    TEST_ESIT(0, arena_bos(&a));
}

static void tasiyarak_boyutlama(void)
{
    arena_t a;
    memset(alan, 0xEE, sizeof alan);
    arena_baslat(&a, alan, 96);
    unsigned char *p = arena_al(&a, 16, 4);
    for (size_t i = 0; i < 16u; ++i) {
        p[i] = (unsigned char)('a' + (int)i);
    }
    unsigned char *b = arena_al(&a, 4, 4);
    memset(b, 0x55, 4);

    /* p son blok değil: küçültme yeni bloğa taşır */
    unsigned char *q = arena_yeniden_boyutla(&a, p, 16, 8, 4);
    TEST_KONTROL(q == alan + 20);
    TEST_BELLEK("abcdefgh", q, 8);
    TEST_ESIT(0xEE, alan[28]);
    TEST_ESIT(0xEE, alan[35]);
    TEST_ESIT(0x55, b[3]);
    TEST_ESIT(68, arena_bos(&a));

    /* büyütme: yeni blok, eski içerik başa kopyalanır */
    unsigned char *r = arena_yeniden_boyutla(&a, b, 4, 12, 8);
    TEST_KONTROL(r == alan + 32);
    TEST_BELLEK("\x55\x55\x55\x55", r, 4);
    TEST_ESIT(52, arena_bos(&a));

    /* sığmayan taşıma: NULL, arena değişmez */
    TEST_KONTROL(arena_yeniden_boyutla(&a, p, 16, 64, 4) == NULL);
    TEST_ESIT(52, arena_bos(&a));

    unsigned char *s = arena_yeniden_boyutla(&a, NULL, 0, 4, 4);
    TEST_KONTROL(s == alan + 44);
    TEST_KONTROL(arena_yeniden_boyutla(&a, s, 4, 0, 4) == NULL);
    TEST_ESIT(48, arena_bos(&a));
}

static void yerinde_hizalama_kosulu(void)
{
    arena_t a;
    memset(alan, 0, sizeof alan);
    arena_baslat(&a, alan + 4, 64);
    unsigned char *p = arena_al(&a, 4, 4);
    TEST_KONTROL(p == alan + 4);
    memcpy(p, "wxyz", 4);
    unsigned char *q = arena_yeniden_boyutla(&a, p, 4, 8, 8);
    TEST_KONTROL(q == alan + 8);
    TEST_BELLEK("wxyz", q, 4);
    TEST_ESIT(52, arena_bos(&a));
}

static void iki_arena(void)
{
    arena_t a;
    arena_t b;
    arena_baslat(&a, alan, 64);
    arena_baslat(&b, alan + 64, 64);
    unsigned char *p = arena_al(&a, 16, 16);
    unsigned char *q = arena_al(&b, 16, 16);
    TEST_KONTROL(p == alan);
    TEST_KONTROL(q == alan + 64);
    arena_sifirla(&a);
    TEST_ESIT(64, arena_bos(&a));
    TEST_ESIT(48, arena_bos(&b));
    TEST_KONTROL(arena_yeniden_boyutla(&b, q, 16, 32, 16) == q);
    TEST_ESIT(32, arena_bos(&b));
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(mutlak_hizalama),
    TEST_AYRI(hizalama_gecersiz),
    TEST_AYRI(sinir_ve_sifir),
    TEST_AYRI(buyuk_boyut_tasmasi),
    TEST_AYRI(dizi_tasmasi),
    TEST_AYRI(geri_alma),
    TEST_AYRI(yerinde_boyutlama),
    TEST_AYRI(tasiyarak_boyutlama),
    TEST_AYRI(yerinde_hizalama_kosulu),
    TEST_AYRI(iki_arena),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
