#include <array>
#include <cstdint>
#include <cstring>
#include <span>
#include <type_traits>
#include <vector>

#include "crc.hpp"
#include "test.h"

namespace {

inline constexpr crc::Parametre<std::uint32_t> CRC32C{0x1EDC6F41u, 0xFFFFFFFFu, true, true, 0xFFFFFFFFu};
inline constexpr crc::Parametre<std::uint32_t> CRC32_MPEG2{0x04C11DB7u, 0xFFFFFFFFu, false, false, 0u};
inline constexpr crc::Parametre<std::uint32_t> KARISIK32{0x814141ABu, 0x12345678u, false, true, 0u};
inline constexpr crc::Parametre<std::uint16_t> XMODEM{0x1021u, 0u, false, false, 0u};
inline constexpr crc::Parametre<std::uint16_t> KERMIT{0x1021u, 0u, true, true, 0u};
inline constexpr crc::Parametre<std::uint16_t> RIELLO{0x1021u, 0xB2AAu, true, true, 0u};
inline constexpr crc::Parametre<std::uint16_t> KARISIK16{0x1021u, 0x1D0Fu, true, false, 0x00FFu};
inline constexpr crc::Parametre<std::uint8_t> MAXIM{0x31u, 0u, true, true, 0u};
inline constexpr crc::Parametre<std::uint8_t> CRC8_ILK{0x1Du, 0xFDu, false, false, 0xFFu};

constexpr std::array<std::uint8_t, 9> KONTROL{'1', '2', '3', '4', '5', '6', '7', '8', '9'};

// Çalışma zamanı verisi: derleyicinin sabit katlamasını engellemek için kopyalanır.
std::uint8_t g_kontrol[9];
std::vector<std::uint8_t> g_uzun;

void veri_hazirla()
{
    std::memcpy(g_kontrol, KONTROL.data(), sizeof g_kontrol);
    std::uint32_t x = 12345u;
    for (int i = 0; i < 300; ++i) {
        x = x * 1103515245u + 12345u;
        g_uzun.push_back(static_cast<std::uint8_t>((x >> 16) & 0xFFu));
    }
}

template <auto P>
void uc_deger(std::uint32_t kontrol, std::uint32_t bos, std::uint32_t uzun)
{
    TEST_ESIT_HEX(kontrol, crc::hesapla<P>(std::span<const std::uint8_t>(g_kontrol, 9)));
    TEST_ESIT_HEX(bos, crc::hesapla<P>(std::span<const std::uint8_t>()));
    TEST_ESIT_HEX(uzun, crc::hesapla<P>(std::span<const std::uint8_t>(g_uzun)));
}

template <typename L>
concept derleme_zamani = requires { typename std::bool_constant<(static_cast<void>(L{}()), true)>; };

template <typename L>
void sabit_kontrol(std::uint32_t beklenen)
{
    if constexpr (derleme_zamani<L>) {
        constexpr auto v = L{}();
        TEST_ESIT_HEX(beklenen, v);
    } else {
        constexpr bool derleme_zamaninda_hesaplanabildi = false;
        TEST_KONTROL(derleme_zamaninda_hesaplanabildi);
    }
}

void crc32_ailesi()
{
    uc_deger<crc::CRC32>(0xCBF43926u, 0x00000000u, 0x632F0E5Fu);
    uc_deger<CRC32C>(0xE3069283u, 0x00000000u, 0x8BAE792Au);
    uc_deger<CRC32_MPEG2>(0x0376E6E7u, 0xFFFFFFFFu, 0x0302366Cu);
}

void crc16_ailesi()
{
    uc_deger<crc::CRC16_CCITT>(0x29B1u, 0xFFFFu, 0x15B7u);
    uc_deger<crc::CRC16_MODBUS>(0x4B37u, 0xFFFFu, 0xA5EAu);
    uc_deger<XMODEM>(0x31C3u, 0x0000u, 0x7D98u);
    uc_deger<KERMIT>(0x2189u, 0x0000u, 0x8F53u);
}

void crc8_ailesi()
{
    uc_deger<crc::CRC8>(0xF4u, 0x00u, 0x46u);
    uc_deger<MAXIM>(0xA1u, 0x00u, 0x4Cu);
    uc_deger<CRC8_ILK>(0x81u, 0x02u, 0xA1u);
}

void yansimasiz_simetrisiz_baslangic()
{
    // Başlangıç değeri simetrik değil; giriş ve çıkış yansıtması farklı.
    uc_deger<RIELLO>(0x63D0u, 0x554Du, 0xDD97u);
    uc_deger<KARISIK16>(0x4574u, 0x1DF0u, 0x9D00u);
    uc_deger<KARISIK32>(0x05A378E7u, 0x1E6A2C48u, 0xC18351E3u);
}

void tablo_degerleri()
{
    const auto t32 = crc::tablo<crc::CRC32>();
    TEST_ESIT_HEX(0x00000000u, t32[0]);
    TEST_ESIT_HEX(0x77073096u, t32[1]);
    TEST_ESIT_HEX(0xEDB88320u, t32[128]);
    TEST_ESIT_HEX(0x2D02EF8Du, t32[255]);
    const auto tc = crc::tablo<crc::CRC16_CCITT>();
    TEST_ESIT_HEX(0x1021u, tc[1]);
    TEST_ESIT_HEX(0x9188u, tc[128]);
    TEST_ESIT_HEX(0x1EF0u, tc[255]);
    const auto tm = crc::tablo<crc::CRC16_MODBUS>();
    TEST_ESIT_HEX(0xC0C1u, tm[1]);
    TEST_ESIT_HEX(0xA001u, tm[128]);
    const auto tk = crc::tablo<KARISIK32>();
    TEST_ESIT_HEX(0x814141ABu, tk[1]);
    TEST_ESIT_HEX(0x40005999u, tk[128]);
    TEST_ESIT_HEX(0x80006EEEu, tk[255]);
    const auto t8 = crc::tablo<MAXIM>();
    TEST_ESIT_HEX(0x5Eu, t8[1]);
    TEST_ESIT_HEX(0x8Cu, t8[128]);
    TEST_ESIT_HEX(0x35u, t8[255]);
}

void tipler()
{
    TEST_KONTROL((std::is_same_v<decltype(crc::hesapla<crc::CRC8>(std::span<const std::uint8_t>())), std::uint8_t>));
    TEST_KONTROL((std::is_same_v<decltype(crc::hesapla<KERMIT>(std::span<const std::uint8_t>())), std::uint16_t>));
    TEST_KONTROL((std::is_same_v<decltype(crc::tablo<crc::CRC32>()), std::array<std::uint32_t, 256>>));
    TEST_KONTROL((std::is_same_v<decltype(crc::Hesaplayici<RIELLO>{}.deger()), std::uint16_t>));
}

void derleme_zamaninda()
{
    auto a = [] { return crc::hesapla<crc::CRC32>(KONTROL); };
    sabit_kontrol<decltype(a)>(0xCBF43926u);
    auto b = [] { return crc::hesapla<RIELLO>(KONTROL); };
    sabit_kontrol<decltype(b)>(0x63D0u);
    auto c = [] { return crc::hesapla<CRC8_ILK>(KONTROL); };
    sabit_kontrol<decltype(c)>(0x81u);
    auto d = [] { return crc::tablo<CRC32C>()[1]; };
    sabit_kontrol<decltype(d)>(0xF26B8303u);
    auto e = [] {
        crc::Hesaplayici<KARISIK32> h;
        h.ekle(std::span<const std::uint8_t>(KONTROL).first(4));
        h.ekle(std::span<const std::uint8_t>(KONTROL).subspan(4));
        return h.deger();
    };
    sabit_kontrol<decltype(e)>(0x05A378E7u);
}

template <auto P>
void parca_parca(std::size_t parca)
{
    crc::Hesaplayici<P> h;
    const std::span<const std::uint8_t> s(g_uzun);
    for (std::size_t i = 0; i < s.size(); i += parca) {
        h.ekle(s.subspan(i, (s.size() - i < parca) ? s.size() - i : parca));
    }
    const auto ilk = h.deger();
    TEST_ESIT_HEX(crc::hesapla<P>(s), ilk);
    TEST_ESIT_HEX(ilk, h.deger());
}

void artimli()
{
    parca_parca<crc::CRC32>(1);
    parca_parca<crc::CRC32>(7);
    parca_parca<RIELLO>(64);
    parca_parca<KARISIK16>(13);
    parca_parca<CRC8_ILK>(5);

    crc::Hesaplayici<crc::CRC16_CCITT> h;
    TEST_ESIT_HEX(0xFFFFu, h.deger());
    h.ekle(std::span<const std::uint8_t>(g_kontrol, 9));
    TEST_ESIT_HEX(0x29B1u, h.deger());
    h.sifirla();
    TEST_ESIT_HEX(0xFFFFu, h.deger());
    h.ekle(std::span<const std::uint8_t>(g_kontrol, 9));
    TEST_ESIT_HEX(0x29B1u, h.deger());

    crc::Hesaplayici<RIELLO> r;
    r.ekle(std::span<const std::uint8_t>(g_kontrol, 9));
    r.sifirla();
    TEST_ESIT_HEX(0x554Du, r.deger());
}

} // namespace

int main()
{
    veri_hazirla();
    TEST_CALISTIR(crc32_ailesi);
    TEST_CALISTIR(crc16_ailesi);
    TEST_CALISTIR(crc8_ailesi);
    TEST_CALISTIR(yansimasiz_simetrisiz_baslangic);
    TEST_CALISTIR(tablo_degerleri);
    TEST_CALISTIR(tipler);
    TEST_CALISTIR(derleme_zamaninda);
    TEST_CALISTIR(artimli);
    return TEST_SONUC();
}
