#include <cstdint>

#include "test.h"
#include "yazmac.hpp"

namespace {

struct SahteDepo {
    static inline std::uint32_t deger = 0;
    static std::uint32_t oku() { return deger; }
    static void yaz(std::uint32_t v) { deger = v; }
};

using CR = yazmac::Yazmac<SahteDepo>;
using EN = yazmac::Alan<CR, 0, 1>;
using HIZ = yazmac::Alan<CR, 4, 4>;

void temel()
{
    TEST_ESIT_HEX(0xF0u, HIZ::maske);
    SahteDepo::deger = 0x100u;
    yazmac::yaz(EN::ata(1u), HIZ::sabit<5>());
    TEST_ESIT_HEX(0x151u, SahteDepo::deger);
    TEST_ESIT(5, yazmac::oku<HIZ>());
}

} // namespace

int main()
{
    TEST_CALISTIR(temel);
    return TEST_SONUC();
}
