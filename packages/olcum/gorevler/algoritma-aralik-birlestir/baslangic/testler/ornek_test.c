#include "aralik.h"
#include "test.h"

static void ornek(void)
{
    aralik_t a[] = {{10, 20}, {15, 25}, {0, 3}, {4, 4}, {40, 50}};
    TEST_ESIT(3, aralik_birlestir(a, 5));
    TEST_ESIT(0, a[0].bas);
    TEST_ESIT(4, a[0].son);
    TEST_ESIT(10, a[1].bas);
    TEST_ESIT(25, a[1].son);
    TEST_ESIT(40, a[2].bas);
    TEST_ESIT(50, a[2].son);
    TEST_KONTROL(aralik_iceriyor(a, 3, 12));
    TEST_KONTROL(!aralik_iceriyor(a, 3, 30));
}

int main(void)
{
    TEST_CALISTIR(ornek);
    return TEST_SONUC();
}
