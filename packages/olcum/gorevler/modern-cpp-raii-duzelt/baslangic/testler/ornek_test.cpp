#include <array>
#include <cstddef>

#include "dma.hpp"
#include "sahte_dma.h"
#include "test.h"

namespace {

void tek_aktarim()
{
    sahte_sifirla(2);
    std::array<std::byte, 4> kaynak{std::byte{1}, std::byte{2}, std::byte{3}, std::byte{4}};
    std::array<std::byte, 4> hedef{};
    {
        DmaAktarim t(1, kaynak, hedef);
        t.baslat();
    }
    TEST_ESIT(4, static_cast<int>(hedef[3]));
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_kilitli_tampon());
    TEST_ESIT(0, sahte_hata());
}

} // namespace

int main()
{
    TEST_CALISTIR(tek_aktarim);
    return TEST_SONUC();
}
