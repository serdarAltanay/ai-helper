#pragma once

#include <utility>

namespace ortak {

enum class Hata { Yok, Gecersiz, Tasma, Bulunamadi, Bozuk };

// Değer ya da hata taşıyan küçük sonuç türü.
template <typename T>
class [[nodiscard]] Sonuc {
public:
    Sonuc(T deger) : deger_(std::move(deger)), hata_(Hata::Yok) {}
    Sonuc(Hata hata) : deger_{}, hata_(hata) {}

    explicit operator bool() const noexcept { return hata_ == Hata::Yok; }
    Hata hata() const noexcept { return hata_; }
    const T& deger() const& noexcept { return deger_; }

private:
    T deger_;
    Hata hata_;
};

template <>
class [[nodiscard]] Sonuc<void> {
public:
    Sonuc() = default;
    Sonuc(Hata hata) : hata_(hata) {}

    explicit operator bool() const noexcept { return hata_ == Hata::Yok; }
    Hata hata() const noexcept { return hata_; }

private:
    Hata hata_ = Hata::Yok;
};

} // namespace ortak
