#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

#include "telemetri.hpp"
#include "test.h"

namespace {

constexpr int PLANLANAN = 6;

std::atomic<const char*> g_ad{""};
std::atomic<long long> g_bitis{0};

long long simdi_ms()
{
    using namespace std::chrono;
    return duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count();
}

void bekci()
{
    for (;;) {
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
        const long long b = g_bitis.load();
        if ((b != 0) && (simdi_ms() > b)) {
            std::printf("  hata: zaman asimi, test bitmedi\n");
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

Ornek ornek_uret(std::uint32_t i)
{
    Ornek o{};
    o.sira = i;
    o.kontrol = i;
    for (int k = 0; k < 14; ++k) {
        o.kanal[k] = static_cast<std::int32_t>(i * static_cast<std::uint32_t>(k + 1)) ^ (k * 7919);
        o.kontrol ^= static_cast<std::uint32_t>(o.kanal[k]);
    }
    return o;
}

bool tutarli(const Ornek& o)
{
    std::uint32_t x = o.sira;
    bool kanallar = true;
    for (int k = 0; k < 14; ++k) {
        x ^= static_cast<std::uint32_t>(o.kanal[k]);
        kanallar = kanallar && (o.kanal[k] == (static_cast<std::int32_t>(o.sira * static_cast<std::uint32_t>(k + 1)) ^ (k * 7919)));
    }
    return kanallar && (x == o.kontrol);
}

void tek_is_parcacigi()
{
    Telemetri t(2);
    t.paket_say(10);
    t.paket_say(5);
    TEST_ESIT(2, t.paket_sayisi());
    TEST_ESIT(15, t.bayt_sayisi());
    t.ornek_yaz(ornek_uret(7));
    const Ornek o = t.ornek_oku();
    TEST_ESIT(7, o.sira);
    TEST_KONTROL(tutarli(o));
    t.olay_ekle(4);
    t.olay_ekle(9);
    TEST_KONTROL((t.olaylar() == std::vector<int>{4, 9}));
    TEST_KONTROL(t.oturum_ac());
    TEST_KONTROL(t.oturum_ac());
    TEST_KONTROL(!t.oturum_ac());
    TEST_ESIT(2, t.aktif_oturum());
    t.oturum_kapat();
    TEST_KONTROL(t.oturum_ac());
}

void sayac_stres()
{
    Telemetri t(1);
    constexpr int IS = 8;
    constexpr int ADET = 100000;
    std::vector<std::thread> v;
    for (int i = 0; i < IS; ++i) {
        v.emplace_back([&] {
            for (int k = 0; k < ADET; ++k) {
                t.paket_say(3);
            }
        });
    }
    for (auto& x : v) {
        x.join();
    }
    TEST_ESIT(static_cast<long long>(IS) * ADET, t.paket_sayisi());
    TEST_ESIT(3LL * IS * ADET, t.bayt_sayisi());
}

void ornek_tutarli()
{
    Telemetri t(1);
    t.ornek_yaz(ornek_uret(0));
    constexpr std::uint32_t YAZIM = 200000;
    std::atomic<bool> bitti{false};
    std::atomic<int> yirtik{0};
    std::atomic<int> geri_giden{0};
    std::atomic<long long> okuma{0};
    std::vector<std::thread> okuyucular;
    for (int r = 0; r < 3; ++r) {
        okuyucular.emplace_back([&] {
            std::uint32_t son = 0;
            long long n = 0;
            while (!bitti.load()) {
                const Ornek o = t.ornek_oku();
                if (!tutarli(o)) {
                    yirtik.fetch_add(1);
                }
                if (o.sira < son) {
                    geri_giden.fetch_add(1);
                }
                son = o.sira;
                ++n;
            }
            okuma.fetch_add(n);
        });
    }
    std::thread yazici([&] {
        for (std::uint32_t i = 1; i <= YAZIM; ++i) {
            t.ornek_yaz(ornek_uret(i));
        }
        bitti = true;
    });
    yazici.join();
    for (auto& x : okuyucular) {
        x.join();
    }
    TEST_ESIT(0, yirtik.load());
    TEST_ESIT(0, geri_giden.load());
    TEST_KONTROL(okuma.load() > 0);
    TEST_ESIT(YAZIM, t.ornek_oku().sira);
}

void olay_stres()
{
    Telemetri t(1);
    constexpr int IS = 6;
    constexpr int ADET = 5000;
    std::vector<std::thread> v;
    for (int i = 0; i < IS; ++i) {
        v.emplace_back([&, i] {
            for (int k = 0; k < ADET; ++k) {
                t.olay_ekle(i * ADET + k);
            }
        });
    }
    for (auto& x : v) {
        x.join();
    }
    std::vector<int> o = t.olaylar();
    TEST_ESIT(IS * ADET, o.size());
    std::sort(o.begin(), o.end());
    bool sirali = o.size() == static_cast<std::size_t>(IS * ADET);
    for (std::size_t k = 0; sirali && k < o.size(); ++k) {
        sirali = o[k] == static_cast<int>(k);
    }
    TEST_KONTROL(sirali);
}

void oturum_siniri()
{
    constexpr int AZAMI = 3;
    Telemetri t(AZAMI);
    std::atomic<int> aktif{0};
    std::atomic<int> en_cok{0};
    std::atomic<long long> basarili{0};
    std::vector<std::thread> v;
    for (int i = 0; i < 8; ++i) {
        v.emplace_back([&] {
            for (int k = 0; k < 20000; ++k) {
                if (t.oturum_ac()) {
                    const int a = aktif.fetch_add(1) + 1;
                    int e = en_cok.load();
                    while (a > e && !en_cok.compare_exchange_weak(e, a)) {
                    }
                    basarili.fetch_add(1);
                    aktif.fetch_sub(1);
                    t.oturum_kapat();
                }
            }
        });
    }
    for (auto& x : v) {
        x.join();
    }
    TEST_KONTROL(en_cok.load() <= AZAMI);
    TEST_KONTROL(basarili.load() > 0);
    TEST_ESIT(0, t.aktif_oturum());
}

void karisik_yuk()
{
    Telemetri t(4);
    std::atomic<bool> dur{false};
    std::vector<std::thread> v;
    for (int i = 0; i < 4; ++i) {
        v.emplace_back([&, i] {
            for (int k = 0; k < 20000; ++k) {
                t.paket_say(1);
                if (k % 10 == 0) {
                    t.olay_ekle(i);
                }
            }
        });
    }
    std::thread okuyucu([&] {
        while (!dur.load()) {
            (void)t.paket_sayisi();
            (void)t.olaylar().size();
            (void)t.ornek_oku();
        }
    });
    for (auto& x : v) {
        x.join();
    }
    dur = true;
    okuyucu.join();
    TEST_ESIT(80000, t.paket_sayisi());
    TEST_ESIT(8000, t.olaylar().size());
}

} // namespace

int main()
{
    std::thread(bekci).detach();
    calistir("tek_is_parcacigi", tek_is_parcacigi, 10);
    calistir("sayac_stres", sayac_stres, 20);
    calistir("oturum_siniri", oturum_siniri, 20);
    calistir("ornek_tutarli", ornek_tutarli, 20);
    calistir("olay_stres", olay_stres, 20);
    calistir("karisik_yuk", karisik_yuk, 20);
    return TEST_SONUC();
}
