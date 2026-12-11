#pragma once

#include <cstddef>
#include <cstdint>

// Bir ölçüm kanalı: son `derinlik` örneği halka tamponda tutar, ağırlıklı ortalama ve medyan verir.
// Ağırlıklar başlangıçta 1'dir.
class Kanal {
public:
    Kanal(int no, std::size_t derinlik);
    ~Kanal();

    Kanal(Kanal&& o) noexcept;
    Kanal(const Kanal&) = delete;
    Kanal& operator=(const Kanal&) = delete;
    Kanal& operator=(Kanal&&) = delete;

    int no() const noexcept { return no_; }
    void ekle(std::int16_t ornek) noexcept;
    void agirlik_ayarla(std::size_t konum, float agirlik) noexcept;
    float ortalama() const noexcept; // örnek yoksa 0
    std::int16_t medyan() const;     // örnek yoksa 0; çift sayıda örnekte üstteki orta değer

private:
    int no_;
    std::size_t derinlik_;
    std::size_t adet_ = 0;
    std::size_t konum_ = 0;
    std::int16_t* ornekler_;
    float* agirliklar_;
};
