#include <array>
#include <cstdint>

#include "crc.hpp"
#include "test.h"

namespace {

constexpr std::array<std::uint8_t, 9> KONTROL{'1', '2', '3', '4', '5', '6', '7', '8', '9'};

void crc32_kontrol_degeri()
{
    TEST_ESIT_HEX(0xCBF43926u, crc::hesapla<crc::CRC32>(KONTROL));
}

} // namespace

int main()
{
    TEST_CALISTIR(crc32_kontrol_degeri);
    return TEST_SONUC();
}
