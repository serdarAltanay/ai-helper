#pragma once

#include <cmath>
#include <concepts>
#include <cstddef>
#include <limits>
#include <optional>
#include <ranges>
#include <span>
#include <type_traits>
#include <utility>
#include <vector>

namespace sinyal {

template <class T>
concept Ornek = std::is_arithmetic_v<T> && !std::same_as<std::remove_cv_t<T>, bool>;

template <class R>
concept OrnekAraligi = std::ranges::input_range<R> && Ornek<std::ranges::range_value_t<R>>;

template <class T>
concept TamsayiHedef = std::integral<T> && Ornek<T>;

// Geçerli örneklerin ortalaması; boş aralıkta boş. Tek geçişli aralıklarla da çalışır.
template <OrnekAraligi R>
std::optional<double> ortalama(R&& r)
{
    double toplam = 0.0;
    std::size_t adet = 0;
    for (auto&& x : r) {
        toplam += static_cast<double>(x);
        ++adet;
    }
    if (adet == 0u) {
        return std::nullopt;
    }
    return toplam / static_cast<double>(adet);
}

// Serpiştirilmiş örneklerden k. kanalı tembel bir görünüm olarak verir: s[k], s[k+n], s[k+2n], ...
template <Ornek T>
auto kanal(std::span<const T> serpistirilmis, std::size_t kanal_sayisi, std::size_t k)
{
    std::size_t adet = 0;
    if ((kanal_sayisi != 0u) && (k < kanal_sayisi) && (k < serpistirilmis.size())) {
        adet = (serpistirilmis.size() - k + kanal_sayisi - 1u) / kanal_sayisi;
    }
    return std::views::iota(std::size_t{0}, adet) |
           std::views::transform([serpistirilmis, kanal_sayisi, k](std::size_t i) -> const T& {
               return serpistirilmis[k + i * kanal_sayisi];
           });
}

namespace detay {

template <class A, class B>
constexpr bool kucuk(const A& a, const B& b)
{
    if constexpr (std::integral<A> && std::integral<B>) {
        return std::cmp_less(a, b);
    } else {
        return a < b;
    }
}

} // namespace detay

// önceki < esik <= şimdiki koşulunu sağlayan indeksler.
template <OrnekAraligi R, Ornek T>
std::vector<std::size_t> esik_gecisleri(R&& r, T esik)
{
    std::vector<std::size_t> sonuc;
    bool ilk = true;
    bool onceki_altta = false;
    std::size_t i = 0;
    for (auto&& x : r) {
        const bool altta = detay::kucuk(x, esik);
        if (!ilk && onceki_altta && !altta) {
            sonuc.push_back(i);
        }
        onceki_altta = altta;
        ilk = false;
        ++i;
    }
    return sonuc;
}

namespace detay {

template <class H, class K>
H doyur(K x)
{
    constexpr H en_kucuk = std::numeric_limits<H>::min();
    constexpr H en_buyuk = std::numeric_limits<H>::max();
    if constexpr (std::is_floating_point_v<K>) {
        if (std::isnan(x)) {
            return H{0};
        }
        const long double r = std::round(static_cast<long double>(x));
        if (r <= static_cast<long double>(en_kucuk)) {
            return en_kucuk;
        }
        if (r >= static_cast<long double>(en_buyuk)) {
            return en_buyuk;
        }
        return static_cast<H>(r);
    } else {
        if (std::cmp_less(x, en_kucuk)) {
            return en_kucuk;
        }
        if (std::cmp_greater(x, en_buyuk)) {
            return en_buyuk;
        }
        return static_cast<H>(x);
    }
}

} // namespace detay

// Her örneği Hedef'e en yakın değere yuvarlar (yarılar sıfırdan uzağa) ve aralığa doyurur; NaN -> 0.
template <TamsayiHedef Hedef, OrnekAraligi R>
std::vector<Hedef> doyumlu_donustur(R&& r)
{
    std::vector<Hedef> sonuc;
    if constexpr (std::ranges::sized_range<R>) {
        sonuc.reserve(std::ranges::size(r));
    }
    for (auto&& x : r) {
        sonuc.push_back(detay::doyur<Hedef>(x));
    }
    return sonuc;
}

} // namespace sinyal
