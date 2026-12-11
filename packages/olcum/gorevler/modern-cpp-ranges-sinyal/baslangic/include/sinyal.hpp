#pragma once

#include <concepts>
#include <cstddef>
#include <optional>
#include <ranges>
#include <span>
#include <type_traits>
#include <vector>

namespace sinyal {

// TODO: aritmetik ve bool olmayan tipler
template <class T>
concept Ornek = true;

// TODO: elemanları Ornek olan, en az tek geçişli (input) aralıklar
template <class R>
concept OrnekAraligi = true;

template <class R>
std::optional<double> ortalama(R&& r)
{
    // TODO
    (void)r;
    return std::nullopt;
}

template <class T>
auto kanal(std::span<const T> serpistirilmis, std::size_t kanal_sayisi, std::size_t k)
{
    // TODO
    (void)serpistirilmis;
    (void)kanal_sayisi;
    (void)k;
    return std::vector<T>{};
}

template <class R, class T>
std::vector<std::size_t> esik_gecisleri(R&& r, T esik)
{
    // TODO
    (void)r;
    (void)esik;
    return {};
}

template <class Hedef, class R>
std::vector<Hedef> doyumlu_donustur(R&& r)
{
    // TODO
    (void)r;
    return {};
}

} // namespace sinyal
