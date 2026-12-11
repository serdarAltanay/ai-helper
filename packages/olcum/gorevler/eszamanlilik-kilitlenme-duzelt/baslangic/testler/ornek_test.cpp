#include <string>

#include "cihaz.hpp"
#include "olay_kuyrugu.hpp"
#include "test.h"
#include "veriyolu.hpp"

namespace {

void tek_is_parcacigi()
{
    SahteCihaz c;
    Veriyolu yol(c);
    Gunluk g(yol, 0x50, 8);
    yol.gunluk_bagla(&g);
    const std::string s = "x";
    const std::span<const std::uint8_t> v(reinterpret_cast<const std::uint8_t*>(s.data()), s.size());
    TEST_KONTROL(!yol.aktar(SahteCihaz::NACK_ADRESI, v));
    TEST_ESIT(1, g.bekleyen());
    TEST_ESIT(1, g.bosalt());

    OlayKuyrugu q;
    q.gonder(7);
    TEST_ESIT(7, q.al().value_or(-1));
}

} // namespace

int main()
{
    TEST_CALISTIR(tek_is_parcacigi);
    return TEST_SONUC();
}
