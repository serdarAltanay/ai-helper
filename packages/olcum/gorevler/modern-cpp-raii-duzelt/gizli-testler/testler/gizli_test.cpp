#include <array>
#include <cstddef>
#include <cstring>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>

#include "dma.hpp"
#include "sahte_dma.h"
#include "test.h"

namespace {

template <class F>
bool hata_firlatir(F f)
{
    try {
        f();
    } catch (const DmaHatasi&) {
        return true;
    }
    return false;
}

bool sonu(const std::string& metin, const std::string& son)
{
    return metin.size() >= son.size() && metin.compare(metin.size() - son.size(), son.size(), son) == 0;
}

void kanal_temel()
{
    sahte_sifirla(2);
    {
        DmaKanali bos;
        TEST_KONTROL(!bos.gecerli());
        DmaKanali a(1);
        TEST_KONTROL(a.gecerli());
        TEST_ESIT(3, a.tutamak());
        DmaKanali b(2);
        TEST_ESIT(2, sahte_acik_kanal());
        TEST_KONTROL(hata_firlatir([] { DmaKanali c(3); }));
        TEST_ESIT(2, sahte_acik_kanal());
    }
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_hata());
}

void kanal_tasima_yapici()
{
    sahte_sifirla(4);
    {
        DmaKanali a(1);
        const dma_kanal_t h = a.tutamak();
        DmaKanali b(std::move(a));
        TEST_KONTROL(!a.gecerli());
        TEST_KONTROL(b.gecerli());
        TEST_ESIT(h, b.tutamak());
        std::vector<DmaKanali> v;
        v.push_back(std::move(b));
        v.emplace_back(2);
        v.emplace_back(3);
        TEST_ESIT(3, sahte_acik_kanal());
    }
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_hata());
}

void kanal_tasima_atama()
{
    sahte_sifirla(4);
    {
        DmaKanali a(1);
        DmaKanali b(2);
        const dma_kanal_t hb = b.tutamak();
        a = std::move(b);
        TEST_ESIT(1, sahte_acik_kanal()); // a'nın eski kanalı hemen kapanmalı
        TEST_ESIT(hb, a.tutamak());
        TEST_KONTROL(!b.gecerli());
        DmaKanali& takma = a;
        a = std::move(takma); // kendine taşıma
        TEST_KONTROL(a.gecerli());
        TEST_ESIT(hb, a.tutamak());
        TEST_ESIT(1, sahte_acik_kanal());
        DmaKanali bos;
        a = std::move(bos);
        TEST_KONTROL(!a.gecerli());
        TEST_ESIT(0, sahte_acik_kanal());
    }
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_hata());
}

void kanal_birak()
{
    sahte_sifirla(4);
    dma_kanal_t h = DMA_GECERSIZ;
    {
        DmaKanali a(1);
        h = a.birak();
        TEST_KONTROL(!a.gecerli());
        TEST_ESIT(DMA_GECERSIZ, a.birak());
    }
    TEST_ESIT(1, sahte_acik_kanal());
    dma_kanal_kapat(h);
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_hata());
}

void tip_ozellikleri()
{
    TEST_KONTROL(!std::is_copy_constructible_v<DmaKanali>);
    TEST_KONTROL(!std::is_copy_assignable_v<DmaKanali>);
    TEST_KONTROL(std::is_nothrow_move_constructible_v<DmaKanali>);
    TEST_KONTROL(std::is_nothrow_move_assignable_v<DmaKanali>);
    TEST_KONTROL(!std::is_copy_constructible_v<KilitliTampon>);
    TEST_KONTROL(!std::is_copy_assignable_v<KilitliTampon>);
    TEST_KONTROL(std::is_nothrow_move_constructible_v<KilitliTampon>);
    TEST_KONTROL(std::is_nothrow_move_assignable_v<KilitliTampon>);
    TEST_KONTROL(!std::is_copy_constructible_v<DmaAktarim>);
    TEST_KONTROL(!std::is_copy_assignable_v<DmaAktarim>);
    TEST_KONTROL(std::is_move_constructible_v<DmaAktarim>);
    TEST_KONTROL(std::is_move_assignable_v<DmaAktarim>);
}

void tampon_vektor()
{
    sahte_sifirla(4);
    std::array<std::byte, 64> alan{};
    {
        std::vector<KilitliTampon> v;
        for (int i = 0; i < 8; ++i) {
            v.push_back(KilitliTampon(std::span<std::byte>(alan).subspan(static_cast<std::size_t>(i) * 8u, 8u)));
        }
        TEST_ESIT(8, sahte_kilitli_tampon());
        TEST_ESIT(0, sahte_hata());
        KilitliTampon t = std::move(v[3]);
        TEST_ESIT(-1, v[3].jeton());
        TEST_KONTROL(t.jeton() >= 0);
        TEST_KONTROL(t.alan().data() == alan.data() + 24);
        v[0] = std::move(t);
        TEST_ESIT(7, sahte_kilitli_tampon());
        v.erase(v.begin() + 1);
        TEST_ESIT(6, sahte_kilitli_tampon());
    }
    TEST_ESIT(0, sahte_kilitli_tampon());
    TEST_ESIT(0, sahte_hata());
    TEST_KONTROL(hata_firlatir([] { KilitliTampon bos(std::span<std::byte>{}); }));
    TEST_ESIT(0, sahte_hata());
}

void aktarim_basarili()
{
    sahte_sifirla(4);
    std::array<std::byte, 8> kaynak{};
    std::array<std::byte, 6> hedef{};
    for (std::size_t i = 0; i < kaynak.size(); ++i) {
        kaynak[i] = static_cast<std::byte>(0xA0 + i);
    }
    {
        DmaAktarim t(1, kaynak, hedef);
        TEST_ESIT(1, sahte_acik_kanal());
        TEST_ESIT(2, sahte_kilitli_tampon());
        t.baslat();
        TEST_ESIT(1, sahte_baslatilan());
        TEST_ESIT(0xA5, static_cast<int>(hedef[5]));
        TEST_ESIT(0xA0, static_cast<int>(hedef[0]));
    }
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_kilitli_tampon());
    TEST_ESIT(0, sahte_hata());
    // edinme: kanal, kaynak, hedef; bırakma tersi
    TEST_METIN("K+3 T+0 T+1 T-1 T-0 K-3 ", sahte_gunluk().c_str());
}

void aktarim_istisna_guvenligi()
{
    std::array<std::byte, 8> kaynak{};
    std::array<std::byte, 8> hedef{};

    sahte_sifirla(4);
    sahte_kilit_hatasi(2); // hedef kilitlenemez
    TEST_KONTROL(hata_firlatir([&] { DmaAktarim t(1, kaynak, hedef); }));
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_kilitli_tampon());
    TEST_ESIT(0, sahte_hata());
    TEST_KONTROL(sonu(sahte_gunluk(), "T-0 K-3 "));

    sahte_sifirla(4);
    sahte_kilit_hatasi(1); // kaynak kilitlenemez
    TEST_KONTROL(hata_firlatir([&] { DmaAktarim t(1, kaynak, hedef); }));
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_kilitli_tampon());
    TEST_ESIT(0, sahte_hata());

    sahte_sifirla(0); // kanal yok: hiç kilitleme denenmemeli
    TEST_KONTROL(hata_firlatir([&] { DmaAktarim t(1, kaynak, hedef); }));
    TEST_ESIT(0, sahte_kilit_denemesi());
    TEST_ESIT(0, sahte_kilitli_tampon());
    TEST_ESIT(0, sahte_hata());
}

void aktarim_tasima()
{
    sahte_sifirla(4);
    std::array<std::byte, 4> k1{std::byte{1}, std::byte{2}, std::byte{3}, std::byte{4}};
    std::array<std::byte, 4> h1{};
    std::array<std::byte, 4> k2{std::byte{9}, std::byte{9}, std::byte{9}, std::byte{9}};
    std::array<std::byte, 4> h2{};
    {
        DmaAktarim a(1, k1, h1);
        DmaAktarim b(std::move(a));
        TEST_ESIT(1, sahte_acik_kanal());
        TEST_ESIT(2, sahte_kilitli_tampon());
        b.baslat();
        TEST_ESIT(4, static_cast<int>(h1[3]));
        TEST_KONTROL(hata_firlatir([&] { a.baslat(); }));

        DmaAktarim c(2, k2, h2);
        TEST_ESIT(2, sahte_acik_kanal());
        c = std::move(b); // c'nin eski kaynakları hemen bırakılmalı
        TEST_ESIT(1, sahte_acik_kanal());
        TEST_ESIT(2, sahte_kilitli_tampon());
        c.baslat();
        TEST_ESIT(2, sahte_baslatilan());
        TEST_ESIT(0, static_cast<int>(h2[0]));
    }
    TEST_ESIT(0, sahte_acik_kanal());
    TEST_ESIT(0, sahte_kilitli_tampon());
    TEST_ESIT(0, sahte_hata());
}

} // namespace

int main()
{
    TEST_CALISTIR(kanal_temel);
    TEST_CALISTIR(kanal_tasima_yapici);
    TEST_CALISTIR(kanal_tasima_atama);
    TEST_CALISTIR(kanal_birak);
    TEST_CALISTIR(tip_ozellikleri);
    TEST_CALISTIR(tampon_vektor);
    TEST_CALISTIR(aktarim_basarili);
    TEST_CALISTIR(aktarim_istisna_guvenligi);
    TEST_CALISTIR(aktarim_tasima);
    return TEST_SONUC();
}
