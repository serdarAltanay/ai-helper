#include "havuz.h"
#include "test.h"

static void al_birak(void)
{
    static uint64_t bellek[64];
    havuz_t h;
    TEST_ESIT(0, havuz_baslat(&h, bellek, sizeof bellek, 32));
    TEST_ESIT(16, havuz_toplam_blok(&h));
    void *p = havuz_al(&h);
    TEST_KONTROL(p != NULL);
    TEST_ESIT(15, havuz_bos_blok(&h));
    TEST_ESIT(0, havuz_birak(&h, p));
    TEST_ESIT(16, havuz_bos_blok(&h));
}

int main(void)
{
    TEST_CALISTIR(al_birak);
    return TEST_SONUC();
}
