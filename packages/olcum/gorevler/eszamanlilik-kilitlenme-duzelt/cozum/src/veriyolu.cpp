#include "veriyolu.hpp"

#include <cstdio>
#include <utility>

namespace {

void nack_kaydet(Gunluk* gunluk, std::uint8_t adres)
{
    if (gunluk == nullptr) {
        return;
    }
    char mesaj[32];
    std::snprintf(mesaj, sizeof mesaj, "NACK 0x%02X", static_cast<unsigned>(adres));
    gunluk->yaz(mesaj);
}

} // namespace

void Veriyolu::gunluk_bagla(Gunluk* g)
{
    std::lock_guard<std::mutex> kilit(kilit_);
    gunluk_ = g;
}

// Kilit sırası: veriyolu kilidi tutulurken günlük kilidi alınmaz. Günlüğe yazma, veriyolu kilidi
// bırakıldıktan sonra yapılır.
bool Veriyolu::aktar(std::uint8_t adres, std::span<const std::uint8_t> veri)
{
    bool basarili = false;
    Gunluk* gunluk = nullptr;
    {
        std::lock_guard<std::mutex> kilit(kilit_);
        ++aktarim_;
        basarili = cihaz_.aktar(adres, veri);
        gunluk = gunluk_;
    }
    if (!basarili) {
        nack_kaydet(gunluk, adres);
    }
    return basarili;
}

std::size_t Veriyolu::aktar_coklu(std::span<const Paket> paketler)
{
    std::vector<std::uint8_t> nack;
    std::size_t basarili = 0;
    Gunluk* gunluk = nullptr;
    {
        // Paketlerin arasına başka aktarım girmesin diye veriyolu baştan sona kilitli tutulur.
        std::lock_guard<std::mutex> kilit(kilit_);
        for (const Paket& p : paketler) {
            ++aktarim_;
            if (cihaz_.aktar(p.adres, p.veri)) {
                ++basarili;
            } else {
                nack.push_back(p.adres);
            }
        }
        gunluk = gunluk_;
    }
    for (const std::uint8_t adres : nack) {
        nack_kaydet(gunluk, adres);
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

// Kayıtlar kilit altında alınır, veriyolu işlemleri günlük kilidi bırakıldıktan sonra yapılır.
std::size_t Gunluk::bosalt()
{
    std::deque<std::string> yazilacak;
    {
        std::lock_guard<std::mutex> kilit(kilit_);
        yazilacak.swap(kayitlar_);
    }
    for (const std::string& s : yazilacak) {
        yol_.aktar(eeprom_, std::span<const std::uint8_t>(reinterpret_cast<const std::uint8_t*>(s.data()), s.size()));
    }
    return yazilacak.size();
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
