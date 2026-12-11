#include "sabit_vektor.hpp"
#include "test.h"

static void ekle_oku(void)
{
    SabitVektor<int, 4> v;
    TEST_KONTROL(v.push_back(1));
    TEST_KONTROL(v.push_back(2));
    TEST_ESIT(2, v.size());
    TEST_ESIT(2, v[1]);
}

int main()
{
    TEST_CALISTIR(ekle_oku);
    return TEST_SONUC();
}
