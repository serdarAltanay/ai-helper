#pragma once

#include <cstddef>
#include <cstdint>
#include <span>

// Sahte ADC kanalı: her okumada sıradaki örneği verir, sona gelince başa döner.
class AdcKanali {
public:
    explicit AdcKanali(std::span<const std::int32_t> ornekler) : ornekler_(ornekler) {}

    std::int32_t oku()
    {
        ++okuma_;
        if (ornekler_.empty()) {
            return 0;
        }
        const std::int32_t v = ornekler_[konum_ % ornekler_.size()];
        ++konum_;
        return v;
    }

    std::size_t okuma_sayisi() const { return okuma_; }

private:
    std::span<const std::int32_t> ornekler_;
    std::size_t konum_ = 0;
    std::size_t okuma_ = 0;
};
