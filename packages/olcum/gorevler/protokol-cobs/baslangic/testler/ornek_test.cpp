#include <array>
#include <cstdint>

#include "cobs.hpp"
#include "test.h"

static void kisa_ornek(void)
{
    const std::array<std::uint8_t, 4> girdi{0x11, 0x22, 0x00, 0x33};
    std::array<std::uint8_t, 8> cikis{};
    auto n = cobs_kodla(girdi, cikis);
    TEST_KONTROL(n.has_value());
    if (n) {
        TEST_ESIT(5, *n);
        const std::uint8_t beklenen[5] = {0x03, 0x11, 0x22, 0x02, 0x33};
        TEST_BELLEK(beklenen, cikis.data(), 5);
    }
}

int main()
{
    TEST_CALISTIR(kisa_ornek);
    return TEST_SONUC();
}
