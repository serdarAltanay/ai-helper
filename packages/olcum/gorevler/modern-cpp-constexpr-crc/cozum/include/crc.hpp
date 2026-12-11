#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
#include <type_traits>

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

namespace detay {

template <typename T>
inline constexpr bool desteklenen_v =
    std::is_same_v<T, std::uint8_t> || std::is_same_v<T, std::uint16_t> || std::is_same_v<T, std::uint32_t>;

template <typename T>
constexpr T yansit(T v)
{
    T sonuc = 0;
    for (unsigned i = 0; i < sizeof(T) * 8u; ++i) {
        sonuc = static_cast<T>((sonuc << 1) | ((v >> i) & 1u));
    }
    return sonuc;
}

} // namespace detay

// Bayt başına bir arama yapan algoritmanın tablosu.
template <auto P>
constexpr std::array<deger_t<P>, 256> tablo()
{
    using T = deger_t<P>;
    static_assert(detay::desteklenen_v<T>, "yalnizca 8, 16 ve 32 bit CRC desteklenir");
    constexpr unsigned genislik = sizeof(T) * 8u;
    constexpr T tepe = static_cast<T>(T{1} << (genislik - 1u));

    std::array<T, 256> t{};
    for (unsigned i = 0; i < 256u; ++i) {
        if constexpr (P.giris_yansit) {
            const T yp = detay::yansit(P.polinom);
            T c = static_cast<T>(i);
            for (int b = 0; b < 8; ++b) {
                c = (c & 1u) ? static_cast<T>((c >> 1) ^ yp) : static_cast<T>(c >> 1);
            }
            t[i] = c;
        } else {
            T c = static_cast<T>(static_cast<T>(i) << (genislik - 8u));
            for (int b = 0; b < 8; ++b) {
                c = (c & tepe) ? static_cast<T>((c << 1) ^ P.polinom) : static_cast<T>(c << 1);
            }
            t[i] = c;
        }
    }
    return t;
}

// Derleme zamanında bir kez üretilen tablo.
template <auto P>
inline constexpr std::array<deger_t<P>, 256> tablo_v = tablo<P>();

// Artımlı hesaplayıcı.
template <auto P>
class Hesaplayici {
    using T = deger_t<P>;
    static constexpr unsigned genislik = sizeof(T) * 8u;

    static constexpr T ilk_deger()
    {
        return P.giris_yansit ? detay::yansit(P.baslangic) : P.baslangic;
    }

public:
    constexpr Hesaplayici() = default;

    constexpr void ekle(std::span<const std::uint8_t> veri)
    {
        for (const std::uint8_t b : veri) {
            if constexpr (P.giris_yansit) {
                kayit_ = static_cast<T>((kayit_ >> 8) ^ tablo_v<P>[(kayit_ ^ b) & 0xFFu]);
            } else {
                kayit_ = static_cast<T>((kayit_ << 8) ^ tablo_v<P>[((kayit_ >> (genislik - 8u)) ^ b) & 0xFFu]);
            }
        }
    }

    constexpr T deger() const
    {
        T r = kayit_;
        if constexpr (P.giris_yansit != P.cikis_yansit) {
            r = detay::yansit(r);
        }
        return static_cast<T>(r ^ P.son_xor);
    }

    constexpr void sifirla() { kayit_ = ilk_deger(); }

private:
    T kayit_ = ilk_deger();
};

template <auto P>
constexpr deger_t<P> hesapla(std::span<const std::uint8_t> veri)
{
    Hesaplayici<P> h;
    h.ekle(veri);
    return h.deger();
}

} // namespace crc
