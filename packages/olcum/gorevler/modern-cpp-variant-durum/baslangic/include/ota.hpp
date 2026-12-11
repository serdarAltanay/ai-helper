#pragma once

#include <cstdint>
#include <span>

#include "ota_tipler.hpp"

namespace ota {

class Guncelleyici {
public:
    // hedef: imajın yazılacağı alan (benzetilmiş flash). Kapasitesi hedef.size() bayttır.
    Guncelleyici(std::uint32_t mevcut_surum, std::span<std::uint8_t> hedef);

    void isle(const Olay& olay);

    const Durum& durum() const { return durum_; }
    std::uint32_t mevcut_surum() const { return mevcut_surum_; }
    std::uint32_t reddedilen() const { return reddedilen_; }

private:
    std::uint32_t mevcut_surum_;
    std::span<std::uint8_t> hedef_;
    Durum durum_;
    std::uint32_t reddedilen_ = 0;
};

// "bosta", "indiriliyor", "hazir", "basarisiz"
const char* durum_adi(const Durum& d);

} // namespace ota
