#pragma once

#include <cstdint>
#include <span>
#include <variant>

namespace ota {

enum class Hata : std::uint8_t {
    boyut_gecersiz,
    eski_surum,
    sira_disi,
    tasma,
    crc_uyusmuyor,
    zaman_asimi,
};

// Durumlar
struct Bosta {};
struct Indiriliyor {
    std::uint32_t surum;
    std::uint32_t toplam;        // beklenen imaj boyutu (bayt)
    std::uint32_t alinan;        // şimdiye kadar sırayla alınan bayt sayısı
    std::uint32_t beklenen_crc;  // Basla ile bildirilen CRC-32
    std::uint32_t crc_kaydi;     // iç kullanım: çalışan CRC hesabı (biçimi uygulamaya bağlı)
};
struct Hazir {
    std::uint32_t surum;
};
struct Basarisiz {
    Hata neden;
};
using Durum = std::variant<Bosta, Indiriliyor, Hazir, Basarisiz>;

// Olaylar
struct Basla {
    std::uint32_t surum;
    std::uint32_t toplam;
    std::uint32_t beklenen_crc;
};
struct Parca {
    std::uint32_t ofset;
    std::span<const std::uint8_t> veri;
};
struct Bitir {};
struct Iptal {};
struct ZamanAsimi {};
struct Uygula {};
using Olay = std::variant<Basla, Parca, Bitir, Iptal, ZamanAsimi, Uygula>;

} // namespace ota
