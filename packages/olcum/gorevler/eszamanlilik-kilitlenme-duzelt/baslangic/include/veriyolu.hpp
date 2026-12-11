#pragma once

#include <cstddef>
#include <cstdint>
#include <deque>
#include <mutex>
#include <span>
#include <string>
#include <string_view>
#include <vector>

#include "cihaz.hpp"

struct Paket {
    std::uint8_t adres;
    std::span<const std::uint8_t> veri;
};

class Gunluk;

// Birden çok iş parçacığının paylaştığı veriyolu. Cihaza aynı anda tek aktarım gider.
class Veriyolu {
public:
    explicit Veriyolu(SahteCihaz& cihaz) : cihaz_(cihaz) {}

    void gunluk_bagla(Gunluk* g);

    // Başarısız (NACK) aktarımda, bağlı günlüğe "NACK 0x7F" biçiminde bir kayıt yazar.
    bool aktar(std::uint8_t adres, std::span<const std::uint8_t> veri);

    // Paketleri araya başka aktarım girmeden arka arkaya gönderir; başarılı olanların sayısını döndürür.
    std::size_t aktar_coklu(std::span<const Paket> paketler);

    std::uint32_t aktarim_sayisi() const;

private:
    SahteCihaz& cihaz_;
    Gunluk* gunluk_ = nullptr;
    mutable std::mutex kilit_;
    std::uint32_t aktarim_ = 0;
};

// RAM'de tutulan, ara ara EEPROM'a boşaltılan günlük.
class Gunluk {
public:
    Gunluk(Veriyolu& yol, std::uint8_t eeprom_adresi, std::size_t kapasite);

    // Kapasite doluysa en eski kayıt düşürülür.
    void yaz(std::string_view mesaj);

    // Bekleyen kayıtları sırayla, her biri bir aktarım olarak EEPROM'a yazar; yazılan sayısını döndürür.
    // Boşaltma sırasında gelen kayıtlar kaybolmaz (ya bu boşaltmada ya sonrakinde yazılır).
    std::size_t bosalt();

    std::size_t bekleyen() const;
    std::uint32_t dusurulen() const;
    std::vector<std::string> kopya() const;

private:
    Veriyolu& yol_;
    std::uint8_t eeprom_;
    std::size_t kapasite_;
    mutable std::mutex kilit_;
    std::deque<std::string> kayitlar_;
    std::uint32_t dusurulen_ = 0;
};
