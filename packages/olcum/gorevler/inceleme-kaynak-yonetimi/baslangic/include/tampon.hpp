#pragma once

#include <cstddef>
#include <cstdint>
#include <utility>

// Yığında ayrılan, sıfırla başlatılmış sabit boyutlu bayt tamponu. Tek sahiplidir.
class HamTampon {
public:
    explicit HamTampon(std::size_t boyut) : veri_(new std::uint8_t[boyut]()), boyut_(boyut) {}
    ~HamTampon() { delete[] veri_; }

    HamTampon(const HamTampon&) = default;
    HamTampon& operator=(const HamTampon&) = delete;

    HamTampon(HamTampon&& o) noexcept : veri_(std::exchange(o.veri_, nullptr)), boyut_(std::exchange(o.boyut_, 0)) {}
    HamTampon& operator=(HamTampon&& o) noexcept
    {
        if (this != &o) {
            delete[] veri_;
            veri_ = std::exchange(o.veri_, nullptr);
            boyut_ = std::exchange(o.boyut_, 0);
        }
        return *this;
    }

    std::uint8_t* veri() noexcept { return veri_; }
    const std::uint8_t* veri() const noexcept { return veri_; }
    std::size_t boyut() const noexcept { return boyut_; }

private:
    std::uint8_t* veri_;
    std::size_t boyut_;
};
