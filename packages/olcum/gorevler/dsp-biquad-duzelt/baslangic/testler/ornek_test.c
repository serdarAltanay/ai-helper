#include "biquad.h"
#include "test.h"

static void gecirgen(void)
{
    /* b0 = 1.0, diğerleri 0: çıktı girdinin aynısı */
    const int16_t k[5] = {16384, 0, 0, 0, 0};
    biquad_t b;
    biquad_baslat(&b, k);
    TEST_ESIT(1234, biquad_isle(&b, 1234));
    TEST_ESIT(-77, biquad_isle(&b, -77));
}

int main(void)
{
    TEST_CALISTIR(gecirgen);
    return TEST_SONUC();
}
