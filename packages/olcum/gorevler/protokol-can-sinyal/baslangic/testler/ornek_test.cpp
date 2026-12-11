#include "can_sinyal.hpp"
#include "test.h"

static void intel_bir_bayt(void)
{
    const CanVeri v{0x12, 0x34, 0x56, 0x78, 0x9A, 0xBC, 0xDE, 0xF0};
    const Sinyal s{0, 8, BaytSirasi::Intel, false, 1.0, 0.0, 0.0, 0.0};
    TEST_KONTROL(sinyal_gecerli(s));
    TEST_ESIT_HEX(0x12u, ham_oku(v, s));
}

int main()
{
    TEST_CALISTIR(intel_bir_bayt);
    return TEST_SONUC();
}
