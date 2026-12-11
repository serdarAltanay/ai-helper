#pragma once

#include <atomic>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <mutex>
#include <span>
#include <vector>

// I2C veriyolunun ucundaki donanımın benzetimi. Aynı anda yalnızca bir aktarım yapılabilir;
// üst üste binen aktarımlar "çakışma" olarak sayılır.
class SahteCihaz {
public:
    static constexpr std::uint8_t NACK_ADRESI = 0x7F;

    struct Kayit {
        std::uint8_t adres;
        std::vector<std::uint8_t> veri;
    };

    explicit SahteCihaz(std::chrono::microseconds gecikme = std::chrono::microseconds(20)) : gecikme_(gecikme) {}

    // Aktarım süresince meşgul kalır. NACK_ADRESI'ne yapılan aktarım başarısız olur.
    bool aktar(std::uint8_t adres, std::span<const std::uint8_t> veri)
    {
        if (mesgul_.exchange(true)) {
            cakisma_.fetch_add(1);
        }
        const auto bitis = std::chrono::steady_clock::now() + gecikme_;
        while (std::chrono::steady_clock::now() < bitis) {
        }
        {
            std::lock_guard<std::mutex> g(kilit_);
            kayit_.push_back(Kayit{adres, std::vector<std::uint8_t>(veri.begin(), veri.end())});
        }
        mesgul_.store(false);
        return adres != NACK_ADRESI;
    }

    std::uint32_t cakisma() const { return cakisma_.load(); }

    std::vector<Kayit> kayitlar() const
    {
        std::lock_guard<std::mutex> g(kilit_);
        return kayit_;
    }

private:
    std::chrono::microseconds gecikme_;
    std::atomic<bool> mesgul_{false};
    std::atomic<std::uint32_t> cakisma_{0};
    mutable std::mutex kilit_;
    std::vector<Kayit> kayit_;
};
