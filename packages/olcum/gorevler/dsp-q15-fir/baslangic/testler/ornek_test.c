#include "fir.h"
#include "test.h"

static void ortalama(void)
{
    static const int16_t h[2] = {16384, 16384}; /* iki örneğin ortalaması */
    int16_t d[2];
    fir_q15_t f;
    TEST_ESIT(0, fir_q15_baslat(&f, h, d, 2));
    TEST_ESIT(500, fir_q15_isle(&f, 1000));
    TEST_ESIT(1500, fir_q15_isle(&f, 2000));
}

int main(void)
{
    TEST_CALISTIR(ortalama);
    return TEST_SONUC();
}
