#include <array>
#include <cstring>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "test.h"
#include "test_ayri.h"
#include "yonlendirici.hpp"
#include "zehirli_bellek.hpp"

namespace {

// Kısa dizgi iyileştirmesine (SSO) sığmasın diye uzun adlar kullanılır.
const std::string A = "sicaklik_kanalini_oku_uzun_komut";
const std::string B = "basinc_kanalini_oku_uzun_komut";
const std::string C = "akim_kanalini_oku_uzun_komut_adi";

Yonlendirici::Isleyici yankici(const std::string& on_ek)
{
    return [on_ek](std::string_view arg) { return on_ek + "(" + std::string(arg) + ")"; };
}

bool esit(const std::optional<std::string>& o, const std::string& beklenen)
{
    return o.has_value() && *o == beklenen;
}

void temel_calistirma()
{
    Yonlendirici y;
    y.kaydet(A, yankici("A"));
    y.kaydet(B, yankici("B"));
    TEST_KONTROL(esit(y.calistir(A + " 1 2 3"), "A(1 2 3)"));
    TEST_KONTROL(esit(y.calistir(B), "B()"));
    TEST_KONTROL(y.son_hata().empty());
    y.kaydet(A, yankici("A2")); // aynı ad: işleyici değişir
    TEST_KONTROL(esit(y.calistir(A + " x"), "A2(x)"));
    TEST_ESIT(2, y.adlar().size());
}

void bilinmeyen_komut_hatasi()
{
    Yonlendirici y;
    y.kaydet(A, yankici("A"));
    const std::string ad = "olmayan_komut_adi_epey_uzun_bir_ad";
    TEST_KONTROL(!y.calistir(ad + " arguman").has_value());
    const std::string beklenen = "bilinmeyen komut: " + ad;
    TEST_KONTROL(std::string(y.son_hata()) == beklenen);
    std::vector<std::string> cop;
    for (int i = 0; i < 20; ++i) {
        cop.push_back(std::string(64, 'x')); // bırakılan bellek yeniden kullanılsın
    }
    TEST_KONTROL(std::string(y.son_hata()) == beklenen);
    TEST_KONTROL(esit(y.calistir(A), "A()"));
    TEST_KONTROL(y.son_hata().empty());
}

void adlar_gecerli()
{
    Yonlendirici y;
    y.kaydet(A, yankici("A"));
    y.kaydet(B, yankici("B"));
    y.kaydet(C, yankici("C"));
    const std::vector<std::string_view> ad = y.adlar();
    TEST_ESIT(3, ad.size());
    if (ad.size() == 3u) {
        TEST_KONTROL(ad[0] == A);
        TEST_KONTROL(ad[1] == B);
        TEST_KONTROL(ad[2] == C);
    }
}

void tekrar_yeniden_tahsisten_sonra()
{
    Yonlendirici y;
    y.kaydet(A, yankici("A"));
    TEST_KONTROL(esit(y.calistir(A + " ilk"), "A(ilk)"));
    for (int i = 0; i < 40; ++i) {
        y.kaydet("doldurma_komutu_numarasi_" + std::to_string(i), yankici("D"));
    }
    TEST_KONTROL(esit(y.calistir("!"), "A(ilk)"));
    TEST_KONTROL(esit(y.calistir("!"), "A(ilk)"));
}

void tekrar_silinen_komut()
{
    Yonlendirici y;
    TEST_KONTROL(!y.calistir("!").has_value());
    TEST_KONTROL(y.son_hata() == "tekrarlanacak komut yok");
    y.kaydet(A, yankici("A"));
    y.kaydet(B, yankici("B"));
    y.kaydet(C, yankici("C"));
    TEST_KONTROL(esit(y.calistir(B + " q"), "B(q)"));
    TEST_KONTROL(y.sil(A));
    TEST_KONTROL(esit(y.calistir("!"), "B(q)")); // B hâlâ kayıtlı (yeri değişti)
    TEST_KONTROL(y.sil(B));
    TEST_KONTROL(!y.calistir("!").has_value());
    TEST_KONTROL(y.son_hata() == "tekrarlanacak komut yok");
}

void sil_son_eleman()
{
    Yonlendirici y;
    y.kaydet(A, yankici("A"));
    y.kaydet(B, yankici("B"));
    y.kaydet(C, yankici("C"));
    TEST_KONTROL(y.sil(C));
    TEST_KONTROL(!y.sil(C));
    auto ad = y.adlar();
    TEST_ESIT(2, ad.size());
    TEST_KONTROL(y.sil(A));
    ad = y.adlar();
    TEST_ESIT(1, ad.size());
    if (ad.size() == 1u) {
        TEST_KONTROL(ad[0] == B);
    }
    TEST_KONTROL(!y.calistir(A).has_value());
}

void isleyici_kayit_ekler()
{
    Yonlendirici y;
    // Küçük yakalama: işleyici nesnesi std::function içinde (kayıtla birlikte) saklanır.
    y.kaydet(A, [&y, kod = 4242](std::string_view) {
        for (int i = 0; i < 50; ++i) {
            y.kaydet("isleyicinin_ekledigi_komut_" + std::to_string(i), yankici("E"));
        }
        return "eklendi " + std::to_string(kod);
    });
    TEST_KONTROL(esit(y.calistir(A), "eklendi 4242"));
    TEST_ESIT(51, y.adlar().size());
    TEST_KONTROL(esit(y.calistir("isleyicinin_ekledigi_komut_7 z"), "E(z)"));
}

void isleyici_kendini_siler()
{
    Yonlendirici y;
    y.kaydet(B, yankici("B"));
    const std::string cevap = "tek kullanimlik komut calisti ve kendini sildi";
    y.kaydet(A, [&y, cevap](std::string_view) {
        y.sil(A);
        return cevap;
    });
    y.kaydet(C, yankici("C"));
    TEST_KONTROL(esit(y.calistir(A), cevap));
    TEST_ESIT(2, y.adlar().size());
    TEST_KONTROL(!y.calistir(A).has_value());
    TEST_KONTROL(!y.calistir("!").has_value());
}

void cikti_yaz_sinirlar()
{
    std::array<char, 32> alan{};
    alan.fill('#');
    const std::span<char> sekiz(alan.data() + 8, 8);
    TEST_ESIT(4, cikti_yaz(sekiz, "kisa"));
    TEST_KONTROL(std::strcmp(alan.data() + 8, "kisa") == 0);
    TEST_ESIT(7, cikti_yaz(sekiz, "uzun bir metin"));
    TEST_KONTROL(std::memcmp(alan.data() + 8, "uzun bi", 8) == 0);
    TEST_ESIT('#', alan[16]);
    TEST_ESIT('#', alan[7]);
    TEST_ESIT(7, cikti_yaz(sekiz, "tam7chr"));
    TEST_ESIT(7, cikti_yaz(sekiz, "tam8char"));
    TEST_ESIT('#', alan[16]);
    TEST_ESIT(0, cikti_yaz(std::span<char>(alan.data() + 20, 0), "x"));
    TEST_ESIT('#', alan[20]);
    TEST_ESIT(0, cikti_yaz(std::span<char>(alan.data() + 24, 1), "abc"));
    TEST_ESIT('\0', alan[24]);
    TEST_ESIT('#', alan[25]);
}

} // namespace

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(temel_calistirma),
    TEST_AYRI(bilinmeyen_komut_hatasi),
    TEST_AYRI(adlar_gecerli),
    TEST_AYRI(tekrar_yeniden_tahsisten_sonra),
    TEST_AYRI(tekrar_silinen_komut),
    TEST_AYRI(sil_son_eleman),
    TEST_AYRI(isleyici_kayit_ekler),
    TEST_AYRI(isleyici_kendini_siler),
    TEST_AYRI(cikti_yaz_sinirlar),
};

int main(int argc, char** argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
