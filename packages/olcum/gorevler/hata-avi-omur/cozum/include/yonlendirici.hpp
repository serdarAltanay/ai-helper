#pragma once

#include <cstddef>
#include <functional>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

// Seri konsol komut yönlendiricisi.
class Yonlendirici {
public:
    using Isleyici = std::function<std::string(std::string_view arguman)>;

    // Aynı adla kayıt varsa işleyicisi değiştirilir; yoksa sona eklenir.
    void kaydet(std::string_view ad, Isleyici isleyici);

    // Kayıt silindiyse true.
    bool sil(std::string_view ad);

    // satir: "<ad>" ya da "<ad> <argüman>" (argüman ilk boşluktan sonraki her şeydir; boşluk yoksa boş).
    // "!" en son başarıyla çalıştırılan komutu (adıyla) aynı argümanla yeniden çalıştırır; o komut
    // silinmişse ya da hiç komut çalıştırılmamışsa std::nullopt döner ve son_hata()
    // "tekrarlanacak komut yok" olur. Bilinmeyen komutta std::nullopt döner ve son_hata()
    // "bilinmeyen komut: <ad>" olur. Başarılı çalıştırmada son_hata() boştur.
    // İşleyiciler çalışırken aynı yönlendiricide kaydet/sil çağırabilir (kendilerini silmek dahil).
    std::optional<std::string> calistir(std::string_view satir);

    // Kayıtlı adlar, kayıt sırasıyla. Görünümler bir sonraki kaydet/sil çağrısına kadar geçerlidir.
    std::vector<std::string_view> adlar() const;

    // Son calistir çağrısının hata metni. Bir sonraki calistir çağrısına kadar geçerlidir.
    std::string_view son_hata() const;

private:
    struct Kayit {
        std::string ad;
        Isleyici isleyici;
    };

    std::vector<Kayit> kayitlar_;
    std::optional<std::string> son_ad_; // işaretçi değil ad: vektör yeniden tahsis edilebilir
    std::string son_arguman_;
    std::string hata_; // sahip olunan metin
};

// metni hedef'e NUL ile sonlandırarak kopyalar; sığmayan kısım kesilir. NUL hariç kopyalanan karakter
// sayısını döndürür. hedef boşsa hiçbir şey yazmaz ve 0 döndürür. hedef'in dışına asla yazmaz.
std::size_t cikti_yaz(std::span<char> hedef, std::string_view metin);
