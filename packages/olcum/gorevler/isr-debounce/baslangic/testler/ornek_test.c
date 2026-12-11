#include "dugme.h"
#include "test.h"

static void temiz_basma(void)
{
    dugme_t d;
    dugme_baslat(&d, 3, 0);
    TEST_ESIT(DUGME_OLAY_YOK, dugme_tik(&d, 1));
    TEST_ESIT(DUGME_OLAY_YOK, dugme_tik(&d, 1));
    TEST_ESIT(DUGME_BASILDI, dugme_tik(&d, 1));
    TEST_ESIT(1, dugme_basili(&d));
}

int main(void)
{
    TEST_CALISTIR(temiz_basma);
    return TEST_SONUC();
}
