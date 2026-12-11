#include "cobs.hpp"

std::optional<std::size_t> cobs_kodla(std::span<const std::uint8_t> girdi, std::span<std::uint8_t> cikis)
{
    std::size_t yaz = 1;     // sonraki veri baytının yeri
    std::size_t kod_yeri = 0; // geçerli blokun kod baytı
    std::uint8_t kod = 1;
    if (cikis.empty()) {
        return std::nullopt;
    }
    for (std::size_t i = 0; i < girdi.size(); i++) {
        const std::uint8_t b = girdi[i];
        if (b == 0u) {
            cikis[kod_yeri] = kod;
            kod = 1;
            kod_yeri = yaz;
            if (yaz >= cikis.size()) {
                return std::nullopt;
            }
            yaz++;
            continue;
        }
        if (yaz >= cikis.size()) {
            return std::nullopt;
        }
        cikis[yaz++] = b;
        kod++;
        if (kod == 0xFFu) {
            cikis[kod_yeri] = kod;
            kod = 1;
            if (i + 1u == girdi.size()) {
                return yaz; // tam 254'lük blokla biten girdi: ek kod baytı yok
            }
            kod_yeri = yaz;
            if (yaz >= cikis.size()) {
                return std::nullopt;
            }
            yaz++;
        }
    }
    cikis[kod_yeri] = kod;
    return yaz;
}

std::optional<std::size_t> cobs_coz(std::span<const std::uint8_t> girdi, std::span<std::uint8_t> cikis)
{
    if (girdi.empty()) {
        return std::nullopt;
    }
    std::size_t oku = 0;
    std::size_t yaz = 0;
    while (oku < girdi.size()) {
        const std::uint8_t kod = girdi[oku++];
        if (kod == 0u) {
            return std::nullopt;
        }
        const std::size_t adet = kod - 1u;
        if (adet > girdi.size() - oku) {
            return std::nullopt;
        }
        for (std::size_t k = 0; k < adet; k++) {
            const std::uint8_t b = girdi[oku++];
            if (b == 0u || yaz >= cikis.size()) {
                return std::nullopt;
            }
            cikis[yaz++] = b;
        }
        if (kod != 0xFFu && oku < girdi.size()) {
            if (yaz >= cikis.size()) {
                return std::nullopt;
            }
            cikis[yaz++] = 0u;
        }
    }
    return yaz;
}
