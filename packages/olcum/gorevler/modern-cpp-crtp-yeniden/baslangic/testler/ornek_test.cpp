#include <cstdint>

#include "izleme.hpp"
#include "sensor.hpp"
#include "test.h"

namespace {

void basinc_temel()
{
    static const std::int32_t ornekler[] = {0x000400, 0x800000};
    AdcKanali adc(ornekler);
    BasincSensoru s(adc);
    const Olcum o = s.olc();
    TEST_KONTROL(o.gecerli);
    TEST_YAKIN(0.25, o.deger, 1e-6);
    TEST_KONTROL(!s.olc().gecerli);
    TEST_ESIT(1, s.hata_sayisi());
}

void izleme_temel()
{
    static const std::int32_t ntc_o[] = {2048};
    static const std::int32_t bas_o[] = {4096};
    static const std::int32_t akim_o[] = {400};
    AdcKanali a1(ntc_o);
    AdcKanali a2(bas_o);
    AdcKanali a3(akim_o);
    NtcSensoru ntc(a1);
    BasincSensoru bas(a2);
    AkimSensoru akim(a3);
    const IzlemeSonucu s = izle(ntc, bas, akim, 2, 100.0f);
    TEST_YAKIN(1.0, s.ortalama_basinc, 1e-6);
    TEST_ESIT(2, s.akim_alarmi);
    TEST_ESIT(0, s.gecersiz);
}

} // namespace

int main()
{
    TEST_CALISTIR(basinc_temel);
    TEST_CALISTIR(izleme_temel);
    return TEST_SONUC();
}
