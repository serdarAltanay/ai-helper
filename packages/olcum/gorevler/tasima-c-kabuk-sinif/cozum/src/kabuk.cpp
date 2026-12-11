#include "kabuk.hpp"

#include <array>
#include <utility>

namespace kabuk {

Kabuk::Kabuk(Yazici yaz) : yaz_(std::move(yaz))
{
    komutlar_.reserve(AZAMI_KOMUT);
    komutlar_.push_back(Komut{"yardim", "komutlari listeler", {}, true});
}

void Kabuk::yaz(std::string_view metin) const
{
    if (yaz_) {
        yaz_(metin);
    }
}

void Kabuk::yardim_listele() const
{
    for (const Komut& k : komutlar_) {
        yaz(k.ad);
        yaz(" - ");
        yaz(k.yardim);
        yaz("\n");
    }
}

Hata Kabuk::kaydet(std::string_view ad, std::string_view yardim, Isleyici isleyici)
{
    for (const Komut& k : komutlar_) {
        if (k.ad == ad) {
            return Hata::ZatenKayitli;
        }
    }
    if (komutlar_.size() == AZAMI_KOMUT) {
        return Hata::TabloDolu;
    }
    komutlar_.push_back(Komut{std::string(ad), std::string(yardim), std::move(isleyici), false});
    return Hata::Yok;
}

Sonuc Kabuk::calistir(std::string_view satir)
{
    std::array<std::string_view, AZAMI_ARGUMAN> arg{};
    std::size_t n = 0;
    std::size_t i = 0;

    for (;;) {
        while (i < satir.size() && (satir[i] == ' ' || satir[i] == '\t')) {
            ++i;
        }
        if (i == satir.size()) {
            break;
        }
        if (n == AZAMI_ARGUMAN) {
            return {Hata::CokFazlaArguman, 0};
        }
        if (satir[i] == '"') {
            const std::size_t son = satir.find('"', i + 1);
            if (son == std::string_view::npos) {
                return {Hata::KapanmamisTirnak, 0};
            }
            arg[n++] = satir.substr(i + 1, son - i - 1);
            i = son + 1;
        } else {
            const std::size_t bas = i;
            while (i < satir.size() && satir[i] != ' ' && satir[i] != '\t') {
                ++i;
            }
            arg[n++] = satir.substr(bas, i - bas);
        }
    }
    if (n == 0) {
        return {Hata::BosSatir, 0};
    }
    for (const Komut& k : komutlar_) {
        if (k.ad == arg[0]) {
            if (k.yerlesik) {
                yardim_listele();
                return {Hata::Yok, 0};
            }
            // İşleyici kaydet() çağırıp komutlar_'ı büyütebilir: çalışan nesneyi kopyala.
            Isleyici fn = k.isleyici;
            if (!fn) {
                return {Hata::Yok, 0};
            }
            return {Hata::Yok, fn(Argumanlar(arg.data(), n))};
        }
    }
    yaz("bilinmeyen komut: ");
    yaz(arg[0]);
    yaz("\n");
    return {Hata::BilinmeyenKomut, 0};
}

} // namespace kabuk
