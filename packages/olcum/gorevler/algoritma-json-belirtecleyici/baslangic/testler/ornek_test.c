#include "json.h"
#include "test.h"

static void ornek(void)
{
    static const char m[] = "{\"x\": [1, true]}";
    json_belirtec_t b[8];
    size_t k = 0;
    TEST_ESIT(5, json_ayristir(m, sizeof m - 1u, b, 8, &k));
    TEST_ESIT(JSON_NESNE, b[0].tur);
    TEST_ESIT(1u, b[0].cocuk);
    TEST_ESIT(JSON_DIZGI, b[1].tur);
    TEST_ESIT(2u, b[1].bas);
    TEST_ESIT(3u, b[1].son);
    TEST_ESIT(JSON_DIZI, b[2].tur);
    TEST_ESIT(2u, b[2].cocuk);
    TEST_ESIT(2, b[4].ust);
    TEST_ESIT(JSON_HATA_GECERSIZ, json_ayristir("[1,]", 4, b, 8, &k));
    TEST_ESIT(3u, k);
}

int main(void)
{
    TEST_CALISTIR(ornek);
    return TEST_SONUC();
}
