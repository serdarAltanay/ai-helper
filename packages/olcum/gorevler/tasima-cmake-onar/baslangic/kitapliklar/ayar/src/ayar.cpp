#include "ayar/ayar.hpp"

#include <algorithm>
#include <charconv>

namespace ayar {

namespace {

bool gecerli_anahtar(std::string_view a)
{
    if (a.empty() || a.size() > AZAMI_ANAHTAR) {
        return false;
    }
    return std::ranges::all_of(a, [](char c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_'; });
}

} // namespace

ortak::Sonuc<void> Depo::ayarla(std::string_view anahtar, std::int32_t deger)
{
    if (!gecerli_anahtar(anahtar)) {
        return ortak::Hata::Gecersiz;
    }
    for (Kayit& k : kayitlar_) {
        if (k.anahtar == anahtar) {
            k.deger = deger;
            return {};
        }
    }
    if (kayitlar_.size() == AZAMI_KAYIT) {
        return ortak::Hata::Tasma;
    }
    kayitlar_.push_back(Kayit{std::string(anahtar), deger});
    return {};
}

std::optional<std::int32_t> Depo::al(std::string_view anahtar) const
{
    for (const Kayit& k : kayitlar_) {
        if (k.anahtar == anahtar) {
            return k.deger;
        }
    }
    return std::nullopt;
}

ortak::Sonuc<cerceve_t> Depo::cerceveye_yaz() const
{
    std::string metin;
    for (const Kayit& k : kayitlar_) {
        metin += k.anahtar;
        metin += '=';
        metin += std::to_string(k.deger);
        metin += ';';
    }
    cerceve_t c{};
    if (protokol_cerceve_kur(&c, KOMUT_AYAR_DOKUMU, reinterpret_cast<const std::uint8_t*>(metin.data()), metin.size()) != 0) {
        return ortak::Hata::Tasma;
    }
    return c;
}

ortak::Sonuc<void> Depo::cerceveden_oku(const cerceve_t& c)
{
    if (c.komut != KOMUT_AYAR_DOKUMU || c.uz > PROTOKOL_AZAMI_YUK) {
        return ortak::Hata::Bozuk;
    }
    const std::string_view metin(reinterpret_cast<const char*>(c.yuk), c.uz);
    std::vector<Kayit> yeni;
    std::size_t i = 0;
    while (i < metin.size()) {
        const std::size_t esit = metin.find('=', i);
        const std::size_t son = metin.find(';', i);
        if (esit == std::string_view::npos || son == std::string_view::npos || esit > son) {
            return ortak::Hata::Bozuk;
        }
        const std::string_view anahtar = metin.substr(i, esit - i);
        std::int32_t deger = 0;
        const auto [p, hata] = std::from_chars(metin.data() + esit + 1, metin.data() + son, deger);
        if (hata != std::errc{} || p != metin.data() + son || !gecerli_anahtar(anahtar)) {
            return ortak::Hata::Bozuk;
        }
        yeni.push_back(Kayit{std::string(anahtar), deger});
        i = son + 1;
    }
    for (const Kayit& k : yeni) {
        if (!ayarla(k.anahtar, k.deger)) {
            return ortak::Hata::Tasma;
        }
    }
    return {};
}

} // namespace ayar
