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
    const auto it = std::find_if(kayitlar_.begin(), kayitlar_.end(), [ad](const Kayit& k) { return k.ad == ad; });
    if (it == kayitlar_.end()) {
        return false;
    }
    kayitlar_.erase(it);
    if (son_ad_ && (*son_ad_ == ad)) {
        son_ad_.reset();
    }
    return true;
}

std::optional<std::string> Yonlendirici::calistir(std::string_view satir)
{
    hata_.clear();
    std::string ad;
    std::string arguman;
    if (satir == "!") {
        if (!son_ad_) {
            hata_ = "tekrarlanacak komut yok";
            return std::nullopt;
        }
        ad = *son_ad_;
        arguman = son_arguman_;
    } else {
        const std::size_t bosluk = satir.find(' ');
        ad = std::string(satir.substr(0, bosluk));
        if (bosluk != std::string_view::npos) {
            arguman = std::string(satir.substr(bosluk + 1));
        }
    }
    const auto it = std::find_if(kayitlar_.begin(), kayitlar_.end(), [&ad](const Kayit& k) { return k.ad == ad; });
    if (it == kayitlar_.end()) {
        hata_ = "bilinmeyen komut: " + ad;
        return std::nullopt;
    }
    // İşleyici yönlendiriciyi değiştirebilir (vektör büyüyebilir ya da kayıt silinebilir): kopyasını çalıştır.
    const Isleyici isleyici = it->isleyici;
    son_ad_ = ad;
    son_arguman_ = arguman;
    return isleyici(arguman);
}

std::vector<std::string_view> Yonlendirici::adlar() const
{
    std::vector<std::string_view> sonuc;
    sonuc.reserve(kayitlar_.size());
    for (const Kayit& k : kayitlar_) {
        sonuc.emplace_back(k.ad);
    }
    return sonuc;
}

std::string_view Yonlendirici::son_hata() const
{
    return hata_;
}

std::size_t cikti_yaz(std::span<char> hedef, std::string_view metin)
{
    if (hedef.empty()) {
        return 0;
    }
    const std::size_t n = std::min(metin.size(), hedef.size() - 1u);
    std::memcpy(hedef.data(), metin.data(), n);
    hedef[n] = '\0';
    return n;
}
