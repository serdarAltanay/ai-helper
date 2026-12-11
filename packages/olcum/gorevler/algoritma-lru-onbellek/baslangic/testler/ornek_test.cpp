#include "lru.hpp"
#include "test.h"

static void ornek(void)
{
    LruOnbellek<int, int, 2> c;
    c.ekle(1, 10);
    c.ekle(2, 20);
    TEST_KONTROL(c.bul(1) != nullptr);
    auto cikan = c.ekle(3, 30); /* 2 en eski */
    TEST_KONTROL(cikan.has_value() && cikan->first == 2 && cikan->second == 20);
    TEST_KONTROL(c.bul(2) == nullptr);
    TEST_ESIT(2u, c.boyut());
}

int main(void)
{
    TEST_CALISTIR(ornek);
    return TEST_SONUC();
}
