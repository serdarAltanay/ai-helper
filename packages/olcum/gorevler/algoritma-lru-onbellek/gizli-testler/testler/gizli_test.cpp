#include <cstdint>
#include <cstdlib>
#include <list>
#include <memory>
#include <new>
#include <string>
#include <unordered_map>
#include <vector>

#define TEST_AYRI_ZAMAN_ASIMI_SN 10
#include "lru.hpp"
#include "test_ayri.h"

/* ---- ayırma sayacı ---- */
static long ayirma_sayisi = 0;
void *operator new(std::size_t n)
{
    ++ayirma_sayisi;
    void *p = std::malloc(n != 0 ? n : 1);
    if (p == nullptr) {
        throw std::bad_alloc();
    }
    return p;
}
void operator delete(void *p) noexcept { std::free(p); }
void operator delete(void *p, std::size_t) noexcept { std::free(p); }

/* ---- yardımcılar ---- */
template <typename C>
static std::vector<int> anahtarlar(const C &c)
{
    std::vector<int> v;
    c.her_biri([&v](const int &a, const auto &) { v.push_back(a); });
    return v;
}

static bool esit(const std::vector<int> &a, std::initializer_list<int> b) { return a == std::vector<int>(b); }

/* Varsayılan kurucusu, kopyası ve ataması olmayan, canlı nesneleri sayan değer türü. */
struct Sayac {
    static inline int canli = 0;
    int deger;
    explicit Sayac(int d) : deger(d) { ++canli; }
    Sayac(Sayac &&o) noexcept : deger(o.deger) { ++canli; }
    Sayac(const Sayac &) = delete;
    Sayac &operator=(const Sayac &) = delete;
    Sayac &operator=(Sayac &&) = delete;
    ~Sayac() { --canli; }
};

struct KotuOzet {
    std::size_t operator()(int) const { return 0; }
};

struct YariOzet { /* yalnız iki farklı özet */
    std::size_t operator()(int a) const { return static_cast<std::size_t>(a & 1) * 7u; }
};

/* ---------------------------------------------------------------- testler */

static void temel(void)
{
    static_assert(LruOnbellek<int, int, 7>::kapasite() == 7);
    LruOnbellek<int, int, 4> c;
    TEST_ESIT(0u, c.boyut());
    TEST_KONTROL(c.bul(1) == nullptr);
    TEST_KONTROL(!c.ekle(1, 10).has_value());
    TEST_KONTROL(!c.ekle(2, 20).has_value());
    TEST_KONTROL(!c.ekle(3, 30).has_value());
    TEST_ESIT(3u, c.boyut());
    int *d = c.bul(2);
    TEST_KONTROL(d != nullptr);
    if (d != nullptr) {
        TEST_ESIT(20, *d);
        *d = 21;
    }
    TEST_KONTROL(c.bak(2) != nullptr && *c.bak(2) == 21);
    TEST_KONTROL(c.bul(4) == nullptr);
    TEST_KONTROL(esit(anahtarlar(c), {2, 3, 1}));
}

static void cikarma_sirasi(void)
{
    LruOnbellek<int, int, 3> c;
    c.ekle(1, 10);
    c.ekle(2, 20);
    c.ekle(3, 30);
    (void)c.bul(1);
    auto r = c.ekle(4, 40);
    TEST_KONTROL(r.has_value());
    if (r) {
        TEST_ESIT(2, r->first);
        TEST_ESIT(20, r->second);
    }
    TEST_KONTROL(esit(anahtarlar(c), {4, 1, 3}));
    r = c.ekle(5, 50);
    TEST_KONTROL(r.has_value() && r->first == 3 && r->second == 30);
    r = c.ekle(6, 60);
    TEST_KONTROL(r.has_value() && r->first == 1 && r->second == 10);
    TEST_KONTROL(esit(anahtarlar(c), {6, 5, 4}));
    TEST_ESIT(3u, c.boyut());
}

static void guncelleme_ve_bak(void)
{
    LruOnbellek<int, int, 3> c;
    c.ekle(1, 10);
    c.ekle(2, 20);
    c.ekle(3, 30);
    TEST_KONTROL(!c.ekle(1, 11).has_value()); /* güncelleme: çıkarma yok, en yeni olur */
    TEST_ESIT(3u, c.boyut());
    TEST_KONTROL(esit(anahtarlar(c), {1, 3, 2}));
    const auto &sabit = c;
    TEST_KONTROL(sabit.bak(2) != nullptr && *sabit.bak(2) == 20);
    TEST_KONTROL(esit(anahtarlar(c), {1, 3, 2})); /* bak sırayı değiştirmez */
    auto r = c.ekle(4, 40);
    TEST_KONTROL(r.has_value() && r->first == 2);
    TEST_KONTROL(c.bak(2) == nullptr);
    TEST_KONTROL(c.bak(1) != nullptr && *c.bak(1) == 11);
}

static void sil_ve_temizle(void)
{
    LruOnbellek<int, int, 4> c;
    for (int i = 1; i <= 4; ++i) {
        c.ekle(i, i * 10);
    }
    TEST_KONTROL(c.sil(4)); /* en yeni */
    TEST_KONTROL(c.sil(1)); /* en eski */
    TEST_KONTROL(!c.sil(1));
    TEST_KONTROL(!c.sil(99));
    TEST_ESIT(2u, c.boyut());
    TEST_KONTROL(esit(anahtarlar(c), {3, 2}));
    TEST_KONTROL(!c.ekle(5, 50).has_value());
    TEST_KONTROL(!c.ekle(6, 60).has_value());
    auto r = c.ekle(7, 70);
    TEST_KONTROL(r.has_value() && r->first == 2);
    TEST_KONTROL(c.sil(5)); /* ortadan */
    TEST_KONTROL(esit(anahtarlar(c), {7, 6, 3}));
    c.temizle();
    TEST_ESIT(0u, c.boyut());
    TEST_KONTROL(anahtarlar(c).empty());
    TEST_KONTROL(c.bul(3) == nullptr);
    for (int i = 10; i < 14; ++i) {
        TEST_KONTROL(!c.ekle(i, i).has_value());
    }
    TEST_KONTROL(esit(anahtarlar(c), {13, 12, 11, 10}));
}

static void deger_omru(void)
{
    {
        LruOnbellek<int, Sayac, 3> c;
        TEST_ESIT(0, Sayac::canli); /* boş önbellek Deger kurmaz */
        c.ekle(1, Sayac(10));
        c.ekle(2, Sayac(20));
        c.ekle(3, Sayac(30));
        TEST_ESIT(3, Sayac::canli);
        auto r = c.ekle(4, Sayac(40));
        TEST_KONTROL(r.has_value() && r->first == 1 && r->second.deger == 10);
        TEST_ESIT(4, Sayac::canli); /* 3 önbellekte + 1 dönen */
        r.reset();
        TEST_ESIT(3, Sayac::canli);
        TEST_KONTROL(!c.ekle(2, Sayac(22)).has_value());
        TEST_ESIT(3, Sayac::canli);
        TEST_KONTROL(c.bul(2) != nullptr && c.bul(2)->deger == 22);
        TEST_KONTROL(c.sil(3));
        TEST_ESIT(2, Sayac::canli);
        c.temizle();
        TEST_ESIT(0, Sayac::canli);
        c.ekle(5, Sayac(50));
        c.ekle(6, Sayac(60));
        TEST_ESIT(2, Sayac::canli);
    }
    TEST_ESIT(0, Sayac::canli); /* yıkıcı kalanları yok eder */

    LruOnbellek<int, std::unique_ptr<int>, 2> u;
    u.ekle(1, std::make_unique<int>(100));
    u.ekle(2, std::make_unique<int>(200));
    auto r = u.ekle(3, std::make_unique<int>(300));
    TEST_KONTROL(r.has_value() && r->first == 1 && r->second != nullptr && *r->second == 100);
    std::unique_ptr<int> *p = u.bul(2);
    TEST_KONTROL(p != nullptr && *p != nullptr && **p == 200);
}

static void dinamik_bellek_yok(void)
{
    static LruOnbellek<int, int, 256> c;
    const long once = ayirma_sayisi;
    for (int i = 0; i < 5000; ++i) {
        (void)c.ekle(i % 700, i);
        (void)c.bul((i * 7) % 700);
        if (i % 5 == 0) {
            (void)c.sil((i * 3) % 700);
        }
    }
    c.temizle();
    TEST_ESIT(once, ayirma_sayisi);
}

static void dizgi_anahtar(void)
{
    LruOnbellek<std::string, int, 2> c;
    c.ekle("adc0", 1);
    c.ekle("adc1", 2);
    TEST_KONTROL(c.bul("adc0") != nullptr);
    auto r = c.ekle("uart", 3);
    TEST_KONTROL(r.has_value() && r->first == "adc1" && r->second == 2);
    TEST_KONTROL(c.bak("uart") != nullptr && *c.bak("uart") == 3);
    TEST_KONTROL(c.bak("adc1") == nullptr);
}

/* Başvuru modeli: std::list + unordered_map. */
struct Model {
    std::size_t kap;
    std::list<std::pair<int, int>> sira; /* önde en yeni */
    std::unordered_map<int, std::list<std::pair<int, int>>::iterator> harita;

    const int *bul(int a)
    {
        auto it = harita.find(a);
        if (it == harita.end()) {
            return nullptr;
        }
        sira.splice(sira.begin(), sira, it->second);
        return &it->second->second;
    }
    std::optional<std::pair<int, int>> ekle(int a, int d)
    {
        auto it = harita.find(a);
        if (it != harita.end()) {
            it->second->second = d;
            sira.splice(sira.begin(), sira, it->second);
            return std::nullopt;
        }
        std::optional<std::pair<int, int>> cikan;
        if (sira.size() == kap) {
            cikan = sira.back();
            harita.erase(sira.back().first);
            sira.pop_back();
        }
        sira.emplace_front(a, d);
        harita[a] = sira.begin();
        return cikan;
    }
    bool sil(int a)
    {
        auto it = harita.find(a);
        if (it == harita.end()) {
            return false;
        }
        sira.erase(it->second);
        harita.erase(it);
        return true;
    }
};

template <typename C>
static int karsilastir(C &c, std::size_t kap, int anahtar_uzayi, long islem, std::uint32_t tohum)
{
    Model m{kap, {}, {}};
    int hata = 0;
    for (long i = 0; i < islem && hata == 0; ++i) {
        tohum = tohum * 1664525u + 1013904223u;
        const int a = static_cast<int>((tohum >> 8) % static_cast<std::uint32_t>(anahtar_uzayi));
        const unsigned tur = (tohum >> 28) % 10u;
        if (tur < 5u) {
            const int *b = m.bul(a);
            const int *g = c.bul(a);
            if ((b == nullptr) != (g == nullptr) || (b != nullptr && *b != *g)) {
                hata = 1;
            }
        } else if (tur < 8u) {
            const auto b = m.ekle(a, static_cast<int>(i));
            const auto g = c.ekle(a, static_cast<int>(i));
            if (b.has_value() != g.has_value() || (b && (b->first != g->first || b->second != g->second))) {
                hata = 2;
            }
        } else {
            if (m.sil(a) != c.sil(a)) {
                hata = 3;
            }
        }
        if (c.boyut() != m.sira.size()) {
            hata = 4;
        }
    }
    std::vector<int> beklenen;
    for (const auto &g : m.sira) {
        beklenen.push_back(g.first);
    }
    if (hata == 0 && anahtarlar(c) != beklenen) {
        hata = 5;
    }
    return hata;
}

static void cakisan_ozet(void)
{
    LruOnbellek<int, int, 16, KotuOzet> c;
    TEST_ESIT(0, karsilastir(c, 16, 40, 20000, 1u));
    LruOnbellek<int, int, 16, YariOzet> d;
    TEST_ESIT(0, karsilastir(d, 16, 64, 20000, 2u));
}

static void buyuk_rastgele(void)
{
    static LruOnbellek<int, int, 4096> c;
    TEST_ESIT(0, karsilastir(c, 4096, 9000, 3000000, 12345u));
}

static void silme_sonrasi_hiz(void)
{
    /* Çok sayıda ekle/sil'den sonra olmayan anahtar aramaları da hızlı kalmalı. */
    static LruOnbellek<int, int, 4096> c;
    for (int tur = 0; tur < 40; ++tur) {
        for (int i = 0; i < 4096; ++i) {
            (void)c.ekle(tur * 4096 + i, i);
        }
        for (int i = 0; i < 4096; ++i) {
            (void)c.sil(tur * 4096 + i);
        }
    }
    TEST_ESIT(0u, c.boyut());
    long bulunan = 0;
    for (int i = 0; i < 3000000; ++i) {
        if (c.bak(-1 - i) != nullptr) {
            ++bulunan;
        }
    }
    TEST_ESIT(0, bulunan);
    (void)c.ekle(5, 5);
    TEST_KONTROL(c.bak(5) != nullptr);
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(temel),         TEST_AYRI(cikarma_sirasi),     TEST_AYRI(guncelleme_ve_bak),
    TEST_AYRI(sil_ve_temizle), TEST_AYRI(deger_omru),        TEST_AYRI(dinamik_bellek_yok),
    TEST_AYRI(dizgi_anahtar), TEST_AYRI(cakisan_ozet),       TEST_AYRI(buyuk_rastgele),
    TEST_AYRI(silme_sonrasi_hiz),
};

int main(int argc, char **argv) { return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER)); }
