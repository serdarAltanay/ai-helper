#include <string.h>

#include "pwm.h"
#include "test.h"

static tim_regs_t tim;

static void yirmi_khz(void)
{
    memset((void *)&tim, 0, sizeof tim);
    TEST_ESIT(0, pwm_frekans_ayarla(&tim, 84000000u, 20000u, 0));
    TEST_ESIT(0, tim.PSC);
    TEST_ESIT(4199, tim.ARR);
}

static void yari_gorev(void)
{
    memset((void *)&tim, 0, sizeof tim);
    tim.ARR = 4199;
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 1, 500));
    TEST_ESIT(2100, tim.CCR[0]);
}

int main(void)
{
    TEST_CALISTIR(yirmi_khz);
    TEST_CALISTIR(yari_gorev);
    return TEST_SONUC();
}
