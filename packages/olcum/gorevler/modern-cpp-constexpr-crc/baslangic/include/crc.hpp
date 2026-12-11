#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>

namespace crc {

// Rocksoft/Williams modeli parametreleri. Genişlik T'nin bit sayısıdır (uint8_t, uint16_t, uint32_t).
template <typename T>
struct Parametre {
    T polinom;          // en üst bit hariç, normal (MSB-ilk) gösterim
    T baslangic;        // kaydedicinin başlangıç değeri (normal gösterim)
    bool giris_yansit;  // her giriş baytı LSB-ilk işlenir
    bool cikis_yansit;  // son kaydedici değeri, son_xor'dan önce bit sırası ters çevrilir
    T son_xor;
};

inline constexpr Parametre<std::uint32_t> CRC32{0x04C11DB7u, 0xFFFFFFFFu, true, true, 0xFFFFFFFFu};
inline constexpr Parametre<std::uint16_t> CRC16_CCITT{0x1021u, 0xFFFFu, false, false, 0x0000u};
inline constexpr Parametre<std::uint16_t> CRC16_MODBUS{0x8005u, 0xFFFFu, true, true, 0x0000u};
inline constexpr Parametre<std::uint8_t> CRC8{0x07u, 0x00u, false, false, 0x00u};

template <auto P>
using deger_t = decltype(P.polinom);

// Bayt başına bir arama yapan algoritmanın tablosu.
template <auto P>
constexpr std::array<deger_t<P>, 256> tablo()
{
    // TODO
    return {};
}

// Artımlı hesaplayıcı.
template <auto P>
class Hesaplayici {
public:
    constexpr Hesaplayici() = default;

    constexpr void ekle(std::span<const std::uint8_t> veri)
    {
        // TODO
        (void)veri;
    }

    constexpr deger_t<P> deger() const
    {
        // TODO
        return 0;
    }

    constexpr void sifirla()
    {
        // TODO
    }
};

template <auto P>
constexpr deger_t<P> hesapla(std::span<const std::uint8_t> veri)
{
    // TODO
    (void)veri;
    return 0;
}

} // namespace crc
