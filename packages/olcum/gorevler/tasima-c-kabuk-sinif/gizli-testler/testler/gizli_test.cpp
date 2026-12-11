#include <memory>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "kabuk.hpp"
#include "test.h"
#include "test_ayri.h"
#include "zehirli_bellek.hpp"

using kabuk::Hata;
using kabuk::Kabuk;

namespace {

struct Kayitci {
    std::vector<std::string> argumanlar;
    int cagri = 0;
    kabuk::Isleyici isleyici()
    {
        return [this](kabuk::Argumanlar a) {
            ++cagri;
            argumanlar.assign(a.begin(), a.end());
            return static_cast<int>(a.size()) - 1;
        };
    }
};

std::vector<std::string> V(std::initializer_list<const char*> l)
{
    return std::vector<std::string>(l.begin(), l.end());
}

void yardim_ve_sira()
{
    std::string cikti;
    Kabuk k([&](std::string_view m) { cikti.append(m); });
    TEST_ESIT(1, k.komut_sayisi());
    TEST_KONTROL(k.kaydet("led", "led yakar/sondurur", [](kabuk::Argumanlar) { return 0; }) == Hata::Yok);
    TEST_KONTROL(k.kaydet("adc", "kanal okur", [](kabuk::Argumanlar) { return 0; }) == Hata::Yok);
    TEST_ESIT(3, k.komut_sayisi());
    const kabuk::Sonuc s = k.calistir("yardim");
    TEST_KONTROL(s.hata == Hata::Yok);
    TEST_ESIT(0, s.deger);
    TEST_METIN("yardim - komutlari listeler\nled - led yakar/sondurur\nadc - kanal okur\n", cikti.c_str());
}

void bolme_kurallari()
{
    Kabuk k(nullptr);
    Kayitci r;
    TEST_KONTROL(k.kaydet("x", "", r.isleyici()) == Hata::Yok);
    struct {
        const char* satir;
        std::vector<std::string> beklenen;
    } const vakalar[] = {
        {"  x  a\tb  ", V({"x", "a", "b"})},
        {"x \"a b\" \"\"", V({"x", "a b", ""})},
        {"x \"ab\"cd", V({"x", "ab", "cd"})},
        {"x a\"b", V({"x", "a\"b"})},
        {"\tx", V({"x"})},
        {"x 1 2 3 4 5 6 7", V({"x", "1", "2", "3", "4", "5", "6", "7"})},
    };
    for (const auto& v : vakalar) {
        r.argumanlar.clear();
        const kabuk::Sonuc s = k.calistir(v.satir);
        TEST_KONTROL(s.hata == Hata::Yok);
        TEST_ESIT(static_cast<int>(v.beklenen.size()) - 1, s.deger);
        TEST_KONTROL(r.argumanlar == v.beklenen);
    }
}

void hatalar()
{
    std::string cikti;
    Kabuk k([&](std::string_view m) { cikti.append(m); });
    Kayitci r;
    TEST_KONTROL(k.kaydet("x", "", r.isleyici()) == Hata::Yok);
    TEST_KONTROL(k.calistir("").hata == Hata::BosSatir);
    TEST_KONTROL(k.calistir("  \t ").hata == Hata::BosSatir);
    TEST_KONTROL(k.calistir("x \"abc").hata == Hata::KapanmamisTirnak);
    TEST_KONTROL(k.calistir("x 1 2 3 4 5 6 7 8").hata == Hata::CokFazlaArguman);
    TEST_ESIT(0, r.cagri);
    TEST_KONTROL(cikti.empty());
    TEST_KONTROL(k.calistir("X").hata == Hata::BilinmeyenKomut);
    TEST_KONTROL(k.calistir("  bilinmez arg").hata == Hata::BilinmeyenKomut);
    TEST_METIN("bilinmeyen komut: X\nbilinmeyen komut: bilinmez\n", cikti.c_str());
    TEST_ESIT(0, r.cagri);
}

void kayit_hatalari()
{
    Kabuk k(nullptr);
    TEST_KONTROL(k.kaydet("yardim", "", [](kabuk::Argumanlar) { return 0; }) == Hata::ZatenKayitli);
    std::vector<std::string> adlar;
    for (int i = 0; i < 15; ++i) {
        adlar.push_back("k" + std::to_string(i));
        TEST_KONTROL(k.kaydet(adlar.back(), "", [i](kabuk::Argumanlar) { return i; }) == Hata::Yok);
    }
    TEST_ESIT(16, k.komut_sayisi());
    TEST_KONTROL(k.kaydet("fazla", "", [](kabuk::Argumanlar) { return 0; }) == Hata::TabloDolu);
    TEST_KONTROL(k.kaydet("k3", "", [](kabuk::Argumanlar) { return 0; }) == Hata::ZatenKayitli);
    TEST_ESIT(16, k.komut_sayisi());
    TEST_ESIT(14, k.calistir("k14").deger);
    TEST_ESIT(3, k.calistir("k3").deger);
}

void bagimsiz_ornekler()
{
    std::string c1;
    std::string c2;
    Kabuk a([&](std::string_view m) { c1.append(m); });
    Kabuk b([&](std::string_view m) { c2.append(m); });
    TEST_KONTROL(a.kaydet("sadece_a", "A", [](kabuk::Argumanlar) { return 11; }) == Hata::Yok);
    TEST_KONTROL(b.kaydet("sadece_b", "B", [](kabuk::Argumanlar) { return 22; }) == Hata::Yok);
    TEST_ESIT(11, a.calistir("sadece_a").deger);
    TEST_KONTROL(a.calistir("sadece_b").hata == Hata::BilinmeyenKomut);
    TEST_ESIT(22, b.calistir("sadece_b").deger);
    TEST_KONTROL(b.calistir("sadece_a").hata == Hata::BilinmeyenKomut);
    TEST_METIN("bilinmeyen komut: sadece_b\n", c1.c_str());
    TEST_METIN("bilinmeyen komut: sadece_a\n", c2.c_str());
    TEST_ESIT(2, a.komut_sayisi());
    TEST_ESIT(2, b.komut_sayisi());
}

void tasinabilir()
{
    std::string cikti;
    auto a = std::make_unique<Kabuk>([&](std::string_view m) { cikti.append(m); });
    TEST_KONTROL(a->kaydet("bir", "1", [](kabuk::Argumanlar) { return 1; }) == Hata::Yok);
    Kabuk b = std::move(*a);
    a.reset();
    TEST_ESIT(1, b.calistir("bir").deger);
    TEST_KONTROL(b.calistir("yardim").hata == Hata::Yok);
    TEST_METIN("yardim - komutlari listeler\nbir - 1\n", cikti.c_str());
    std::vector<Kabuk> liste;
    for (int i = 0; i < 8; ++i) {
        liste.emplace_back(nullptr);
        TEST_KONTROL(liste.back().kaydet("n", "", [i](kabuk::Argumanlar) { return i; }) == Hata::Yok);
    }
    for (int i = 0; i < 8; ++i) {
        TEST_ESIT(i, liste[static_cast<std::size_t>(i)].calistir("n").deger);
    }
}

void girdi_degismez()
{
    Kabuk k(nullptr);
    Kayitci r;
    TEST_KONTROL(k.kaydet("x", "", r.isleyici()) == Hata::Yok);
    const std::string satir = "x \"a b\" c";
    TEST_ESIT(2, k.calistir(satir).deger);
    TEST_METIN("x \"a b\" c", satir.c_str());
    TEST_ESIT(2, k.calistir(std::string_view("x a byyy").substr(0, 5)).deger);
    TEST_KONTROL(r.argumanlar == V({"x", "a", "b"}));
}

void isleyici_icinden_kayit()
{
    std::string cikti;
    Kabuk k([&](std::string_view m) { cikti.append(m); });
    int anahtar = 0x1000;
    anahtar += 0x234;
    TEST_KONTROL(k.kaydet("genislet", "yeni komutlar ekler",
                          [&k, anahtar](kabuk::Argumanlar) {
                              for (int i = 0; i < 12; ++i) {
                                  (void)k.kaydet("y" + std::to_string(i), "", [i](kabuk::Argumanlar) { return 100 + i; });
                              }
                              return anahtar;
                          }) == Hata::Yok);
    TEST_ESIT(0x1234, k.calistir("genislet").deger);
    TEST_ESIT(14, k.komut_sayisi());
    TEST_ESIT(111, k.calistir("y11").deger);
    TEST_ESIT(0x1234, k.calistir("genislet").deger);
}

const test_ayri_t TESTLER[] = {
    TEST_AYRI(yardim_ve_sira), TEST_AYRI(bolme_kurallari), TEST_AYRI(hatalar),        TEST_AYRI(kayit_hatalari),
    TEST_AYRI(bagimsiz_ornekler), TEST_AYRI(tasinabilir),  TEST_AYRI(girdi_degismez), TEST_AYRI(isleyici_icinden_kayit),
};

} // namespace

int main(int argc, char** argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
