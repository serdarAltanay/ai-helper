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
 *
 * Gerçekleme: yuvalar dizisi üzerinde indeksli çift bağlı liste (kullanım sırası) + doğrusal yoklamalı
 * özet tablosu (silmede geriye kaydırma; mezar taşı yok, bu yüzden tablo bozulmaz).
 */
#include <cstddef>
#include <functional>
#include <new>
#include <optional>
#include <utility>

template <typename Anahtar, typename Deger, std::size_t Kapasite, typename Ozet = std::hash<Anahtar>>
class LruOnbellek {
    static_assert(Kapasite > 0, "kapasite sifir olamaz");

    static constexpr std::size_t tablo_boyu()
    {
        std::size_t n = 1;
        while (n < 2 * Kapasite) {
            n <<= 1;
        }
        return n;
    }
    static constexpr std::size_t T = tablo_boyu();
    static constexpr std::size_t MASKE = T - 1;
    static constexpr std::size_t YOK = static_cast<std::size_t>(-1);

    struct Yuva {
        Anahtar anahtar{};
        std::size_t onceki = YOK;
        std::size_t sonraki = YOK;
        alignas(Deger) unsigned char depo[sizeof(Deger)];

        Deger &deger() { return *std::launder(reinterpret_cast<Deger *>(depo)); }
        const Deger &deger() const { return *std::launder(reinterpret_cast<const Deger *>(depo)); }
    };

public:
    LruOnbellek()
    {
        for (std::size_t i = 0; i < Kapasite; ++i) {
            yuvalar_[i].sonraki = i + 1 < Kapasite ? i + 1 : YOK;
        }
        for (std::size_t i = 0; i < T; ++i) {
            tablo_[i] = 0;
        }
    }
    ~LruOnbellek() { temizle(); }
    LruOnbellek(const LruOnbellek &) = delete;
    LruOnbellek &operator=(const LruOnbellek &) = delete;

    static constexpr std::size_t kapasite() { return Kapasite; }

    std::size_t boyut() const { return boyut_; }

    Deger *bul(const Anahtar &anahtar)
    {
        const std::size_t y = yuva_bul(anahtar);
        if (y == YOK) {
            return nullptr;
        }
        one_al(y);
        return &yuvalar_[y].deger();
    }

    const Deger *bak(const Anahtar &anahtar) const
    {
        const std::size_t y = yuva_bul(anahtar);
        return y == YOK ? nullptr : &yuvalar_[y].deger();
    }

    std::optional<std::pair<Anahtar, Deger>> ekle(const Anahtar &anahtar, Deger deger)
    {
        std::size_t konum = tablo_konumu(anahtar);
        if (tablo_[konum] != 0) {
            const std::size_t y = tablo_[konum] - 1;
            yuvalar_[y].deger().~Deger();
            ::new (static_cast<void *>(yuvalar_[y].depo)) Deger(std::move(deger));
            one_al(y);
            return std::nullopt;
        }
        std::optional<std::pair<Anahtar, Deger>> cikan;
        if (boyut_ == Kapasite) {
            const std::size_t e = son_;
            cikan.emplace(yuvalar_[e].anahtar, std::move(yuvalar_[e].deger()));
            yuva_kaldir(e);
            konum = tablo_konumu(anahtar); /* tablo kaydırılmış olabilir */
        }
        const std::size_t y = bos_;
        bos_ = yuvalar_[y].sonraki;
        yuvalar_[y].anahtar = anahtar;
        ::new (static_cast<void *>(yuvalar_[y].depo)) Deger(std::move(deger));
        basa_bagla(y);
        tablo_[konum] = y + 1;
        ++boyut_;
        return cikan;
    }

    bool sil(const Anahtar &anahtar)
    {
        const std::size_t y = yuva_bul(anahtar);
        if (y == YOK) {
            return false;
        }
        yuva_kaldir(y);
        return true;
    }

    void temizle()
    {
        while (bas_ != YOK) {
            yuva_kaldir(bas_);
        }
    }

    template <typename F>
    void her_biri(F &&f) const
    {
        for (std::size_t y = bas_; y != YOK; y = yuvalar_[y].sonraki) {
            f(static_cast<const Anahtar &>(yuvalar_[y].anahtar), yuvalar_[y].deger());
        }
    }

private:
    static std::size_t ev(const Anahtar &a) { return static_cast<std::size_t>(Ozet{}(a)) & MASKE; }

    /* Anahtarın tablo konumu ya da (yoksa) ekleneceği boş konum. Tablo hiç dolmaz (T >= 2 * Kapasite). */
    std::size_t tablo_konumu(const Anahtar &a) const
    {
        std::size_t i = ev(a);
        while (tablo_[i] != 0 && !(yuvalar_[tablo_[i] - 1].anahtar == a)) {
            i = (i + 1) & MASKE;
        }
        return i;
    }

    std::size_t yuva_bul(const Anahtar &a) const
    {
        const std::size_t k = tablo_konumu(a);
        return tablo_[k] == 0 ? YOK : tablo_[k] - 1;
    }

    /* Doğrusal yoklamada geriye kaydırmalı silme. */
    void tablodan_sil(std::size_t i)
    {
        for (;;) {
            tablo_[i] = 0;
            std::size_t j = i;
            for (;;) {
                j = (j + 1) & MASKE;
                if (tablo_[j] == 0) {
                    return;
                }
                const std::size_t k = ev(yuvalar_[tablo_[j] - 1].anahtar);
                /* k, (i, j] döngüsel aralığındaysa j yerinde kalabilir. */
                const bool yerinde = i <= j ? (i < k && k <= j) : (i < k || k <= j);
                if (!yerinde) {
                    break;
                }
            }
            tablo_[i] = tablo_[j];
            i = j;
        }
    }

    void ayir(std::size_t y)
    {
        Yuva &v = yuvalar_[y];
        if (v.onceki != YOK) {
            yuvalar_[v.onceki].sonraki = v.sonraki;
        } else {
            bas_ = v.sonraki;
        }
        if (v.sonraki != YOK) {
            yuvalar_[v.sonraki].onceki = v.onceki;
        } else {
            son_ = v.onceki;
        }
        v.onceki = YOK;
        v.sonraki = YOK;
    }

    void basa_bagla(std::size_t y)
    {
        Yuva &v = yuvalar_[y];
        v.onceki = YOK;
        v.sonraki = bas_;
        if (bas_ != YOK) {
            yuvalar_[bas_].onceki = y;
        } else {
            son_ = y;
        }
        bas_ = y;
    }

    void one_al(std::size_t y)
    {
        if (bas_ != y) {
            ayir(y);
            basa_bagla(y);
        }
    }

    void yuva_kaldir(std::size_t y)
    {
        tablodan_sil(tablo_konumu(yuvalar_[y].anahtar));
        ayir(y);
        yuvalar_[y].deger().~Deger();
        yuvalar_[y].sonraki = bos_;
        bos_ = y;
        --boyut_;
    }

    Yuva yuvalar_[Kapasite];
    std::size_t tablo_[T];
    std::size_t bas_ = YOK; /* en yeni */
    std::size_t son_ = YOK; /* en eski */
    std::size_t bos_ = 0;   /* boş yuvalar, sonraki ile bağlı */
    std::size_t boyut_ = 0;
};
