// halka.hpp - tek üretici / tek tüketici (SPSC) kilitsiz halka tampon.
// Üretici bir kesme servis rutini (ör. UART RX), tüketici ana döngü olabilir; host'ta iki iş parçacığı.
#pragma once

#include <atomic>
#include <cstddef>
#include <limits>
#include <type_traits>

template <typename T, std::size_t N, typename Indeks = std::size_t>
class SpscHalka {
    static_assert(std::is_unsigned_v<Indeks>, "Indeks isaretsiz olmali");
    static_assert(N >= 2 && (N & (N - 1)) == 0, "N 2'nin kuvveti olmali");
    static_assert(N <= (static_cast<std::size_t>(std::numeric_limits<Indeks>::max()) / 2u) + 1u,
                  "N, Indeks turunun yarisindan buyuk olamaz");

public:
    bool it(const T& deger)
    {
        const Indeks bas = bas_.load(std::memory_order_relaxed);
        const Indeks kuyruk = kuyruk_.load(std::memory_order_acquire);
        if (static_cast<Indeks>(bas - kuyruk) == static_cast<Indeks>(N)) {
            return false;
        }
        tampon_[bas & maske] = deger;
        bas_.store(static_cast<Indeks>(bas + 1u), std::memory_order_release);
        return true;
    }

    bool al(T& deger)
    {
        const Indeks kuyruk = kuyruk_.load(std::memory_order_relaxed);
        const Indeks bas = bas_.load(std::memory_order_acquire);
        if (bas == kuyruk) {
            return false;
        }
        deger = tampon_[kuyruk & maske];
        kuyruk_.store(static_cast<Indeks>(kuyruk + 1u), std::memory_order_release);
        return true;
    }

    std::size_t boyut() const
    {
        const Indeks kuyruk = kuyruk_.load(std::memory_order_acquire);
        const Indeks bas = bas_.load(std::memory_order_acquire);
        return static_cast<Indeks>(bas - kuyruk);
    }

    bool bos() const { return boyut() == 0; }
    bool dolu() const { return boyut() == N; }
    static constexpr std::size_t kapasite() { return N; }

private:
    static constexpr std::size_t maske = N - 1u;
    T tampon_[N]{};
    alignas(64) std::atomic<Indeks> bas_{0};    // üretici yazar
    alignas(64) std::atomic<Indeks> kuyruk_{0}; // tüketici yazar
};
