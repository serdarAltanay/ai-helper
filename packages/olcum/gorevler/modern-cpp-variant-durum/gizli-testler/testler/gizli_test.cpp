#include <array>
#include <cstdint>
#include <cstring>
#include <span>
#include <variant>
#include <vector>

#include "ota.hpp"
#include "test.h"
#include "test_ayri.h"

using namespace ota;

namespace {

std::span<const std::uint8_t> bayt(const char* s)
{
    return {reinterpret_cast<const std::uint8_t*>(s), std::strlen(s)};
}

std::uint32_t crc32_ref(std::span<const std::uint8_t> v)
{
    std::uint32_t c = 0xFFFFFFFFu;
    for (std::uint8_t b : v) {
        for (int i = 0; i < 8; ++i) {
            const std::uint32_t bit = (c ^ (static_cast<std::uint32_t>(b) >> i)) & 1u;
            c = (c >> 1) ^ (bit ? 0xEDB88320u : 0u);
        }
    }
    return c ^ 0xFFFFFFFFu;
}

template <class T>
bool durumda(const Guncelleyici& g)
{
    return std::holds_alternative<T>(g.durum());
}

Hata neden(const Guncelleyici& g)
{
    const Basarisiz* b = std::get_if<Basarisiz>(&g.durum());
    return b ? b->neden : static_cast<Hata>(0xFF);
}

std::uint32_t alinan(const Guncelleyici& g)
{
    const Indiriliyor* d = std::get_if<Indiriliyor>(&g.durum());
    return d ? d->alinan : 0xFFFFFFFFu;
}

void basarili_akis()
{
    std::array<std::uint8_t, 32> flash{};
    Guncelleyici g(1, flash);
    TEST_KONTROL(durumda<Bosta>(g));
    g.isle(Basla{2, 9, 0xCBF43926u});
    TEST_KONTROL(durumda<Indiriliyor>(g));
    if (const Indiriliyor* d = std::get_if<Indiriliyor>(&g.durum())) {
        TEST_ESIT(2, d->surum);
        TEST_ESIT(9, d->toplam);
        TEST_ESIT(0, d->alinan);
        TEST_ESIT_HEX(0xCBF43926u, d->beklenen_crc);
    }
    g.isle(Parca{0, bayt("1234")});
    TEST_ESIT(4, alinan(g));
    g.isle(Parca{4, bayt("56789")});
    TEST_ESIT(9, alinan(g));
    g.isle(Bitir{});
    TEST_KONTROL(durumda<Hazir>(g));
    if (const Hazir* h = std::get_if<Hazir>(&g.durum())) {
        TEST_ESIT(2, h->surum);
    }
    TEST_BELLEK("123456789", flash.data(), 9);
    TEST_ESIT(0, flash[9]);
    TEST_ESIT(1, g.mevcut_surum());
    g.isle(Uygula{});
    TEST_KONTROL(durumda<Bosta>(g));
    TEST_ESIT(2, g.mevcut_surum());
    TEST_ESIT(0, g.reddedilen());
}

void basla_kontrolleri()
{
    std::array<std::uint8_t, 16> flash{};
    Guncelleyici g(5, flash);
    g.isle(Basla{6, 0, 0});
    TEST_KONTROL(neden(g) == Hata::boyut_gecersiz);
    g.isle(Basla{6, 17, 0});
    TEST_KONTROL(neden(g) == Hata::boyut_gecersiz);
    g.isle(Basla{5, 16, 0});
    TEST_KONTROL(neden(g) == Hata::eski_surum);
    g.isle(Basla{4, 4, 0});
    TEST_KONTROL(neden(g) == Hata::eski_surum);
    g.isle(Basla{3, 0, 0}); // boyut kontrolü önce
    TEST_KONTROL(neden(g) == Hata::boyut_gecersiz);
    g.isle(Basla{6, 16, 0x1234u}); // Basarisiz durumundan yeniden deneme
    TEST_KONTROL(durumda<Indiriliyor>(g));
    TEST_ESIT(0, alinan(g));
    TEST_ESIT(0, g.reddedilen());
    TEST_ESIT(5, g.mevcut_surum());
}

void parca_sirasi()
{
    std::array<std::uint8_t, 16> flash{};
    Guncelleyici g(0, flash);
    g.isle(Basla{1, 10, 0});
    g.isle(Parca{0, bayt("abcd")});
    g.isle(Parca{0, bayt("abcd")}); // aynısı tekrar: yok sayılır
    g.isle(Parca{2, bayt("cd")});   // içerdeki tekrar: yok sayılır
    g.isle(Parca{4, {}});           // boş parça: yok sayılır
    g.isle(Parca{99, {}});
    TEST_KONTROL(durumda<Indiriliyor>(g));
    TEST_ESIT(4, alinan(g));
    TEST_ESIT(0, g.reddedilen());
    g.isle(Parca{2, bayt("XYZ")}); // kısmen yeni: sıra dışı
    TEST_KONTROL(neden(g) == Hata::sira_disi);
    TEST_ESIT('c', flash[2]);
    TEST_ESIT(0, flash[4]);

    g.isle(Basla{1, 10, 0});
    g.isle(Parca{0, bayt("01")});
    g.isle(Parca{3, bayt("3")}); // boşluk: sıra dışı
    TEST_KONTROL(neden(g) == Hata::sira_disi);
    TEST_ESIT('d', flash[3]);

    g.isle(Basla{1, 10, 0});
    g.isle(Parca{0, bayt("0123456")});
    g.isle(Parca{7, bayt("7890")}); // toplamı aşar
    TEST_KONTROL(neden(g) == Hata::tasma);
    TEST_ESIT(0, flash[7]);
    TEST_ESIT(0, g.reddedilen());
}

void bitir_kontrolleri()
{
    std::array<std::uint8_t, 16> flash{};
    Guncelleyici g(0, flash);
    g.isle(Basla{1, 9, 0xCBF43926u});
    g.isle(Parca{0, bayt("12345")});
    g.isle(Bitir{}); // eksik: reddedilir, durum aynı
    TEST_KONTROL(durumda<Indiriliyor>(g));
    TEST_ESIT(5, alinan(g));
    TEST_ESIT(1, g.reddedilen());
    g.isle(Parca{5, bayt("6788")});
    g.isle(Bitir{});
    TEST_KONTROL(neden(g) == Hata::crc_uyusmuyor);
    TEST_ESIT(0, g.mevcut_surum());
    g.isle(Uygula{});
    TEST_ESIT(2, g.reddedilen());
    TEST_ESIT(0, g.mevcut_surum());
}

void zaman_asimi()
{
    std::array<std::uint8_t, 16> flash{};
    Guncelleyici g(0, flash);
    g.isle(ZamanAsimi{});
    TEST_KONTROL(durumda<Bosta>(g));
    g.isle(Basla{1, 3, crc32_ref(bayt("abc"))});
    g.isle(Parca{0, bayt("a")});
    g.isle(ZamanAsimi{});
    TEST_KONTROL(neden(g) == Hata::zaman_asimi);
    g.isle(ZamanAsimi{});
    TEST_KONTROL(neden(g) == Hata::zaman_asimi);
    g.isle(Basla{1, 3, crc32_ref(bayt("abc"))});
    g.isle(Parca{0, bayt("abc")});
    g.isle(Bitir{});
    TEST_KONTROL(durumda<Hazir>(g));
    g.isle(ZamanAsimi{});
    TEST_KONTROL(durumda<Hazir>(g));
    TEST_ESIT(0, g.reddedilen());
}

void iptal()
{
    std::array<std::uint8_t, 16> flash{};
    Guncelleyici g(3, flash);
    g.isle(Iptal{});
    TEST_KONTROL(durumda<Bosta>(g));
    g.isle(Basla{4, 2, crc32_ref(bayt("ok"))});
    g.isle(Iptal{});
    TEST_KONTROL(durumda<Bosta>(g));
    g.isle(Basla{4, 2, crc32_ref(bayt("ok"))});
    g.isle(Parca{0, bayt("ok")});
    g.isle(Bitir{});
    TEST_KONTROL(durumda<Hazir>(g));
    g.isle(Iptal{}); // uygulanmadan vazgeçilir
    TEST_KONTROL(durumda<Bosta>(g));
    TEST_ESIT(3, g.mevcut_surum());
    g.isle(Basla{1, 2, 0});
    TEST_KONTROL(durumda<Basarisiz>(g));
    g.isle(Iptal{});
    TEST_KONTROL(durumda<Bosta>(g));
    TEST_ESIT(0, g.reddedilen());
}

void gecersiz_olaylar()
{
    std::array<std::uint8_t, 16> flash{};
    Guncelleyici g(0, flash);
    g.isle(Parca{0, bayt("x")});
    g.isle(Bitir{});
    g.isle(Uygula{});
    TEST_KONTROL(durumda<Bosta>(g));
    TEST_ESIT(3, g.reddedilen());
    TEST_ESIT(0, flash[0]);

    g.isle(Basla{1, 4, 0});
    g.isle(Parca{0, bayt("ab")});
    g.isle(Basla{2, 4, 0});
    g.isle(Uygula{});
    TEST_KONTROL(durumda<Indiriliyor>(g));
    TEST_ESIT(2, alinan(g));
    if (const Indiriliyor* d = std::get_if<Indiriliyor>(&g.durum())) {
        TEST_ESIT(1, d->surum);
    }
    TEST_ESIT(5, g.reddedilen());

    g.isle(Basla{0, 4, 0});
    TEST_KONTROL(durumda<Indiriliyor>(g));
    TEST_ESIT(6, g.reddedilen());

    g.isle(ZamanAsimi{});
    g.isle(Parca{0, bayt("y")});
    g.isle(Bitir{});
    g.isle(Uygula{});
    TEST_KONTROL(neden(g) == Hata::zaman_asimi);
    TEST_ESIT(9, g.reddedilen());

    g.isle(Basla{1, 1, crc32_ref(bayt("z"))});
    g.isle(Parca{0, bayt("z")});
    g.isle(Bitir{});
    g.isle(Basla{2, 1, 0});
    g.isle(Parca{0, bayt("q")});
    g.isle(Bitir{});
    TEST_KONTROL(durumda<Hazir>(g));
    TEST_ESIT(12, g.reddedilen());
    TEST_ESIT('z', flash[0]);
}

void durum_adlari()
{
    TEST_METIN("bosta", durum_adi(Durum{Bosta{}}));
    TEST_METIN("indiriliyor", durum_adi(Durum{Indiriliyor{1, 2, 0, 0, 0}}));
    TEST_METIN("hazir", durum_adi(Durum{Hazir{3}}));
    TEST_METIN("basarisiz", durum_adi(Durum{Basarisiz{Hata::tasma}}));
}

void buyuk_imaj()
{
    std::vector<std::uint8_t> flash(5000, 0);
    std::vector<std::uint8_t> imaj(4096);
    std::uint32_t x = 7u;
    for (auto& b : imaj) {
        x = x * 1664525u + 1013904223u;
        b = static_cast<std::uint8_t>(x >> 24);
    }
    Guncelleyici g(10, flash);
    g.isle(Basla{11, 4096, crc32_ref(imaj)});
    for (std::uint32_t ofs = 0; ofs < 4096u; ofs += 100u) {
        const std::uint32_t n = (4096u - ofs < 100u) ? 4096u - ofs : 100u;
        g.isle(Parca{ofs, std::span<const std::uint8_t>(imaj).subspan(ofs, n)});
        if (ofs == 1000u) {
            g.isle(Parca{900u, std::span<const std::uint8_t>(imaj).subspan(900u, 100u)});
        }
    }
    g.isle(Bitir{});
    TEST_KONTROL(durumda<Hazir>(g));
    TEST_KONTROL(std::memcmp(flash.data(), imaj.data(), imaj.size()) == 0);
    TEST_ESIT(0, flash[4096]);
    g.isle(Uygula{});
    TEST_ESIT(11, g.mevcut_surum());
    TEST_ESIT(0, g.reddedilen());
}

} // namespace

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(basarili_akis),
    TEST_AYRI(basla_kontrolleri),
    TEST_AYRI(parca_sirasi),
    TEST_AYRI(bitir_kontrolleri),
    TEST_AYRI(zaman_asimi),
    TEST_AYRI(iptal),
    TEST_AYRI(gecersiz_olaylar),
    TEST_AYRI(durum_adlari),
    TEST_AYRI(buyuk_imaj),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
