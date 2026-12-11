#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <system_error>
#include <thread>
#include <vector>

#include "cihaz.hpp"
#include "olay_kuyrugu.hpp"
#include "test.h"
#include "veriyolu.hpp"

namespace {

constexpr int PLANLANAN = 8;
constexpr std::uint8_t EEPROM = 0x50;

std::atomic<const char*> g_ad{""};
std::atomic<long long> g_bitis{0};

long long simdi_ms()
{
    using namespace std::chrono;
    return duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count();
}

// Kilitlenen testi yakalar: süre dolarsa o ana kadarki sonucu yazıp süreci sonlandırır.
void bekci()
{
    for (;;) {
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
        const long long b = g_bitis.load();
        if ((b != 0) && (simdi_ms() > b)) {
            std::printf("  hata: zaman asimi, test bitmedi (kilitlenme?)\n");
            std::printf("TEST %s KALDI\n", g_ad.load());
            std::printf("SONUC %d/%d\n", test__gecen, PLANLANAN);
            std::fflush(stdout);
            std::_Exit(1);
        }
    }
}

void calistir(const char* ad, void (*fn)(), int saniye)
{
    g_ad = ad;
    g_bitis = simdi_ms() + saniye * 1000LL;
    test__calistir(ad, fn);
    g_bitis = 0;
}

std::span<const std::uint8_t> bayt(const std::string& s)
{
    return {reinterpret_cast<const std::uint8_t*>(s.data()), s.size()};
}

std::size_t adrese_giden(const SahteCihaz& c, std::uint8_t adres)
{
    std::size_t n = 0;
    for (const auto& k : c.kayitlar()) {
        n += (k.adres == adres) ? 1u : 0u;
    }
    return n;
}

const std::string VERI = "veri";

void tek_aktarim_ve_nack()
{
    SahteCihaz c;
    Veriyolu yol(c);
    Gunluk g(yol, EEPROM, 8);
    yol.gunluk_bagla(&g);
    TEST_KONTROL(yol.aktar(0x10, bayt(VERI)));
    TEST_KONTROL(!yol.aktar(SahteCihaz::NACK_ADRESI, bayt(VERI)));
    const auto k = g.kopya();
    TEST_ESIT(1, k.size());
    if (k.size() == 1u) {
        TEST_METIN("NACK 0x7F", k[0].c_str());
    }
    TEST_ESIT(2, yol.aktarim_sayisi());
    TEST_ESIT(2, c.kayitlar().size());
}

void gunluk_bosaltma()
{
    SahteCihaz c;
    Veriyolu yol(c);
    Gunluk g(yol, EEPROM, 3);
    yol.gunluk_bagla(&g);
    g.yaz("a");
    g.yaz("bc");
    g.yaz("d");
    g.yaz("e"); // kapasite 3: "a" düşer
    TEST_ESIT(1, g.dusurulen());
    TEST_ESIT(3, g.bekleyen());
    TEST_ESIT(3, g.bosalt());
    TEST_ESIT(0, g.bekleyen());
    const auto k = c.kayitlar();
    TEST_ESIT(3, k.size());
    if (k.size() == 3u) {
        TEST_ESIT(EEPROM, k[0].adres);
        TEST_KONTROL(std::string(k[0].veri.begin(), k[0].veri.end()) == "bc");
        TEST_KONTROL(std::string(k[2].veri.begin(), k[2].veri.end()) == "e");
    }
    TEST_ESIT(0, g.bosalt());
}

void coklu_paket_tek()
{
    SahteCihaz c;
    Veriyolu yol(c);
    Gunluk g(yol, EEPROM, 8);
    yol.gunluk_bagla(&g);
    const Paket p[] = {{0x10, bayt(VERI)}, {SahteCihaz::NACK_ADRESI, bayt(VERI)}, {0x11, bayt(VERI)}};
    try {
        TEST_ESIT(2, yol.aktar_coklu(p));
        TEST_ESIT(3, yol.aktarim_sayisi());
        TEST_ESIT(1, g.bekleyen());
        TEST_ESIT(3, c.kayitlar().size());
    } catch (const std::system_error& e) {
        std::printf("  hata: system_error: %s\n", e.what());
        TEST_KONTROL(false);
    }
}

void kuyruk_kapaninca_bosalir()
{
    OlayKuyrugu q;
    TEST_KONTROL(q.gonder(1));
    TEST_KONTROL(q.gonder(2));
    TEST_KONTROL(q.gonder(3));
    q.kapat();
    TEST_KONTROL(!q.gonder(4));
    TEST_ESIT(3, q.boyut());
    TEST_ESIT(1, q.al().value_or(-1));
    TEST_ESIT(2, q.al().value_or(-1));
    TEST_ESIT(3, q.al().value_or(-1));
    TEST_KONTROL(!q.al().has_value());
    TEST_KONTROL(!q.al().has_value());
}

void kilitlenme_yok()
{
    SahteCihaz c;
    Veriyolu yol(c);
    Gunluk g(yol, EEPROM, 64);
    yol.gunluk_bagla(&g);
    constexpr int N = 2000;
    std::atomic<bool> bitti{false};
    std::atomic<int> hata{0};
    std::thread a([&] {
        try {
            for (int i = 0; i < N; ++i) {
                yol.aktar(SahteCihaz::NACK_ADRESI, bayt(VERI));
            }
        } catch (const std::system_error&) {
            hata.fetch_add(1);
        }
        bitti = true;
    });
    std::thread b([&] {
        try {
            while (!bitti.load()) {
                g.bosalt();
            }
        } catch (const std::system_error&) {
            hata.fetch_add(1);
        }
    });
    std::thread d([&] {
        try {
            for (int i = 0; i < N; ++i) {
                yol.aktar(0x10, bayt(VERI));
            }
        } catch (const std::system_error&) {
            hata.fetch_add(1);
        }
    });
    a.join();
    b.join();
    d.join();
    try {
        g.bosalt();
    } catch (const std::system_error&) {
        hata.fetch_add(1);
    }
    TEST_ESIT(0, hata.load());
    TEST_ESIT(0, c.cakisma());
    TEST_ESIT(0, g.bekleyen());
    TEST_ESIT(N, adrese_giden(c, EEPROM) + g.dusurulen());
    TEST_ESIT(N, adrese_giden(c, SahteCihaz::NACK_ADRESI));
}

void coklu_paket_eszamanli()
{
    SahteCihaz c(std::chrono::microseconds(5));
    Veriyolu yol(c);
    Gunluk g(yol, EEPROM, 4096);
    yol.gunluk_bagla(&g);
    constexpr int TUR = 300;
    std::atomic<int> hata{0};
    std::vector<std::thread> is;
    for (int t = 0; t < 4; ++t) {
        is.emplace_back([&, t] {
            const std::uint8_t taban = static_cast<std::uint8_t>(0x20 + t * 4);
            const Paket p[] = {{taban, bayt(VERI)}, {static_cast<std::uint8_t>(taban + 1), bayt(VERI)},
                               {SahteCihaz::NACK_ADRESI, bayt(VERI)}, {static_cast<std::uint8_t>(taban + 2), bayt(VERI)}};
            try {
                for (int i = 0; i < TUR; ++i) {
                    if (yol.aktar_coklu(p) != 3u) {
                        hata.fetch_add(1);
                    }
                }
            } catch (const std::system_error&) {
                hata.fetch_add(1);
            }
        });
    }
    is.emplace_back([&] {
        try {
            for (int i = 0; i < TUR; ++i) {
                yol.aktar(0x60, bayt(VERI));
                g.bosalt();
            }
        } catch (const std::system_error&) {
            hata.fetch_add(1);
        }
    });
    for (auto& x : is) {
        x.join();
    }
    TEST_ESIT(0, hata.load());
    TEST_ESIT(0, c.cakisma());
    // Her toplu gönderimin dört paketi kayıtta bitişik olmalı.
    const auto k = c.kayitlar();
    int bolunen = 0;
    for (std::size_t i = 0; i < k.size(); ++i) {
        const unsigned a = k[i].adres;
        if ((a >= 0x20u) && (a < 0x30u) && ((a - 0x20u) % 4u == 0u)) {
            const bool tam = (i + 3 < k.size()) && (k[i + 1].adres == a + 1u) &&
                             (k[i + 2].adres == SahteCihaz::NACK_ADRESI) && (k[i + 3].adres == a + 2u);
            bolunen += tam ? 0 : 1;
        }
    }
    TEST_ESIT(0, bolunen);
    TEST_ESIT(4 * TUR * 4 + TUR + static_cast<int>(adrese_giden(c, EEPROM)), static_cast<int>(yol.aktarim_sayisi()));
}

void kuyruk_kapat_hepsini_uyandirir()
{
    OlayKuyrugu q;
    std::atomic<int> bos_donen{0};
    std::vector<std::thread> t;
    for (int i = 0; i < 4; ++i) {
        t.emplace_back([&] {
            if (!q.al().has_value()) {
                bos_donen.fetch_add(1);
            }
        });
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
    q.kapat();
    for (auto& x : t) {
        x.join();
    }
    TEST_ESIT(4, bos_donen.load());
}

void kuyruk_stres()
{
    OlayKuyrugu q;
    constexpr int URETICI = 3;
    constexpr int TUKETICI = 4;
    constexpr int ADET = 20000;
    std::atomic<long long> toplam{0};
    std::atomic<int> sayi{0};
    std::vector<std::thread> uretici;
    std::vector<std::thread> tuketici;
    for (int c = 0; c < TUKETICI; ++c) {
        tuketici.emplace_back([&] {
            long long t = 0;
            int n = 0;
            while (auto o = q.al()) {
                t += *o;
                ++n;
            }
            toplam.fetch_add(t);
            sayi.fetch_add(n);
        });
    }
    for (int u = 0; u < URETICI; ++u) {
        uretici.emplace_back([&, u] {
            for (int i = 0; i < ADET; ++i) {
                q.gonder(u * ADET + i);
            }
        });
    }
    for (auto& x : uretici) {
        x.join();
    }
    q.kapat();
    for (auto& x : tuketici) {
        x.join();
    }
    const long long n = static_cast<long long>(URETICI) * ADET;
    TEST_ESIT(n, sayi.load());
    TEST_ESIT(n * (n - 1) / 2, toplam.load());
}

} // namespace

int main()
{
    std::thread(bekci).detach();
    calistir("tek_aktarim_ve_nack", tek_aktarim_ve_nack, 10);
    calistir("gunluk_bosaltma", gunluk_bosaltma, 10);
    calistir("coklu_paket_tek", coklu_paket_tek, 10);
    calistir("kuyruk_kapaninca_bosalir", kuyruk_kapaninca_bosalir, 10);
    calistir("kilitlenme_yok", kilitlenme_yok, 20);
    calistir("coklu_paket_eszamanli", coklu_paket_eszamanli, 20);
    calistir("kuyruk_kapat_hepsini_uyandirir", kuyruk_kapat_hepsini_uyandirir, 10);
    calistir("kuyruk_stres", kuyruk_stres, 20);
    return TEST_SONUC();
}
