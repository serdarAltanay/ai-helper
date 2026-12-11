#include <stdint.h>

#include "ntc.h"
#include "test.h"

static void oda_sicakligi(void)
{
    int16_t t = 0;
    TEST_ESIT(NTC_TAMAM, ntc_donustur(2001, &t));
    TEST_ESIT(261, t);
}

static void suzgec(void)
{
    ntc_suzgec_t s;
    ntc_suzgec_baslat(&s, 3);
    TEST_ESIT(-100, ntc_suzgec_isle(&s, -100));
    TEST_ESIT(-93, ntc_suzgec_isle(&s, -37));
}

static void metin(void)
{
    char t[8];
    TEST_ESIT(4, ntc_metne(-5, t, sizeof t));
    TEST_METIN("-0.5", t);
}

int main(void)
{
    TEST_CALISTIR(oda_sicakligi);
    TEST_CALISTIR(suzgec);
    TEST_CALISTIR(metin);
    return TEST_SONUC();
}
