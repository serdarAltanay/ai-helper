#include <string.h>

#include "biquad.h"
#include "test.h"
#include "test_ayri.h"

typedef struct {
    int64_t k[5];
    int64_t x1, x2, y1, y2;
} ref_t;

static void ref_baslat(ref_t *r, const int16_t k[5])
{
    memset(r, 0, sizeof *r);
    for (int i = 0; i < 5; i++) {
        r->k[i] = k[i];
    }
}

static int16_t ref_isle(ref_t *r, int16_t x)
{
    int64_t a = r->k[0] * x + r->k[1] * r->x1 + r->k[2] * r->x2 - r->k[3] * r->y1 - r->k[4] * r->y2;
    a = (a + 8192) >> 14;
    a = a > 32767 ? 32767 : (a < -32768 ? -32768 : a);
    r->x2 = r->x1;
    r->x1 = x;
    r->y2 = r->y1;
    r->y1 = a;
    return (int16_t)a;
}

static const int16_t alcak[5] = {2048, 4096, 2048, -20000, 8000};
static const int16_t kazancli[5] = {4096, 8192, 4096, -16384, 4096}; /* DC kazancı 4 */

static uint32_t rng = 1u;
static int16_t r16(void)
{
    rng = rng * 1664525u + 1013904223u;
    return (int16_t)(rng >> 16);
}

static void karsilastir(const int16_t k[5], const int16_t *x, int n)
{
    biquad_t b;
    ref_t r;
    memset(&b, 0x5A, sizeof b);
    biquad_baslat(&b, k);
    ref_baslat(&r, k);
    int hata = 0;
    for (int i = 0; i < n && hata < 3; i++) {
        int16_t beklenen = ref_isle(&r, x[i]);
        int16_t gelen = biquad_isle(&b, x[i]);
        if (beklenen != gelen) {
            printf("  ornek %d: beklenen %d gelen %d\n", i, beklenen, gelen);
            hata++;
        }
    }
    TEST_ESIT(0, hata);
}

static void durtu_yaniti(void)
{
    int16_t x[40] = {8000};
    karsilastir(alcak, x, 40);
}

static void basamak_yaniti(void)
{
    int16_t x[80];
    for (int i = 0; i < 80; i++) {
        x[i] = 4000;
    }
    karsilastir(alcak, x, 80);
}

static void yuvarlama_kucuk_sinyal(void)
{
    int16_t x[60];
    for (int i = 0; i < 60; i++) {
        x[i] = (int16_t)((i % 7) - 3);
    }
    karsilastir(alcak, x, 60);
}

static void baslat_durumu_sifirlar(void)
{
    biquad_t b;
    memset(&b, 0x7F, sizeof b);
    biquad_baslat(&b, alcak);
    TEST_ESIT(0, b.x1);
    TEST_ESIT(0, b.x2);
    TEST_ESIT(0, b.y1);
    TEST_ESIT(0, b.y2);
    TEST_ESIT(0, biquad_isle(&b, 0));
}

static void doyum(void)
{
    int16_t x[50];
    for (int i = 0; i < 50; i++) {
        x[i] = 20000;
    }
    karsilastir(kazancli, x, 50);
    for (int i = 0; i < 50; i++) {
        x[i] = -20000;
    }
    karsilastir(kazancli, x, 50);
}

static void blok(void)
{
    int16_t x[100];
    int16_t y[100];
    biquad_t b;
    ref_t r;
    for (int i = 0; i < 100; i++) {
        x[i] = (int16_t)(r16() / 4);
    }
    biquad_baslat(&b, alcak);
    ref_baslat(&r, alcak);
    biquad_blok(&b, x, y, 100);
    int esit = 1;
    for (int i = 0; i < 100; i++) {
        if (ref_isle(&r, x[i]) != y[i]) {
            esit = 0;
        }
    }
    TEST_KONTROL(esit);
}

static void kaskad(void)
{
    biquad_t katlar[3];
    ref_t r[3];
    const int16_t *k[3] = {alcak, kazancli, alcak};
    for (int i = 0; i < 3; i++) {
        biquad_baslat(&katlar[i], k[i]);
        ref_baslat(&r[i], k[i]);
    }
    biquad_kaskad_t kk = {katlar, 3};
    int esit = 1;
    for (int n = 0; n < 120; n++) {
        int16_t x = (int16_t)(r16() / 8);
        int16_t y = x;
        for (int i = 0; i < 3; i++) {
            y = ref_isle(&r[i], y);
        }
        if (biquad_kaskad_isle(&kk, x) != y) {
            esit = 0;
        }
    }
    TEST_KONTROL(esit);
}

static void tam_olcek_toplam(void)
{
    /* ara toplam 32 bit aralığını aşar; tanımsız davranış olmamalı */
    const int16_t buyuk[5] = {32767, 32767, 32767, -32768, 16384};
    int16_t x[30];
    for (int i = 0; i < 30; i++) {
        x[i] = (i % 2) ? -32768 : 32767;
    }
    karsilastir(buyuk, x, 30);
    for (int i = 0; i < 30; i++) {
        x[i] = 32767;
    }
    karsilastir(buyuk, x, 30);
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(durtu_yaniti),
    TEST_AYRI(basamak_yaniti),
    TEST_AYRI(yuvarlama_kucuk_sinyal),
    TEST_AYRI(baslat_durumu_sifirlar),
    TEST_AYRI(doyum),
    TEST_AYRI(blok),
    TEST_AYRI(kaskad),
    TEST_AYRI(tam_olcek_toplam),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
