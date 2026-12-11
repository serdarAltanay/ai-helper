#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>
#include <protokol/cerceve.h>
#include <span>
#include <string>
#include <string_view>
#include <vector>

#include <ortak/sonuc.hpp>

namespace ayar {

inline constexpr std::uint8_t KOMUT_AYAR_DOKUMU = 0x30;
inline constexpr std::size_t AZAMI_KAYIT = 16;
inline constexpr std::size_t AZAMI_ANAHTAR = 15;

struct Kayit {
    std::string anahtar;
    std::int32_t deger;
};

// Anahtar: 1..AZAMI_ANAHTAR karakter, [a-z0-9_]. Kayıtlar ekleme sırasını korur.
class Depo {
public:
    ortak::Sonuc<void> ayarla(std::string_view anahtar, std::int32_t deger);
    std::optional<std::int32_t> al(std::string_view anahtar) const;

    // Kayıtları "anahtar=deger;" dizisi olarak tek bir KOMUT_AYAR_DOKUMU çerçevesine yazar.
    // Metin PROTOKOL_AZAMI_YUK'a sığmazsa Hata::Tasma.
    ortak::Sonuc<cerceve_t> cerceveye_yaz() const;
    // Çerçevedeki kayıtları depoya uygular (mevcutları günceller, yenileri ekler).
    ortak::Sonuc<void> cerceveden_oku(const cerceve_t& c);

    std::span<const Kayit> kayitlar() const noexcept { return kayitlar_; }

private:
    std::vector<Kayit> kayitlar_;
};

} // namespace ayar
