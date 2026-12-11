#pragma once
/*
 * Sabit kapasiteli LRU (en uzun süredir kullanılmayanı çıkar) önbellek.
 *
 * - Dinamik bellek kullanmaz: bütün depolama nesnenin içindedir; hiçbir işlem operator new çağırmaz.
 * - Anahtar: varsayılan kurulabilir, kopyalanabilir, == ile karşılaştırılabilir; Ozet ile özetlenir.
 *   Ozet kötü olabilir (ör. her anahtar için aynı değer): önbellek yine doğru çalışmalı.
 * - Deger: yalnız taşıyarak kurulabilir olması gerekir; varsayılan kurucusu, kopyalaması ya da atama
 *   işleci olmayabilir. Önbellekte o an bulunmayan değerler için hiçbir Deger nesnesi canlı tutulmaz
 *   (boş önbellek hiç Deger kurmaz); çıkarılan/silinen değerler hemen yok edilir.
 * - bul, bak, ekle ve sil ortalama O(1) olmalı (kapasite birkaç binlik, milyonlarca işlem); çok sayıda
 *   ekle/sil sonrasında da yavaşlamamalı.
 *
 * Kullanım sırası: en yeni = en son bul ya da ekle ile dokunulan girdi.
 */
#include <cstddef>
#include <functional>
#include <optional>
#include <utility>

template <typename Anahtar, typename Deger, std::size_t Kapasite, typename Ozet = std::hash<Anahtar>>
class LruOnbellek {
    static_assert(Kapasite > 0, "kapasite sifir olamaz");

public:
    LruOnbellek() = default;
    ~LruOnbellek() = default;
    LruOnbellek(const LruOnbellek &) = delete;
    LruOnbellek &operator=(const LruOnbellek &) = delete;

    static constexpr std::size_t kapasite() { return Kapasite; }

    /* Girdi sayısı. */
    std::size_t boyut() const { return 0; }

    /* Anahtar varsa değerinin adresini döndürür ve girdiyi en yeni yapar; yoksa nullptr. */
    Deger *bul(const Anahtar &anahtar)
    {
        (void)anahtar;
        return nullptr;
    }

    /* bul gibi, ama kullanım sırasını değiştirmez. */
    const Deger *bak(const Anahtar &anahtar) const
    {
        (void)anahtar;
        return nullptr;
    }

    /*
     * Anahtar varsa değerini yenisiyle değiştirir, girdiyi en yeni yapar ve boş döner.
     * Yoksa girdiyi en yeni olarak ekler; önbellek doluysa önce en eski girdi çıkarılır ve
     * (anahtar, değer) çifti olarak döndürülür.
     */
    std::optional<std::pair<Anahtar, Deger>> ekle(const Anahtar &anahtar, Deger deger)
    {
        (void)anahtar;
        (void)deger;
        return std::nullopt;
    }

    /* Anahtar varsa girdiyi siler ve true döner. */
    bool sil(const Anahtar &anahtar)
    {
        (void)anahtar;
        return false;
    }

    /* Bütün girdileri siler. */
    void temizle() {}

    /* Girdileri en yeniden en eskiye f(const Anahtar&, const Deger&) ile dolaşır; sırayı değiştirmez. */
    template <typename F>
    void her_biri(F &&f) const
    {
        (void)f;
    }
};
