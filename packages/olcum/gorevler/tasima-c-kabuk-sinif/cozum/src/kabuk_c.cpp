// Eski C arayüzü: tek bir genel kabuk::Kabuk örneği üzerinde ince sarmalayıcı.
#include <optional>
#include <string>
#include <vector>

#include "kabuk.h"
#include "kabuk.hpp"

namespace {

std::optional<kabuk::Kabuk> genel;

kabuk::Kabuk& kabuk_al()
{
    if (!genel) {
        genel.emplace(kabuk::Yazici{});
    }
    return *genel;
}

int kod(kabuk::Hata h, int deger)
{
    switch (h) {
    case kabuk::Hata::Yok:
        return deger;
    case kabuk::Hata::BilinmeyenKomut:
        return KABUK_BILINMEYEN;
    case kabuk::Hata::CokFazlaArguman:
        return KABUK_COK_ARGUMAN;
    case kabuk::Hata::KapanmamisTirnak:
        return KABUK_TIRNAK;
    case kabuk::Hata::BosSatir:
        return KABUK_BOS;
    case kabuk::Hata::ZatenKayitli:
        return KABUK_KAYITLI;
    case kabuk::Hata::TabloDolu:
        return KABUK_DOLU;
    }
    return KABUK_BILINMEYEN;
}

} // namespace

extern "C" void kabuk_baslat(kabuk_yaz_fn yaz)
{
    genel.emplace([yaz](std::string_view metin) {
        if (yaz != nullptr) {
            const std::string s(metin); // C tarafı NUL ile biten metin bekler
            yaz(s.c_str());
        }
    });
}

extern "C" int kabuk_kaydet(const char* ad, const char* yardim, kabuk_fn fn, void* baglam)
{
    const kabuk::Hata h = kabuk_al().kaydet(ad, yardim, [fn, baglam](kabuk::Argumanlar a) {
        // C işleyicileri değiştirilebilir, NUL ile biten argv bekler.
        std::vector<std::string> kopya(a.begin(), a.end());
        std::vector<char*> argv;
        argv.reserve(kopya.size() + 1);
        for (std::string& s : kopya) {
            argv.push_back(s.data());
        }
        argv.push_back(nullptr);
        return fn(static_cast<int>(kopya.size()), argv.data(), baglam);
    });
    return kod(h, 0);
}

extern "C" int kabuk_satir(char* satir)
{
    const kabuk::Sonuc s = kabuk_al().calistir(satir);
    return kod(s.hata, s.deger);
}

extern "C" int kabuk_komut_sayisi(void)
{
    return static_cast<int>(kabuk_al().komut_sayisi());
}
