#include <array>
#include <cstdint>
#include <variant>

#include "ota.hpp"
#include "test.h"

using namespace ota;

namespace {

void kucuk_imaj()
{
    static const std::uint8_t imaj[] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
    std::array<std::uint8_t, 16> flash{};
    Guncelleyici g(1, flash);
    g.isle(Basla{2, 9, 0xCBF43926u}); // "123456789" için CRC-32
    g.isle(Parca{0, imaj});
    g.isle(Bitir{});
    TEST_KONTROL(std::holds_alternative<Hazir>(g.durum()));
    g.isle(Uygula{});
    TEST_ESIT(2, g.mevcut_surum());
}

} // namespace

int main()
{
    TEST_CALISTIR(kucuk_imaj);
    return TEST_SONUC();
}
