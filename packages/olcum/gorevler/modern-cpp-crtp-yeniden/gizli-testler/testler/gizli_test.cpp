#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <optional>
#include <type_traits>

#include "izleme.hpp"
#include "sensor.hpp"
#include "test.h"

namespace {

double ntc_ref(int ham)
{
    const double r = 10000.0 * ham / (4095.0 - ham);
    return 1.0 / (1.0 / 298.15 + std::log(r / 10000.0) / 3950.0) - 273.15;
}

template <class S>
concept ham_okunabilir = requires(S& s) { s.ham_oku(); };
template <class S>
concept donusturulebilir = requires(const S& s) { s.donustur(0); };
template <class S>
concept gecerlilik_sorulabilir = requires(const S& s) { s.gecerli_mi(0); };

void yapi()
{
    TEST_KONTROL(!std::is_polymorphic_v<NtcSensoru>);
    TEST_KONTROL(!std::is_polymorphic_v<BasincSensoru>);
    TEST_KONTROL(!std::is_polymorphic_v<AkimSensoru>);
    TEST_KONTROL(!std::is_polymorphic_v<SensorTabani<NtcSensoru>>);
    TEST_KONTROL((std::is_base_of_v<SensorTabani<NtcSensoru>, NtcSensoru>));
    TEST_KONTROL((std::is_base_of_v<SensorTabani<BasincSensoru>, BasincSensoru>));
    TEST_KONTROL((std::is_base_of_v<SensorTabani<AkimSensoru>, AkimSensoru>));
    TEST_KONTROL(!(std::is_base_of_v<SensorTabani<NtcSensoru>, AkimSensoru>));
}

void kancalar_disaridan_kapali()
{
    TEST_KONTROL(!ham_okunabilir<NtcSensoru>);
    TEST_KONTROL(!ham_okunabilir<BasincSensoru>);
    TEST_KONTROL(!ham_okunabilir<AkimSensoru>);
    TEST_KONTROL(!donusturulebilir<NtcSensoru>);
    TEST_KONTROL(!donusturulebilir<AkimSensoru>);
    TEST_KONTROL(!gecerlilik_sorulabilir<NtcSensoru>);
    TEST_KONTROL(!gecerlilik_sorulabilir<AkimSensoru>);
}

void ntc_olcum()
{
    static const std::int32_t ornekler[] = {2048, 0, 4095, 1000, 3000 | 0xF000, 4095 | 0x1000};
    AdcKanali adc(ornekler);
    NtcSensoru s(adc);
    TEST_METIN("ntc", s.ad());
    Olcum o = s.olc();
    TEST_KONTROL(o.gecerli);
    TEST_YAKIN(ntc_ref(2048), o.deger, 0.01);
    o = s.olc();
    TEST_KONTROL(!o.gecerli);
    TEST_YAKIN(0.0, o.deger, 0.0);
    TEST_KONTROL(!s.olc().gecerli);
    o = s.olc();
    TEST_KONTROL(o.gecerli);
    TEST_YAKIN(ntc_ref(1000), o.deger, 0.01);
    o = s.olc();
    TEST_KONTROL(o.gecerli);
    TEST_YAKIN(ntc_ref(3000), o.deger, 0.01);
    TEST_KONTROL(!s.olc().gecerli);
    TEST_ESIT(6, s.olcum_sayisi());
    TEST_ESIT(3, s.hata_sayisi());
    TEST_ESIT(6, adc.okuma_sayisi());
}

void basinc_olcum()
{
    static const std::int32_t ornekler[] = {0x000400, 0xFFFC00, 0x800000, 0x7FFFFF, 0x12FFF000, 0x7F800000};
    AdcKanali adc(ornekler);
    BasincSensoru s(adc);
    TEST_METIN("basinc", s.ad());
    Olcum o = s.olc();
    TEST_KONTROL(o.gecerli);
    TEST_YAKIN(0.25, o.deger, 1e-6);
    TEST_YAKIN(-0.25, s.olc().deger, 1e-6);
    o = s.olc();
    TEST_KONTROL(!o.gecerli);
    TEST_YAKIN(8388607.0 / 4096.0, s.olc().deger, 1e-3);
    TEST_YAKIN(-1.0, s.olc().deger, 1e-6);
    TEST_KONTROL(!s.olc().gecerli);
    TEST_ESIT(2, s.hata_sayisi());
}

void akim_olcum_ve_varsayilan_gecerlilik()
{
    static const std::int32_t ornekler[] = {0x7FFF, 0x8000, 0x12340010, 0, -2};
    AdcKanali adc(ornekler);
    AkimSensoru s(adc);
    TEST_METIN("akim", s.ad());
    TEST_YAKIN(16383.5, s.olc().deger, 1e-3);
    TEST_YAKIN(-16384.0, s.olc().deger, 1e-3);
    TEST_YAKIN(8.0, s.olc().deger, 1e-6);
    const Olcum sifir = s.olc();
    TEST_KONTROL(sifir.gecerli);
    TEST_YAKIN(0.0, sifir.deger, 0.0);
    TEST_YAKIN(-1.0, s.olc().deger, 1e-6);
    TEST_ESIT(5, s.olcum_sayisi());
    TEST_ESIT(0, s.hata_sayisi());
}

void kalibrasyon()
{
    static const std::int32_t ornekler[] = {400};
    AdcKanali adc(ornekler);
    AkimSensoru s(adc);
    s.kalibre_et(10.0f, 2.0f);
    TEST_YAKIN((200.0 - 10.0) * 2.0, s.olc().deger, 1e-4);
    s.kalibre_et(0.0f, 1.0f);
    TEST_YAKIN(200.0, s.olc().deger, 1e-4);

    static const std::int32_t ntc_ornek[] = {2048, 0};
    AdcKanali adc2(ntc_ornek);
    NtcSensoru n(adc2);
    n.kalibre_et(1.5f, 0.5f);
    TEST_YAKIN((ntc_ref(2048) - 1.5) * 0.5, n.olc().deger, 0.01);
    const Olcum g = n.olc();
    TEST_KONTROL(!g.gecerli);
    TEST_YAKIN(0.0, g.deger, 0.0);
}

void ortalama_hesabi()
{
    static const std::int32_t ornekler[] = {4096, 0x800000, 8192, 0x800000};
    AdcKanali adc(ornekler);
    BasincSensoru s(adc);
    const std::optional<float> o = ortalama(s, 4);
    TEST_KONTROL(o.has_value());
    if (o) {
        TEST_YAKIN(1.5, *o, 1e-6);
    }
    TEST_ESIT(4, s.olcum_sayisi());
    TEST_ESIT(2, s.hata_sayisi());

    static const std::int32_t hep_hata[] = {0, 4095};
    AdcKanali adc2(hep_hata);
    NtcSensoru n(adc2);
    TEST_KONTROL(!ortalama(n, 3).has_value());
    TEST_ESIT(3, n.hata_sayisi());
    TEST_KONTROL(!ortalama(n, 0).has_value());
    TEST_ESIT(3, n.olcum_sayisi());
}

void tumunu_olc_sirasi()
{
    // Üç sensör aynı kanalı paylaşıyor: okuma sırası sonuçlardan görülür.
    static const std::int32_t ornekler[] = {2048, 0x000400, 0x7FFF, 0x000800, 3000, 4};
    AdcKanali adc(ornekler);
    NtcSensoru ntc(adc);
    BasincSensoru bas(adc);
    AkimSensoru akim(adc);
    const auto a = tumunu_olc(ntc, bas, akim);
    TEST_KONTROL((std::is_same_v<std::remove_cvref_t<decltype(a)>, std::array<Olcum, 3>>));
    TEST_YAKIN(ntc_ref(2048), a[0].deger, 0.01);
    TEST_YAKIN(0.25, a[1].deger, 1e-6);
    TEST_YAKIN(16383.5, a[2].deger, 1e-3);
    const auto b = tumunu_olc(bas, ntc, akim);
    TEST_YAKIN(0.5, b[0].deger, 1e-6);
    TEST_YAKIN(ntc_ref(3000), b[1].deger, 0.01);
    TEST_YAKIN(2.0, b[2].deger, 1e-6);
    const auto c = tumunu_olc(akim);
    TEST_ESIT(1, c.size());
    TEST_ESIT(6 + 1, adc.okuma_sayisi());
}

void izleme_ozeti()
{
    static const std::int32_t ntc_o[] = {2048, 0, 3000, 1500};
    static const std::int32_t bas_o[] = {4096, 0x800000, 8192};
    static const std::int32_t akim_o[] = {100, -300 & 0xFFFF, 0x10064, 400};
    AdcKanali a1(ntc_o);
    AdcKanali a2(bas_o);
    AdcKanali a3(akim_o);
    NtcSensoru ntc(a1);
    BasincSensoru bas(a2);
    AkimSensoru akim(a3);
    const IzlemeSonucu s = izle(ntc, bas, akim, 5, 100.0f);
    double en = ntc_ref(2048);
    en = std::fmax(en, ntc_ref(3000));
    en = std::fmax(en, ntc_ref(1500));
    TEST_YAKIN(en, s.en_yuksek_sicaklik, 0.01);
    TEST_YAKIN(4.0 / 3.0, s.ortalama_basinc, 1e-5);
    TEST_ESIT(2, s.akim_alarmi);
    TEST_ESIT(3, s.gecersiz);
    TEST_ESIT(5, ntc.olcum_sayisi());
    TEST_ESIT(5, a3.okuma_sayisi());
}

} // namespace

int main()
{
    TEST_CALISTIR(yapi);
    TEST_CALISTIR(kancalar_disaridan_kapali);
    TEST_CALISTIR(ntc_olcum);
    TEST_CALISTIR(basinc_olcum);
    TEST_CALISTIR(akim_olcum_ve_varsayilan_gecerlilik);
    TEST_CALISTIR(kalibrasyon);
    TEST_CALISTIR(ortalama_hesabi);
    TEST_CALISTIR(tumunu_olc_sirasi);
    TEST_CALISTIR(izleme_ozeti);
    return TEST_SONUC();
}
