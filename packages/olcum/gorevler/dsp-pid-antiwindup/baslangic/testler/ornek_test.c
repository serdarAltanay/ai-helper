#include "pid.h"
#include "test.h"

static void yalniz_p(void)
{
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 2.0f, 0.0f, 0.0f, 0.01f, -100.0f, 100.0f, 0.0f));
    TEST_YAKIN(20.0, pid_guncelle(&p, 10.0f, 0.0f), 1e-4);
    TEST_YAKIN(100.0, pid_guncelle(&p, 500.0f, 0.0f), 1e-4);
}

int main(void)
{
    TEST_CALISTIR(yalniz_p);
    return TEST_SONUC();
}
