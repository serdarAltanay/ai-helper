#include "kanal.hpp"

#include <algorithm>
#include <memory>
#include <utility>

Kanal::Kanal(int no, std::size_t derinlik)
    : no_(no), derinlik_(derinlik), ornekler_(new std::int16_t[derinlik]()), agirliklar_(new float[derinlik])
{
    std::fill_n(agirliklar_, derinlik_, 1.0f);
}

Kanal::~Kanal()
{
    delete[] ornekler_;
    delete[] agirliklar_;
}

Kanal::Kanal(Kanal&& o) noexcept
    : no_(o.no_),
      derinlik_(std::exchange(o.derinlik_, 0)),
      adet_(std::exchange(o.adet_, 0)),
      konum_(std::exchange(o.konum_, 0)),
      ornekler_(std::exchange(o.ornekler_, nullptr)),
      agirliklar_(std::exchange(o.agirliklar_, nullptr))
{
}

void Kanal::ekle(std::int16_t ornek) noexcept
{
    if (derinlik_ == 0) {
        return;
    }
    ornekler_[konum_] = ornek;
    konum_ = (konum_ + 1) % derinlik_;
    if (adet_ < derinlik_) {
        ++adet_;
    }
}

void Kanal::agirlik_ayarla(std::size_t konum, float agirlik) noexcept
{
    if (konum < derinlik_) {
        agirliklar_[konum] = agirlik;
    }
}

float Kanal::ortalama() const noexcept
{
    float toplam = 0.0f;
    float agirlik = 0.0f;
    for (std::size_t i = 0; i < adet_; ++i) {
        toplam += static_cast<float>(ornekler_[i]) * agirliklar_[i];
        agirlik += agirliklar_[i];
    }
    return agirlik > 0.0f ? toplam / agirlik : 0.0f;
}

std::int16_t Kanal::medyan() const
{
    if (adet_ == 0) {
        return 0;
    }
    std::unique_ptr<std::int16_t> kopya(new std::int16_t[adet_]);
    std::copy_n(ornekler_, adet_, kopya.get());
    std::int16_t* const orta = kopya.get() + adet_ / 2;
    std::nth_element(kopya.get(), orta, kopya.get() + adet_);
    return *orta;
}
