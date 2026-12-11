#pragma once

#include <cstdint>
#include <tuple>

namespace yazmac {

enum class Erisim { oku, yaz, oku_yaz };

// Depo: yazmacın fiziksel erişimini sağlayan tip.
//   static deger_t oku();
//   static void yaz(deger_t);
// (Hedefte volatile bir adres, testte sahte bir depo olur.)
template <class Depo, class Deger = std::uint32_t>
struct Yazmac {
    using depo = Depo;
    using deger_t = Deger;
};

// Bir alana yazılacak değer. ham: konumuna kaydırılmamış, alan genişliğine göre maskelenmiş değer.
template <class A>
struct Atama {
    typename A::deger_t ham;
};

// Y yazmacında Konum. bitten başlayan Genislik bitlik alan. Tip: oku()'nun döndürdüğü ve ata()'nın
// aldığı tip (ör. bir enum class).
template <class Y, unsigned Konum, unsigned Genislik, Erisim E = Erisim::oku_yaz, class Tip = typename Y::deger_t>
struct Alan {
    using yazmac = Y;
    using deger_t = typename Y::deger_t;
    using tip = Tip;
    static constexpr unsigned konum = Konum;
    static constexpr unsigned genislik = Genislik;
    static constexpr Erisim erisim = E;

    static constexpr deger_t maske = 0; // TODO
    static constexpr deger_t azami = 0; // TODO

    static constexpr Atama<Alan> ata(Tip deger)
    {
        // TODO
        (void)deger;
        return {0};
    }

    template <deger_t V>
    static constexpr Atama<Alan> sabit()
    {
        // TODO
        return {0};
    }
};

template <class A>
typename A::tip oku()
{
    // TODO
    return typename A::tip{};
}

template <class... A>
void yaz(Atama<A>... atamalar)
{
    // TODO
    ((void)atamalar, ...);
}

template <class... A>
std::tuple<typename A::tip...> oku_hepsi()
{
    // TODO
    return {};
}

} // namespace yazmac
