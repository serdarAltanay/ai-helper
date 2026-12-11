#pragma once

#include <cstddef>
#include <functional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace kabuk {

inline constexpr std::size_t AZAMI_KOMUT = 16;  // "yardim" dahil
inline constexpr std::size_t AZAMI_ARGUMAN = 8; // komut adı dahil

enum class Hata { Yok, BilinmeyenKomut, CokFazlaArguman, KapanmamisTirnak, BosSatir, ZatenKayitli, TabloDolu };

struct Sonuc {
    Hata hata = Hata::Yok;
    int deger = 0;
};

using Argumanlar = std::span<const std::string_view>;
using Isleyici = std::function<int(Argumanlar)>;
using Yazici = std::function<void(std::string_view)>;

class Kabuk {
public:
    explicit Kabuk(Yazici yaz);

    Hata kaydet(std::string_view ad, std::string_view yardim, Isleyici isleyici);
    Sonuc calistir(std::string_view satir);
    std::size_t komut_sayisi() const noexcept { return komutlar_.size(); }

private:
    struct Komut {
        std::string ad;
        std::string yardim;
        Isleyici isleyici;
        bool yerlesik = false;
    };

    void yaz(std::string_view metin) const;
    void yardim_listele() const;

    Yazici yaz_;
    std::vector<Komut> komutlar_;
};

} // namespace kabuk
