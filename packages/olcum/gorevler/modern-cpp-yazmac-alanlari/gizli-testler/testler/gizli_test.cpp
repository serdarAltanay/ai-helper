#include <cstdint>
#include <tuple>
#include <type_traits>

#include "test.h"
#include "yazmac.hpp"

namespace {

template <class D, int N>
struct SahteDepo {
    static inline D deger = 0;
    static inline int okuma = 0;
    static inline int yazma = 0;
    static D oku()
    {
        ++okuma;
        return deger;
    }
    static void yaz(D v)
    {
        ++yazma;
        deger = v;
    }
    static void hazirla(D d)
    {
        deger = d;
        okuma = 0;
        yazma = 0;
    }
};

enum class Mod : std::uint32_t { giris = 0, cikis = 1, alternatif = 2, analog = 3 };

using D1 = SahteDepo<std::uint32_t, 1>;
using D2 = SahteDepo<std::uint32_t, 2>;
using D3 = SahteDepo<std::uint16_t, 3>;

using CR = yazmac::Yazmac<D1>;
using EN = yazmac::Alan<CR, 0, 1>;
using MOD = yazmac::Alan<CR, 1, 2, yazmac::Erisim::oku_yaz, Mod>;
using HIZ = yazmac::Alan<CR, 4, 4>;
using CAKISAN = yazmac::Alan<CR, 6, 3>;
using DURUM = yazmac::Alan<CR, 8, 8, yazmac::Erisim::oku>;
using TETIK = yazmac::Alan<CR, 31, 1, yazmac::Erisim::yaz>;

using SR = yazmac::Yazmac<D2>;
using BAYRAK = yazmac::Alan<SR, 0, 32>;
using SR_UST = yazmac::Alan<SR, 16, 16>;

using R16 = yazmac::Yazmac<D3, std::uint16_t>;
using UST = yazmac::Alan<R16, 8, 8>;
using ALT = yazmac::Alan<R16, 0, 8>;
using ORTA = yazmac::Alan<R16, 4, 8>;

template <class... A>
concept yazilabilir = requires(yazmac::Atama<A>... a) { yazmac::yaz(a...); };
template <class A>
concept okunabilir = requires { yazmac::oku<A>(); };
template <class... A>
concept hepsi_okunabilir = requires { yazmac::oku_hepsi<A...>(); };
template <class A, auto V>
concept sabit_kabul = requires { A::template sabit<V>(); };
template <class A, class T>
concept ata_kabul = requires(T t) { A::ata(t); };

void maskeler()
{
    constexpr std::uint32_t m_en = EN::maske;
    constexpr std::uint32_t m_bayrak = BAYRAK::maske;
    TEST_ESIT_HEX(0x1u, m_en);
    TEST_ESIT_HEX(0x6u, MOD::maske);
    TEST_ESIT_HEX(0xF0u, HIZ::maske);
    TEST_ESIT_HEX(0xFF00u, DURUM::maske);
    TEST_ESIT_HEX(0x80000000u, TETIK::maske);
    TEST_ESIT_HEX(0xFFFFFFFFu, m_bayrak);
    TEST_ESIT_HEX(0xFFFF0000u, SR_UST::maske);
    TEST_ESIT_HEX(0xFF00u, UST::maske);
    TEST_ESIT_HEX(0x0FF0u, ORTA::maske);
    TEST_ESIT(1, EN::azami);
    TEST_ESIT(3, MOD::azami);
    TEST_ESIT(15, HIZ::azami);
    TEST_ESIT_HEX(0xFFFFFFFFu, BAYRAK::azami);
    TEST_ESIT(255, UST::azami);
    TEST_KONTROL((std::is_same_v<std::remove_cv_t<decltype(UST::maske)>, std::uint16_t>));
    TEST_KONTROL((std::is_same_v<std::remove_cv_t<decltype(HIZ::maske)>, std::uint32_t>));
}

void atama_degerleri()
{
    constexpr yazmac::Atama<HIZ> a = HIZ::ata(0x1Fu);
    TEST_ESIT_HEX(0xFu, a.ham);
    TEST_ESIT_HEX(0x2u, MOD::ata(Mod::alternatif).ham);
    TEST_ESIT_HEX(9u, HIZ::sabit<9>().ham);
    TEST_ESIT_HEX(0xFFFFFFFFu, BAYRAK::ata(0xFFFFFFFFu).ham);
    TEST_ESIT_HEX(0x34u, UST::ata(0x1234u).ham);
}

void okuma()
{
    D1::hazirla(0xA5C3u | 0x80000000u);
    TEST_ESIT(1, yazmac::oku<EN>());
    TEST_KONTROL(yazmac::oku<MOD>() == Mod::cikis);
    TEST_ESIT(0xC, yazmac::oku<HIZ>());
    TEST_ESIT(0xA5, yazmac::oku<DURUM>());
    TEST_ESIT(4, D1::okuma);
    TEST_ESIT(0, D1::yazma);
    TEST_KONTROL((std::is_same_v<decltype(yazmac::oku<MOD>()), Mod>));
    TEST_KONTROL((std::is_same_v<decltype(yazmac::oku<UST>()), std::uint16_t>));
    D3::hazirla(0xBEEFu);
    TEST_ESIT(0xBE, yazmac::oku<UST>());
    TEST_ESIT(0xEE, yazmac::oku<ORTA>());
    D2::hazirla(0xDEADBEEFu);
    TEST_ESIT_HEX(0xDEADBEEFu, yazmac::oku<BAYRAK>());
    TEST_ESIT_HEX(0xDEADu, yazmac::oku<SR_UST>());
}

void tek_alan_yazma()
{
    D1::hazirla(0xFFFFFFFFu);
    yazmac::yaz(HIZ::ata(0x3u));
    TEST_ESIT_HEX(0xFFFFFF3Fu, D1::deger);
    TEST_ESIT(1, D1::okuma);
    TEST_ESIT(1, D1::yazma);
    D1::hazirla(0u);
    yazmac::yaz(HIZ::ata(0xFFu)); // fazla bitler komşu alanlara taşmamalı
    TEST_ESIT_HEX(0xF0u, D1::deger);
    yazmac::yaz(TETIK::ata(1u));
    TEST_ESIT_HEX(0x800000F0u, D1::deger);
    D3::hazirla(0xFFFFu);
    yazmac::yaz(ORTA::ata(0u));
    TEST_ESIT_HEX(0xF00Fu, D3::deger);
}

void coklu_alan_yazma()
{
    D1::hazirla(0x12345600u);
    yazmac::yaz(EN::ata(1u), MOD::ata(Mod::alternatif), HIZ::sabit<9>());
    TEST_ESIT_HEX(0x12345695u, D1::deger);
    TEST_ESIT(1, D1::okuma);
    TEST_ESIT(1, D1::yazma);
    D1::hazirla(0xFFFFFFFFu);
    yazmac::yaz(HIZ::ata(0u), EN::ata(0u));
    TEST_ESIT_HEX(0xFFFFFF0Eu, D1::deger);
    TEST_ESIT(1, D1::okuma);
}

void tam_kaplama_okumasiz()
{
    D2::hazirla(0xFFFFFFFFu);
    yazmac::yaz(BAYRAK::ata(0x12345678u));
    TEST_ESIT_HEX(0x12345678u, D2::deger);
    TEST_ESIT(0, D2::okuma);
    TEST_ESIT(1, D2::yazma);
    D3::hazirla(0x5555u);
    yazmac::yaz(ALT::ata(0xCDu), UST::ata(0xABu));
    TEST_ESIT_HEX(0xABCDu, D3::deger);
    TEST_ESIT(0, D3::okuma);
    TEST_ESIT(1, D3::yazma);
}

void hepsini_oku()
{
    D1::hazirla(0x00004297u);
    const auto [en, mod, hiz, durum] = yazmac::oku_hepsi<EN, MOD, HIZ, DURUM>();
    TEST_ESIT(1, en);
    TEST_KONTROL(mod == Mod::analog);
    TEST_ESIT(9, hiz);
    TEST_ESIT(0x42, durum);
    TEST_ESIT(1, D1::okuma);
    TEST_KONTROL((std::is_same_v<decltype(yazmac::oku_hepsi<MOD, EN>()), std::tuple<Mod, std::uint32_t>>));
}

void gecerli_kullanimlar_kabul()
{
    TEST_KONTROL((yazilabilir<EN>));
    TEST_KONTROL((yazilabilir<EN, MOD, HIZ>));
    TEST_KONTROL((yazilabilir<TETIK, EN>));
    TEST_KONTROL((yazilabilir<UST, ALT>));
    TEST_KONTROL(okunabilir<DURUM>);
    TEST_KONTROL(okunabilir<MOD>);
    TEST_KONTROL((hepsi_okunabilir<EN, DURUM>));
    TEST_KONTROL((sabit_kabul<HIZ, 15>));
    TEST_KONTROL((sabit_kabul<UST, 255>));
    TEST_KONTROL((ata_kabul<MOD, Mod>));
    TEST_KONTROL((ata_kabul<HIZ, std::uint32_t>));
}

void hatali_kullanimlar_reddedilir()
{
    TEST_KONTROL(!(yazilabilir<DURUM>));         // salt okunur alan
    TEST_KONTROL(!(yazilabilir<EN, DURUM>));
    TEST_KONTROL(!okunabilir<TETIK>);            // salt yazılır alan
    TEST_KONTROL(!(hepsi_okunabilir<EN, TETIK>));
    TEST_KONTROL(!(yazilabilir<EN, BAYRAK>));    // farklı yazmaçlar
    TEST_KONTROL(!(hepsi_okunabilir<EN, BAYRAK>));
    TEST_KONTROL(!(yazilabilir<EN, EN>));        // aynı alan iki kez
    TEST_KONTROL(!(yazilabilir<HIZ, MOD, HIZ>));
    TEST_KONTROL(!(yazilabilir<HIZ, CAKISAN>));  // örtüşen alanlar
    TEST_KONTROL(!(yazilabilir<UST, ORTA>));
    TEST_KONTROL(!(sabit_kabul<HIZ, 16>));       // alana sığmayan sabit
    TEST_KONTROL(!(sabit_kabul<EN, 2>));
    TEST_KONTROL(!(ata_kabul<MOD, std::uint32_t>)); // enum alana ham sayı
    TEST_KONTROL(!(ata_kabul<EN, Mod>));
    TEST_KONTROL(!yazilabilir<>);                // boş yazma
}

} // namespace

int main()
{
    TEST_CALISTIR(maskeler);
    TEST_CALISTIR(atama_degerleri);
    TEST_CALISTIR(okuma);
    TEST_CALISTIR(tek_alan_yazma);
    TEST_CALISTIR(coklu_alan_yazma);
    TEST_CALISTIR(tam_kaplama_okumasiz);
    TEST_CALISTIR(hepsini_oku);
    TEST_CALISTIR(gecerli_kullanimlar_kabul);
    TEST_CALISTIR(hatali_kullanimlar_reddedilir);
    return TEST_SONUC();
}
