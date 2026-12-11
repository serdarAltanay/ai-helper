// halka.hpp - tek üretici / tek tüketici (SPSC) kilitsiz halka tampon.
// Üretici bir kesme servis rutini (ör. UART RX), tüketici ana döngü olabilir; host'ta iki iş parçacığı.
#pragma once

#include <atomic>
#include <cstddef>
#include <type_traits>

template <typename T, std::size_t N, typename Indeks = std::size_t>
class SpscHalka {
    static_assert(std::is_unsigned_v<Indeks>, "Indeks isaretsiz olmali");
    static_assert(N >= 2 && (N & (N - 1)) == 0, "N 2'nin kuvveti olmali");

public:
    // Yalnızca üretici çağırır. Doluysa false.
    bool it(const T& deger)
    {
        (void)deger;
        return false; // TODO
    }

    // Yalnızca tüketici çağırır. Boşsa false.
    bool al(T& deger)
    {
        (void)deger;
        return false; // TODO
    }

    // Her iki taraftan çağrılabilir; eşzamanlı kullanımda anlık bir değerdir.
    std::size_t boyut() const
    {
        return 0; // TODO
    }

    bool bos() const { return boyut() == 0; }
    bool dolu() const { return boyut() == N; }
    static constexpr std::size_t kapasite() { return N; }

private:
    // TODO
};
