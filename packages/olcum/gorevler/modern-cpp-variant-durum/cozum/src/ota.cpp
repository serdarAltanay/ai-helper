#include "ota.hpp"

#include <cstring>
#include <optional>

namespace ota {

namespace {

template <class... F>
struct Ziyaretci : F... {
    using F::operator()...;
};
template <class... F>
Ziyaretci(F...) -> Ziyaretci<F...>;

std::uint32_t crc32_ekle(std::uint32_t kayit, std::span<const std::uint8_t> veri)
{
    for (const std::uint8_t b : veri) {
        kayit ^= b;
        for (int i = 0; i < 8; ++i) {
            kayit = ((kayit & 1u) != 0u) ? ((kayit >> 1) ^ 0xEDB88320u) : (kayit >> 1);
        }
    }
    return kayit;
}

struct Gecis {
    std::optional<Durum> yeni; // boşsa durum değişmez
    bool reddedildi = false;
};

const Gecis degismez{};
const Gecis red{std::nullopt, true};

} // namespace

Guncelleyici::Guncelleyici(std::uint32_t mevcut_surum, std::span<std::uint8_t> hedef)
    : mevcut_surum_(mevcut_surum), hedef_(hedef), durum_(Bosta{})
{
}

void Guncelleyici::isle(const Olay& olay)
{
    const auto basla = [this](const Basla& b) -> Gecis {
        if ((b.toplam == 0u) || (b.toplam > hedef_.size())) {
            return {Basarisiz{Hata::boyut_gecersiz}};
        }
        if (b.surum <= mevcut_surum_) {
            return {Basarisiz{Hata::eski_surum}};
        }
        return {Indiriliyor{b.surum, b.toplam, 0u, b.beklenen_crc, 0xFFFFFFFFu}};
    };

    const Gecis g = std::visit(
        Ziyaretci{
            [&](const Bosta&, const Basla& b) { return basla(b); },
            [&](const Basarisiz&, const Basla& b) { return basla(b); },
            [&](const Indiriliyor& d, const Parca& p) -> Gecis {
                const std::size_t n = p.veri.size();
                if (n == 0u) {
                    return degismez;
                }
                if (p.ofset < d.alinan) {
                    if (n <= static_cast<std::size_t>(d.alinan - p.ofset)) {
                        return degismez; // tamamen tekrar gönderilmiş parça
                    }
                    return {Basarisiz{Hata::sira_disi}};
                }
                if (p.ofset != d.alinan) {
                    return {Basarisiz{Hata::sira_disi}};
                }
                if (n > static_cast<std::size_t>(d.toplam - d.alinan)) {
                    return {Basarisiz{Hata::tasma}};
                }
                std::memcpy(hedef_.data() + d.alinan, p.veri.data(), n);
                Indiriliyor y = d;
                y.alinan += static_cast<std::uint32_t>(n);
                y.crc_kaydi = crc32_ekle(d.crc_kaydi, p.veri);
                return {y};
            },
            [](const Indiriliyor& d, const Bitir&) -> Gecis {
                if (d.alinan != d.toplam) {
                    return red;
                }
                if ((d.crc_kaydi ^ 0xFFFFFFFFu) != d.beklenen_crc) {
                    return {Basarisiz{Hata::crc_uyusmuyor}};
                }
                return {Hazir{d.surum}};
            },
            [](const Indiriliyor&, const ZamanAsimi&) -> Gecis { return {Basarisiz{Hata::zaman_asimi}}; },
            [](const auto&, const ZamanAsimi&) -> Gecis { return degismez; },
            [this](const Hazir& h, const Uygula&) -> Gecis {
                mevcut_surum_ = h.surum;
                return {Bosta{}};
            },
            [](const Bosta&, const Iptal&) -> Gecis { return degismez; },
            [](const auto&, const Iptal&) -> Gecis { return {Bosta{}}; },
            [](const auto&, const auto&) -> Gecis { return red; },
        },
        durum_, olay);

    if (g.reddedildi) {
        ++reddedilen_;
    }
    if (g.yeni) {
        durum_ = *g.yeni;
    }
}

const char* durum_adi(const Durum& d)
{
    return std::visit(Ziyaretci{
                          [](const Bosta&) { return "bosta"; },
                          [](const Indiriliyor&) { return "indiriliyor"; },
                          [](const Hazir&) { return "hazir"; },
                          [](const Basarisiz&) { return "basarisiz"; },
                      },
                      d);
}

} // namespace ota
