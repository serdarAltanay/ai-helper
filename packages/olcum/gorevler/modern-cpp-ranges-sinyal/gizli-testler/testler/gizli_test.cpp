#include <array>
#include <climits>
#include <cmath>
#include <cstdint>
#include <limits>
#include <list>
#include <ranges>
#include <span>
#include <sstream>
#include <string>
#include <vector>

#include "sinyal.hpp"
#include "test.h"
#include "test_ayri.h"

namespace {

template <class R>
concept ortalanabilir = requires(R r) { sinyal::ortalama(r); };
template <class H, class R>
concept donusturulebilir = requires(R r) { sinyal::doyumlu_donustur<H>(r); };
template <class R, class T>
concept esiklenebilir = requires(R r, T t) { sinyal::esik_gecisleri(r, t); };

void kavramlar()
{
    TEST_KONTROL(sinyal::Ornek<int>);
    TEST_KONTROL(sinyal::Ornek<const float>);
    TEST_KONTROL(sinyal::Ornek<std::uint8_t>);
    TEST_KONTROL(!sinyal::Ornek<bool>);
    TEST_KONTROL(!sinyal::Ornek<const bool>);
    TEST_KONTROL(!sinyal::Ornek<std::string>);
    TEST_KONTROL(!sinyal::Ornek<int*>);
    TEST_KONTROL(sinyal::OrnekAraligi<std::list<short>>);
    TEST_KONTROL(sinyal::OrnekAraligi<std::span<const float>>);
    TEST_KONTROL(sinyal::OrnekAraligi<std::ranges::istream_view<int>>);
    TEST_KONTROL((sinyal::OrnekAraligi<decltype(std::views::iota(0, 5))>));
    TEST_KONTROL(!sinyal::OrnekAraligi<std::vector<bool>>);
    TEST_KONTROL(!sinyal::OrnekAraligi<std::vector<std::string>>);
    TEST_KONTROL(!sinyal::OrnekAraligi<int>);
}

void kisitlar()
{
    TEST_KONTROL(ortalanabilir<std::vector<double>>);
    TEST_KONTROL(!ortalanabilir<std::vector<std::string>>);
    TEST_KONTROL(!ortalanabilir<std::vector<bool>>);
    TEST_KONTROL(!ortalanabilir<int>);
    TEST_KONTROL((donusturulebilir<std::int8_t, std::vector<double>>));
    TEST_KONTROL(!(donusturulebilir<float, std::vector<int>>));
    TEST_KONTROL(!(donusturulebilir<bool, std::vector<int>>));
    TEST_KONTROL(!(donusturulebilir<int, std::vector<std::string>>));
    TEST_KONTROL((esiklenebilir<std::list<int>, int>));
    TEST_KONTROL(!(esiklenebilir<std::list<int>, std::string>));
    TEST_KONTROL(!(esiklenebilir<std::vector<std::string>, int>));
}

void ortalama_hesabi()
{
    const std::list<int> l{1, 2, 3, 4};
    auto o = sinyal::ortalama(l);
    TEST_KONTROL(o.has_value());
    TEST_YAKIN(2.5, o.value_or(0.0), 1e-12);
    TEST_KONTROL(!sinyal::ortalama(std::vector<float>{}).has_value());
    const std::vector<int> buyuk{INT_MAX, INT_MAX, INT_MAX};
    TEST_YAKIN(static_cast<double>(INT_MAX), sinyal::ortalama(buyuk).value_or(0.0), 1e-3);
    std::istringstream ss("10 20 30 40 50");
    auto akis = std::ranges::istream_view<int>(ss);
    TEST_YAKIN(30.0, sinyal::ortalama(akis).value_or(0.0), 1e-12);
    const std::vector<int> v{1, -2, 3, -4, 5};
    TEST_YAKIN(3.0, sinyal::ortalama(v | std::views::filter([](int x) { return x > 0; })).value_or(0.0), 1e-12);
    TEST_YAKIN(2.0, sinyal::ortalama(std::views::iota(0, 5)).value_or(0.0), 1e-12);
}

void kanal_gorunumu()
{
    std::array<std::int16_t, 8> s{0, 1, 2, 10, 11, 12, 20, 21};
    const std::span<const std::int16_t> sp(s);
    auto k1 = sinyal::kanal(sp, 3, 1);
    TEST_KONTROL(std::ranges::view<decltype(k1)>);
    TEST_KONTROL(std::ranges::random_access_range<decltype(k1)>);
    TEST_KONTROL(std::ranges::sized_range<decltype(k1)>);
    TEST_ESIT(3, std::ranges::size(k1));
    if (std::ranges::size(k1) == 3u) {
        TEST_ESIT(1, k1[0]);
        TEST_ESIT(11, k1[1]);
        TEST_ESIT(21, k1[2]);
    }
    auto k2 = sinyal::kanal(sp, 3, 2);
    TEST_ESIT(2, std::ranges::size(k2));
    const std::vector<int> k2v(k2.begin(), k2.end());
    TEST_KONTROL((k2v == std::vector<int>{2, 12}));
    // tembel: alttaki veri değişince görünüm de değişir
    s[4] = 99;
    if (std::ranges::size(k1) == 3u) {
        TEST_ESIT(99, k1[1]);
    }
    // diğer görünümlerle birleşir
    auto rv = k1 | std::views::reverse;
    const std::vector<int> ters(rv.begin(), rv.end());
    TEST_KONTROL((ters == std::vector<int>{21, 99, 1}));
    TEST_YAKIN((0 + 10 + 20) / 3.0, sinyal::ortalama(sinyal::kanal(sp, 3, 0)).value_or(-1.0), 1e-12);
    TEST_ESIT(0, std::ranges::size(sinyal::kanal(sp, 0, 0)));
    TEST_ESIT(0, std::ranges::size(sinyal::kanal(sp, 3, 3)));
    TEST_ESIT(0, std::ranges::size(sinyal::kanal(std::span<const std::int16_t>(), 2, 1)));
    const std::array<float, 4> f{1.0f, 2.0f, 3.0f, 4.0f};
    TEST_ESIT(4, std::ranges::size(sinyal::kanal(std::span<const float>(f), 1, 0)));
}

void esik_gecisleri()
{
    const std::vector<int> v{0, 5, 10, 4, 12, 12, 3, 20};
    TEST_KONTROL((sinyal::esik_gecisleri(v, 10) == std::vector<std::size_t>{2, 4, 7}));
    TEST_KONTROL((sinyal::esik_gecisleri(std::vector<int>{15, 20}, 10).empty()));
    TEST_KONTROL((sinyal::esik_gecisleri(std::vector<int>{}, 10).empty()));
    std::istringstream ss("1 9 1 9");
    auto akis = std::ranges::istream_view<int>(ss);
    TEST_KONTROL((sinyal::esik_gecisleri(akis, 5) == std::vector<std::size_t>{1, 3}));
    const std::list<float> f{-1.0f, -0.5f, 0.0f, 0.25f};
    TEST_KONTROL((sinyal::esik_gecisleri(f, 0.0) == std::vector<std::size_t>{2}));
    // işaret güvenli karşılaştırma: hiçbir işaretsiz değer -1'in altında değildir
    const std::vector<std::uint32_t> u{5u, 0xFFFFFFFFu, 0u, 7u};
    TEST_KONTROL(sinyal::esik_gecisleri(u, -1).empty());
    const std::vector<std::int32_t> s{-5, 1, -3, 2};
    TEST_KONTROL((sinyal::esik_gecisleri(s, 0u) == std::vector<std::size_t>{1, 3}));
}

void doyumlu_donusum()
{
    const double nan = std::numeric_limits<double>::quiet_NaN();
    const double inf = std::numeric_limits<double>::infinity();
    const std::vector<double> d{-200.0, -128.4, 1.5, 2.5, -1.5, 127.49, 1e9, nan, -inf, 0.49};
    const auto r = sinyal::doyumlu_donustur<std::int8_t>(d);
    TEST_KONTROL((r == std::vector<std::int8_t>{-128, -128, 2, 3, -2, 127, 127, 0, -128, 0}));
    const std::list<int> l{-5, 0, 255, 256, 1000};
    TEST_KONTROL((sinyal::doyumlu_donustur<std::uint8_t>(l) == std::vector<std::uint8_t>{0, 0, 255, 255, 255}));
    const std::vector<std::int64_t> b{INT64_MIN, -1, 0x7FFFFFFFLL + 1, 42};
    TEST_KONTROL((sinyal::doyumlu_donustur<std::int32_t>(b) == std::vector<std::int32_t>{INT32_MIN, -1, INT32_MAX, 42}));
    const std::vector<std::uint64_t> u{UINT64_MAX, 3};
    TEST_KONTROL((sinyal::doyumlu_donustur<std::int64_t>(u) == std::vector<std::int64_t>{INT64_MAX, 3}));
    const std::vector<double> buyuk{1e30, -1e30, 9.2e18, -9.2e18};
    const auto r64 = sinyal::doyumlu_donustur<std::int64_t>(buyuk);
    TEST_KONTROL((r64 == std::vector<std::int64_t>{INT64_MAX, INT64_MIN, 9200000000000000000LL, -9200000000000000000LL}));
    const std::vector<float> f{-0.5f, 65535.6f, 70000.0f};
    TEST_KONTROL((sinyal::doyumlu_donustur<std::uint16_t>(f) == std::vector<std::uint16_t>{0, 65535, 65535}));
    std::istringstream ss("-1 300");
    auto akis = std::ranges::istream_view<int>(ss);
    TEST_KONTROL((sinyal::doyumlu_donustur<std::uint8_t>(akis) == std::vector<std::uint8_t>{0, 255}));
}

} // namespace

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(kavramlar),
    TEST_AYRI(kisitlar),
    TEST_AYRI(ortalama_hesabi),
    TEST_AYRI(kanal_gorunumu),
    TEST_AYRI(esik_gecisleri),
    TEST_AYRI(doyumlu_donusum),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
