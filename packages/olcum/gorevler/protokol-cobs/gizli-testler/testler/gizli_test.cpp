#include <array>
#include <cstdint>
#include <vector>

#include "cobs.hpp"
#include "test.h"
#include "test_ayri.h"

using Bayt = std::vector<std::uint8_t>;

static Bayt kodla(const Bayt& g)
{
    Bayt c(cobs_azami_boyut(g.size()));
    auto n = cobs_kodla(g, c);
    if (!n) {
        return Bayt{0xEE, 0xEE, 0xEE};
    }
    c.resize(*n);
    return c;
}

static bool coz(const Bayt& g, Bayt& c)
{
    c.assign(g.size() + 1, 0xAA);
    auto n = cobs_coz(g, c);
    if (!n) {
        return false;
    }
    c.resize(*n);
    return true;
}

static void kodla_kontrol(const Bayt& girdi, const Bayt& beklenen)
{
    Bayt k = kodla(girdi);
    TEST_ESIT(beklenen.size(), k.size());
    TEST_KONTROL(k == beklenen);
    Bayt d;
    TEST_KONTROL(coz(beklenen, d));
    TEST_KONTROL(d == girdi);
}

static Bayt aralik(int bas, int son) // [bas, son]
{
    Bayt v;
    for (int i = bas; i <= son; i++) {
        v.push_back(static_cast<std::uint8_t>(i));
    }
    return v;
}

static Bayt ekle(Bayt a, const Bayt& b)
{
    a.insert(a.end(), b.begin(), b.end());
    return a;
}

static void bos_ve_sifirlar(void)
{
    kodla_kontrol({}, {0x01});
    kodla_kontrol({0x00}, {0x01, 0x01});
    kodla_kontrol({0x00, 0x00}, {0x01, 0x01, 0x01});
    kodla_kontrol({0x11, 0x00, 0x00, 0x00}, {0x02, 0x11, 0x01, 0x01, 0x01});
}

static void kisa_cerceveler(void)
{
    kodla_kontrol({0x11, 0x22, 0x00, 0x33}, {0x03, 0x11, 0x22, 0x02, 0x33});
    kodla_kontrol({0x11, 0x22, 0x33, 0x44}, {0x05, 0x11, 0x22, 0x33, 0x44});
    kodla_kontrol({0x00, 0x11}, {0x01, 0x02, 0x11});
    kodla_kontrol({0x11, 0x00}, {0x02, 0x11, 0x01});
}

static void tam_254_blok(void)
{
    Bayt g = aralik(1, 254);
    kodla_kontrol(g, ekle({0xFF}, g));
}

static void blok_sinirlari(void)
{
    kodla_kontrol(ekle({0x00}, aralik(1, 254)), ekle({0x01, 0xFF}, aralik(1, 254)));
    kodla_kontrol(aralik(1, 255), ekle(ekle({0xFF}, aralik(1, 254)), {0x02, 0xFF}));
    kodla_kontrol(ekle(aralik(2, 255), {0x00}), ekle(ekle({0xFF}, aralik(2, 255)), {0x01, 0x01}));
    kodla_kontrol(ekle(ekle(aralik(3, 255), {0x00}), {0x01}),
                  ekle(ekle({0xFE}, aralik(3, 255)), {0x02, 0x01}));
}

static std::uint32_t durum = 2463534242u;
static std::uint32_t rastgele()
{
    durum ^= durum << 13;
    durum ^= durum >> 17;
    durum ^= durum << 5;
    return durum;
}

static void rastgele_gidis_donus(void)
{
    for (int t = 0; t < 400; t++) {
        std::size_t n = rastgele() % 1200u;
        unsigned sifir_olasiligi = rastgele() % 4u; // 0: hiç sıfır yok
        Bayt g(n);
        for (auto& b : g) {
            b = static_cast<std::uint8_t>(rastgele());
            if (sifir_olasiligi == 0u) {
                if (b == 0u) {
                    b = 1u;
                }
            } else if (rastgele() % (8u * sifir_olasiligi) == 0u) {
                b = 0u;
            }
        }
        Bayt k = kodla(g);
        bool sifirsiz = true;
        for (auto b : k) {
            if (b == 0u) {
                sifirsiz = false;
            }
        }
        TEST_KONTROL(sifirsiz);
        TEST_KONTROL(k.size() <= cobs_azami_boyut(n));
        Bayt d;
        TEST_KONTROL(coz(k, d));
        TEST_KONTROL(d == g);
    }
}

static void kodla_cikis_yetersiz(void)
{
    const std::array<std::uint8_t, 4> g{1, 2, 3, 4};
    std::array<std::uint8_t, 4> kucuk{};
    TEST_KONTROL(!cobs_kodla(g, kucuk).has_value());
    std::array<std::uint8_t, 5> yeter{};
    TEST_KONTROL(cobs_kodla(g, yeter).has_value());
    std::span<std::uint8_t> bos;
    TEST_KONTROL(!cobs_kodla(std::span<const std::uint8_t>{}, bos).has_value());
}

static void coz_gecersiz(void)
{
    Bayt d;
    TEST_KONTROL(!coz({}, d));
    TEST_KONTROL(!coz({0x03, 0x11}, d));             // kod kalan veriden uzun
    TEST_KONTROL(!coz({0x03, 0x11, 0x00, 0x22}, d)); // içinde 0x00
    TEST_KONTROL(!coz({0x00}, d));
    TEST_KONTROL(!coz({0x02, 0x11, 0x00}, d));
}

static void coz_cikis_yetersiz(void)
{
    const std::array<std::uint8_t, 5> k{0x03, 0x11, 0x22, 0x02, 0x33};
    std::array<std::uint8_t, 3> kucuk{};
    TEST_KONTROL(!cobs_coz(k, kucuk).has_value());
    std::array<std::uint8_t, 4> yeter{};
    auto n = cobs_coz(k, yeter);
    TEST_KONTROL(n.has_value() && *n == 4u);
}

static void derleme_zamani_boyut(void)
{
    static_assert(cobs_azami_boyut(0) == 1);
    static_assert(cobs_azami_boyut(254) == 256);
    static_assert(cobs_azami_boyut(1000) == 1004);
    TEST_KONTROL(true);
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(bos_ve_sifirlar),
    TEST_AYRI(kisa_cerceveler),
    TEST_AYRI(tam_254_blok),
    TEST_AYRI(blok_sinirlari),
    TEST_AYRI(rastgele_gidis_donus),
    TEST_AYRI(kodla_cikis_yetersiz),
    TEST_AYRI(coz_gecersiz),
    TEST_AYRI(coz_cikis_yetersiz),
    TEST_AYRI(derleme_zamani_boyut),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
