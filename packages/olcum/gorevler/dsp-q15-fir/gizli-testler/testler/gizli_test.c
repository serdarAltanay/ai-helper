#include <string.h>

#include "fir.h"
#include "test.h"
#include "test_ayri.h"

/* testin bağımsız başvuru süzgeci (doğrudan konvolüsyon) */
static void ref_fir(const int16_t *h, int n, const int16_t *x, int16_t *y, int adet)
{
    for (int i = 0; i < adet; i++) {
        int64_t acc = 0;
        for (int k = 0; k < n; k++) {
            if (i - k >= 0) {
                acc += (int64_t)h[k] * x[i - k];
            }
        }
        acc = (acc + 16384) >> 15;
        y[i] = (int16_t)(acc > 32767 ? 32767 : (acc < -32768 ? -32768 : acc));
    }
}

static uint32_t durum_rng = 88172645u;
static int16_t rastgele16(void)
{
    durum_rng ^= durum_rng << 13;
    durum_rng ^= durum_rng >> 17;
    durum_rng ^= durum_rng << 5;
    return (int16_t)(durum_rng & 0xFFFFu);
}

static void baslatma_gecersiz(void)
{
    int16_t h[1] = {1};
    int16_t d[1];
    fir_q15_t f;
    TEST_ESIT(-1, fir_q15_baslat(&f, h, d, 0));
    TEST_ESIT(-1, fir_q15_baslat(&f, NULL, d, 1));
    TEST_ESIT(-1, fir_q15_baslat(&f, h, NULL, 1));
    TEST_ESIT(-1, fir_q15_baslat(NULL, h, d, 1));
}

static void durum_sifirlanir(void)
{
    static const int16_t h[3] = {10000, 10000, 10000};
    int16_t d[3] = {12345, -2222, 777};
    fir_q15_t f;
    TEST_ESIT(0, fir_q15_baslat(&f, h, d, 3));
    TEST_ESIT(0, fir_q15_isle(&f, 0));
}

static void durtu_yaniti(void)
{
    static const int16_t h[5] = {1000, -2000, 3000, 32767, -32768};
    int16_t d[5];
    fir_q15_t f;
    int16_t x[8] = {32767, 0, 0, 0, 0, 0, 0, 0};
    int16_t beklenen[8];
    ref_fir(h, 5, x, beklenen, 8);
    TEST_ESIT(0, fir_q15_baslat(&f, h, d, 5));
    for (int i = 0; i < 8; i++) {
        TEST_ESIT(beklenen[i], fir_q15_isle(&f, x[i]));
    }
}

static void genis_toplayici_ve_doyum(void)
{
    enum { N = 64 };
    int16_t h[N];
    int16_t d[N];
    fir_q15_t f;
    for (int i = 0; i < N; i++) {
        h[i] = 32767;
    }
    TEST_ESIT(0, fir_q15_baslat(&f, h, d, N));
    int16_t y = 0;
    for (int i = 0; i < N; i++) {
        y = fir_q15_isle(&f, 32767);
    }
    TEST_ESIT(32767, y);
    for (int i = 0; i < N; i++) {
        y = fir_q15_isle(&f, -32768);
    }
    TEST_ESIT(-32768, y);
    /* toplam sığıyor ama ara toplam 32 biti aşıyor */
    for (int i = 0; i < N; i++) {
        h[i] = (i % 2 == 0) ? 32767 : -32767;
    }
    TEST_ESIT(0, fir_q15_baslat(&f, h, d, N));
    for (int i = 0; i < N; i++) {
        y = fir_q15_isle(&f, (i % 2 == 0) ? 32767 : -32768);
    }
    int16_t x[N];
    int16_t yb[N];
    for (int i = 0; i < N; i++) {
        x[i] = (i % 2 == 0) ? 32767 : -32768;
    }
    ref_fir(h, N, x, yb, N);
    TEST_ESIT(yb[N - 1], y);
}

static void rastgele_karsilastirma(void)
{
    enum { N = 31, ADET = 500 };
    int16_t h[N];
    int16_t d[N];
    int16_t x[ADET];
    int16_t y[ADET];
    int16_t yb[ADET];
    fir_q15_t f;
    for (int i = 0; i < N; i++) {
        h[i] = (int16_t)(rastgele16() / 8);
    }
    for (int i = 0; i < ADET; i++) {
        x[i] = rastgele16();
    }
    ref_fir(h, N, x, yb, ADET);
    TEST_ESIT(0, fir_q15_baslat(&f, h, d, N));
    for (int i = 0; i < ADET; i++) {
        y[i] = fir_q15_isle(&f, x[i]);
    }
    TEST_KONTROL(memcmp(y, yb, sizeof y) == 0);
}

static void yuvarlama(void)
{
    static const int16_t h[1] = {16384}; /* 0.5 */
    int16_t d[1];
    fir_q15_t f;
    TEST_ESIT(0, fir_q15_baslat(&f, h, d, 1));
    TEST_ESIT(1, fir_q15_isle(&f, 1));   /* 0.5 -> 1 */
    TEST_ESIT(0, fir_q15_isle(&f, -1));  /* -0.5 -> 0 */
    TEST_ESIT(-1, fir_q15_isle(&f, -3)); /* -1.5 -> -1 */
    TEST_ESIT(2, fir_q15_isle(&f, 3));   /* 1.5 -> 2 */
}

static void blok_ve_yerinde(void)
{
    enum { N = 7, ADET = 100 };
    int16_t h[N] = {3000, -1000, 8000, 12000, 8000, -1000, 3000};
    int16_t d1[N];
    int16_t d2[N];
    int16_t x[ADET];
    int16_t yb[ADET];
    int16_t y[ADET];
    fir_q15_t f1;
    fir_q15_t f2;
    for (int i = 0; i < ADET; i++) {
        x[i] = rastgele16();
    }
    ref_fir(h, N, x, yb, ADET);
    TEST_ESIT(0, fir_q15_baslat(&f1, h, d1, N));
    fir_q15_blok(&f1, x, y, 40);
    fir_q15_blok(&f1, x + 40, y + 40, 60);
    TEST_KONTROL(memcmp(y, yb, sizeof y) == 0);
    TEST_ESIT(0, fir_q15_baslat(&f2, h, d2, N));
    memcpy(y, x, sizeof y);
    fir_q15_blok(&f2, y, y, ADET);
    TEST_KONTROL(memcmp(y, yb, sizeof y) == 0);
}

static void bagimsiz_suzgecler(void)
{
    static const int16_t ha[2] = {16384, 16384};
    static const int16_t hb[1] = {32767};
    int16_t da[2];
    int16_t db[1];
    fir_q15_t a;
    fir_q15_t b;
    TEST_ESIT(0, fir_q15_baslat(&a, ha, da, 2));
    TEST_ESIT(0, fir_q15_baslat(&b, hb, db, 1));
    TEST_ESIT(50, fir_q15_isle(&a, 100));
    TEST_ESIT(-7, fir_q15_isle(&b, -7));
    TEST_ESIT(150, fir_q15_isle(&a, 200));
    TEST_ESIT(400, fir_q15_isle(&b, 400));
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(baslatma_gecersiz),
    TEST_AYRI(durum_sifirlanir),
    TEST_AYRI(durtu_yaniti),
    TEST_AYRI(genis_toplayici_ve_doyum),
    TEST_AYRI(rastgele_karsilastirma),
    TEST_AYRI(yuvarlama),
    TEST_AYRI(blok_ve_yerinde),
    TEST_AYRI(bagimsiz_suzgecler),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
