#include "doyum.h"
#include "test.h"

static void basit(void)
{
    TEST_ESIT(300, q15_topla(100, 200));
    TEST_ESIT(16384, q15_carp(16384, 32767)); /* 0.5 * ~1.0 */
}

int main(void)
{
    TEST_CALISTIR(basit);
    return TEST_SONUC();
}
