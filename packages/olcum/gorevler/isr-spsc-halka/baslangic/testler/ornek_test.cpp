#include "halka.hpp"
#include "test.h"

static void it_al(void)
{
    SpscHalka<int, 4> h;
    int v = 0;
    TEST_KONTROL(h.bos());
    TEST_KONTROL(h.it(7));
    TEST_KONTROL(h.al(v));
    TEST_ESIT(7, v);
    TEST_KONTROL(!h.al(v));
}

int main()
{
    TEST_CALISTIR(it_al);
    return TEST_SONUC();
}
