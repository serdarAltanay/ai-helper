#include "yonlendirici.hpp"

#include <algorithm>
#include <cstring>

void Yonlendirici::kaydet(std::string_view ad, Isleyici isleyici)
{
    for (Kayit& k : kayitlar_) {
        if (k.ad == ad) {
            k.isleyici = std::move(isleyici);
            return;
        }
    }
    kayitlar_.push_back(Kayit{std::string(ad), std::move(isleyici)});
}

bool Yonlendirici::sil(std::string_view ad)
{
    bool silindi = false;
    for (auto it = kayitlar_.begin(); it != kayitlar_.end(); ++it) {
        if (it->ad == ad) {
            kayitlar_.erase(it);
            silindi = true;
        }
    }
    return silindi;
}

std::optional<std::string> Yonlendirici::calistir(std::string_view satir)
{
    hata_ = {};
    if (satir == "!") {
        if (son_calisan_ == nullptr) {
            hata_ = "tekrarlanacak komut yok";
            return std::nullopt;
        }
        return son_calisan_->isleyici(son_arguman_);
    }
    const std::size_t bosluk = satir.find(' ');
    const std::string_view ad = satir.substr(0, bosluk);
    const std::string_view arguman = (bosluk == std::string_view::npos) ? std::string_view{} : satir.substr(bosluk + 1);
    for (const Kayit& k : kayitlar_) {
        if (k.ad == ad) {
            son_calisan_ = &k;
            son_arguman_ = std::string(arguman);
            return k.isleyici(arguman);
        }
    }
    const std::string mesaj = std::string("bilinmeyen komut: ") + std::string(ad);
    hata_ = mesaj;
    return std::nullopt;
}

std::vector<std::string_view> Yonlendirici::adlar() const
{
    std::vector<std::string> kopya;
    for (const Kayit& k : kayitlar_) {
        kopya.push_back(k.ad);
    }
    return std::vector<std::string_view>(kopya.begin(), kopya.end());
}

std::string_view Yonlendirici::son_hata() const
{
    return hata_;
}

std::size_t cikti_yaz(std::span<char> hedef, std::string_view metin)
{
    const std::size_t n = std::min(metin.size(), hedef.size());
    std::memcpy(hedef.data(), metin.data(), n);
    hedef[n] = '\0';
    return n;
}
