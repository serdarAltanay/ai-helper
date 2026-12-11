#include "doyum.h"
#include "test.h"
#include "test_ayri.h"

static void toplama_cikarma(void)
{
    TEST_ESIT(300, q15_topla(100, 200));
    TEST_ESIT(32767, q15_topla(30000, 10000));
    TEST_ESIT(-32768, q15_topla(-30000, -10000));
    TEST_ESIT(-1, q15_topla(32767, -32768));
    TEST_ESIT(32767, q15_cikar(0, -32768));
    TEST_ESIT(-32768, q15_cikar(-2, 32767));
    TEST_ESIT(-32767, q15_cikar(0, 32767));
}

static void carpma(void)
{
    TEST_ESIT(32767, q15_carp(-32768, -32768)); /* (-1)*(-1) = 1 sığmaz */
    TEST_ESIT(-32767, q15_carp(-32768, 32767));
    TEST_ESIT(8192, q15_carp(16384, 16384));
    TEST_ESIT(1, q15_carp(1, 16384));   /* 0.5 -> 1 (yarıda yukarı) */
    TEST_ESIT(0, q15_carp(-1, 16384));  /* -0.5 -> 0 (yarıda yukarı) */
    TEST_ESIT(-1, q15_carp(-3, 16384)); /* -1.5 -> -1 */
    TEST_ESIT(0, q15_carp(0, -32768));
    TEST_ESIT(-16384, q15_carp(16384, -32768));
}

static void negatif_mutlak(void)
{
    TEST_ESIT(32767, q15_negatif(-32768));
    TEST_ESIT(-32767, q15_negatif(32767));
    TEST_ESIT(0, q15_negatif(0));
    TEST_ESIT(32767, q15_mutlak(-32768));
    TEST_ESIT(5, q15_mutlak(-5));
    TEST_ESIT(32767, q15_mutlak(32767));
}

static void bolme(void)
{
    TEST_ESIT(16384, q15_bol(8192, 16384));
    TEST_ESIT(32767, q15_bol(16384, 16384)); /* 1.0 sığmaz */
    TEST_ESIT(-32768, q15_bol(-16384, 16384));
    TEST_ESIT(-32768, q15_bol(16384, -16384));
    TEST_ESIT(32767, q15_bol(-32768, -32768));
    TEST_ESIT(10922, q15_bol(1, 3));  /* 10922.67 -> 10922 */
    TEST_ESIT(-10922, q15_bol(-1, 3)); /* sıfıra doğru */
    TEST_ESIT(32767, q15_bol(5, 0));
    TEST_ESIT(-32768, q15_bol(-5, 0));
    TEST_ESIT(0, q15_bol(0, 0));
}

static void q31_den_q15(void)
{
    TEST_ESIT(32767, q31_q15(INT32_MAX));
    TEST_ESIT(-32768, q31_q15(INT32_MIN));
    TEST_ESIT(1, q31_q15(0x8000));
    TEST_ESIT(0, q31_q15(0x7FFF));
    TEST_ESIT(0, q31_q15(-0x8000)); /* -0.5 -> 0 */
    TEST_ESIT(-1, q31_q15(-0x8001));
    TEST_ESIT(0x1234, q31_q15(0x12340000));
}

static void otuz_iki_bit(void)
{
    TEST_ESIT(INT32_MAX, doyumlu_topla32(INT32_MAX, 1));
    TEST_ESIT(INT32_MIN, doyumlu_topla32(INT32_MIN, -1));
    TEST_ESIT(-1, doyumlu_topla32(INT32_MAX, INT32_MIN));
    TEST_ESIT(INT32_MAX, doyumlu_cikar32(0, INT32_MIN));
    TEST_ESIT(INT32_MIN, doyumlu_cikar32(-2, INT32_MAX));
    TEST_ESIT(INT32_MAX, doyumlu_carp32(65536, 65536));
    TEST_ESIT(INT32_MIN, doyumlu_carp32(-65536, 65536));
    TEST_ESIT(INT32_MAX, doyumlu_carp32(INT32_MIN, -1));
    TEST_ESIT(-6, doyumlu_carp32(2, -3));
}

static void tum_q15_cift_ornekleri(void)
{
    /* geniş bir değer ızgarasında başvuru formülleriyle karşılaştır */
    static const int16_t degerler[] = {-32768, -32767, -20000, -16384, -257, -1, 0, 1, 255, 16383, 16384, 25000, 32766, 32767};
    const int n = (int)(sizeof degerler / sizeof degerler[0]);
    for (int i = 0; i < n; i++) {
        for (int j = 0; j < n; j++) {
            const int32_t a = degerler[i];
            const int32_t b = degerler[j];
            int32_t t = a + b;
            t = t > 32767 ? 32767 : (t < -32768 ? -32768 : t);
            TEST_ESIT(t, q15_topla((int16_t)a, (int16_t)b));
            int32_t c = a - b;
            c = c > 32767 ? 32767 : (c < -32768 ? -32768 : c);
            TEST_ESIT(c, q15_cikar((int16_t)a, (int16_t)b));
            int64_t p = ((int64_t)a * b + 0x4000) >> 15;
            p = p > 32767 ? 32767 : (p < -32768 ? -32768 : p);
            TEST_ESIT(p, q15_carp((int16_t)a, (int16_t)b));
        }
    }
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(toplama_cikarma),
    TEST_AYRI(carpma),
    TEST_AYRI(negatif_mutlak),
    TEST_AYRI(bolme),
    TEST_AYRI(q31_den_q15),
    TEST_AYRI(otuz_iki_bit),
    TEST_AYRI(tum_q15_cift_ornekleri),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
