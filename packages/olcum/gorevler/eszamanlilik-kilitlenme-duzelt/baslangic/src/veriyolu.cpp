#include "veriyolu.hpp"

#include <cstdio>

void Veriyolu::gunluk_bagla(Gunluk* g)
{
    std::lock_guard<std::mutex> kilit(kilit_);
    gunluk_ = g;
}

bool Veriyolu::aktar(std::uint8_t adres, std::span<const std::uint8_t> veri)
{
    std::lock_guard<std::mutex> kilit(kilit_);
    ++aktarim_;
    const bool basarili = cihaz_.aktar(adres, veri);
    if (!basarili && (gunluk_ != nullptr)) {
        char mesaj[32];
        std::snprintf(mesaj, sizeof mesaj, "NACK 0x%02X", static_cast<unsigned>(adres));
        gunluk_->yaz(mesaj);
    }
    return basarili;
}

std::size_t Veriyolu::aktar_coklu(std::span<const Paket> paketler)
{
    // Paketlerin arasına başka aktarım girmesin diye veriyolu baştan sona kilitli tutulur.
    std::lock_guard<std::mutex> kilit(kilit_);
    std::size_t basarili = 0;
    for (const Paket& p : paketler) {
        if (aktar(p.adres, p.veri)) {
            ++basarili;
        }
    }
    return basarili;
}

std::uint32_t Veriyolu::aktarim_sayisi() const
{
    std::lock_guard<std::mutex> kilit(kilit_);
    return aktarim_;
}

Gunluk::Gunluk(Veriyolu& yol, std::uint8_t eeprom_adresi, std::size_t kapasite)
    : yol_(yol), eeprom_(eeprom_adresi), kapasite_(kapasite)
{
}

void Gunluk::yaz(std::string_view mesaj)
{
    std::lock_guard<std::mutex> kilit(kilit_);
    if (kayitlar_.size() >= kapasite_) {
        kayitlar_.pop_front();
        ++dusurulen_;
    }
    kayitlar_.emplace_back(mesaj);
}

std::size_t Gunluk::bosalt()
{
    std::lock_guard<std::mutex> kilit(kilit_);
    std::size_t yazilan = 0;
    while (!kayitlar_.empty()) {
        const std::string& s = kayitlar_.front();
        yol_.aktar(eeprom_, std::span<const std::uint8_t>(reinterpret_cast<const std::uint8_t*>(s.data()), s.size()));
        kayitlar_.pop_front();
        ++yazilan;
    }
    return yazilan;
}

std::size_t Gunluk::bekleyen() const
{
    std::lock_guard<std::mutex> kilit(kilit_);
    return kayitlar_.size();
}

std::uint32_t Gunluk::dusurulen() const
{
    std::lock_guard<std::mutex> kilit(kilit_);
    return dusurulen_;
}

std::vector<std::string> Gunluk::kopya() const
{
    std::lock_guard<std::mutex> kilit(kilit_);
    return std::vector<std::string>(kayitlar_.begin(), kayitlar_.end());
}
