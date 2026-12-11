#pragma once

#include <bit>
#include <cstdint>
#include <limits>
#include <tuple>
#include <type_traits>

namespace yazmac {

enum class Erisim { oku, yaz, oku_yaz };

// Depo: yazmacın fiziksel erişimini sağlayan tip.
//   static deger_t oku();
//   static void yaz(deger_t);
// (Hedefte volatile bir adres, testte sahte bir depo olur.)
template <class Depo, class Deger = std::uint32_t>
struct Yazmac {
    static_assert(std::is_unsigned_v<Deger>, "yazmac degeri isaretsiz olmali");
    using depo = Depo;
    using deger_t = Deger;
};

// Bir alana yazılacak değer. ham: konumuna kaydırılmamış, alan genişliğine göre maskelenmiş değer.
template <class A>
struct Atama {
    typename A::deger_t ham;
};

namespace detay {

template <class D, unsigned G>
constexpr D azami_hesapla()
{
    constexpr unsigned bit = std::numeric_limits<D>::digits;
    return static_cast<D>(std::numeric_limits<D>::max() >> (bit - G));
}

} // namespace detay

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

    static_assert(Genislik >= 1u, "alan en az 1 bit olmali");
    static_assert(Konum + Genislik <= std::numeric_limits<deger_t>::digits, "alan yazmacin disina tasiyor");

    static constexpr deger_t azami = detay::azami_hesapla<deger_t, Genislik>();
    static constexpr deger_t maske = static_cast<deger_t>(azami << Konum);

    static constexpr Atama<Alan> ata(Tip deger)
    {
        return {static_cast<deger_t>(static_cast<deger_t>(deger) & azami)};
    }

    template <deger_t V>
        requires(V <= azami)
    static constexpr Atama<Alan> sabit()
    {
        return {V};
    }
};

namespace detay {

template <class A>
concept okunur = (A::erisim != Erisim::yaz);

template <class A>
concept yazilir = (A::erisim != Erisim::oku);

template <class A, class... B>
inline constexpr bool ayni_yazmac_v = (std::is_same_v<typename A::yazmac, typename B::yazmac> && ...);

template <class A, class... B>
constexpr bool benzersiz()
{
    if constexpr (sizeof...(B) == 0) {
        return true;
    } else {
        return (!std::is_same_v<A, B> && ...) && benzersiz<B...>();
    }
}

template <class A, class... B>
constexpr bool cakismasiz()
{
    using D = typename A::deger_t;
    const D birlesim = static_cast<D>((A::maske | ... | B::maske));
    return (std::popcount(A::maske) + ... + std::popcount(B::maske)) == std::popcount(birlesim);
}

template <class A>
typename A::tip cikar(typename A::deger_t d)
{
    return static_cast<typename A::tip>(static_cast<typename A::deger_t>((d & A::maske) >> A::konum));
}

template <class A>
typename A::deger_t yerlestir(Atama<A> a)
{
    return static_cast<typename A::deger_t>(a.ham << A::konum);
}

} // namespace detay

template <class A>
    requires detay::okunur<A>
typename A::tip oku()
{
    return detay::cikar<A>(A::yazmac::depo::oku());
}

// Aynı yazmacın, birbiriyle çakışmayan, yazılabilir alanlarını tek yazmayla yazar. Alanlar tüm yazmacı
// kaplıyorsa okuma yapılmaz; kaplamıyorsa bir okuma-değiştirme-yazma yapılır.
template <class A, class... B>
    requires detay::yazilir<A> && (detay::yazilir<B> && ...) && detay::ayni_yazmac_v<A, B...> &&
             (detay::benzersiz<A, B...>()) && (detay::cakismasiz<A, B...>())
void yaz(Atama<A> a, Atama<B>... b)
{
    using Y = typename A::yazmac;
    using D = typename Y::deger_t;
    constexpr D toplam_maske = static_cast<D>((A::maske | ... | B::maske));
    const D yeni = static_cast<D>((detay::yerlestir(a) | ... | detay::yerlestir(b)));
    if constexpr (toplam_maske == std::numeric_limits<D>::max()) {
        Y::depo::yaz(yeni);
    } else {
        Y::depo::yaz(static_cast<D>((Y::depo::oku() & static_cast<D>(~toplam_maske)) | yeni));
    }
}

// Aynı yazmacın okunabilir alanlarını tek okumayla okur.
template <class A, class... B>
    requires detay::okunur<A> && (detay::okunur<B> && ...) && detay::ayni_yazmac_v<A, B...>
std::tuple<typename A::tip, typename B::tip...> oku_hepsi()
{
    const typename A::deger_t d = A::yazmac::depo::oku();
    return {detay::cikar<A>(d), detay::cikar<B>(d)...};
}

} // namespace yazmac
