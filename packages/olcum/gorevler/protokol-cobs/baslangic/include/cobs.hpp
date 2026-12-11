// cobs.hpp - Tutarlı Ek Yük Bayt Doldurma (COBS) kodlama/çözme.
// Seri hatta çerçeveler 0x00 ile ayrılır; COBS çerçeve içinde 0x00 kalmamasını sağlar.
#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>
#include <span>

// n baytlık bir girdinin kodlanmış hâli için gereken en büyük boyut (sınırlayıcı hariç).
constexpr std::size_t cobs_azami_boyut(std::size_t n) { return n + n / 254u + 1u; }

// girdi'yi kodlar ve cikis'a yazar; sondaki 0x00 sınırlayıcısını EKLEMEZ.
// Yazılan bayt sayısını döndürür; cikis yetersizse std::nullopt.
std::optional<std::size_t> cobs_kodla(std::span<const std::uint8_t> girdi, std::span<std::uint8_t> cikis);

// Kodlanmış veriyi (sınırlayıcı olmadan) çözer ve cikis'a yazar; yazılan bayt sayısını döndürür.
// Girdi geçersizse ya da cikis yetersizse std::nullopt.
std::optional<std::size_t> cobs_coz(std::span<const std::uint8_t> girdi, std::span<std::uint8_t> cikis);
