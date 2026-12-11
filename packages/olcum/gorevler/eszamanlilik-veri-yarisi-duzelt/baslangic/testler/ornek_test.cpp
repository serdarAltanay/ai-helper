#include <vector>

#include "telemetri.hpp"
#include "test.h"

namespace {

void temel()
{
    Telemetri t(1);
    t.paket_say(8);
    TEST_ESIT(1, t.paket_sayisi());
    TEST_ESIT(8, t.bayt_sayisi());
    t.olay_ekle(3);
    TEST_KONTROL((t.olaylar() == std::vector<int>{3}));
    TEST_KONTROL(t.oturum_ac());
    TEST_KONTROL(!t.oturum_ac());
    t.oturum_kapat();
    TEST_ESIT(0, t.aktif_oturum());
}

} // namespace

int main()
{
    TEST_CALISTIR(temel);
    return TEST_SONUC();
}
