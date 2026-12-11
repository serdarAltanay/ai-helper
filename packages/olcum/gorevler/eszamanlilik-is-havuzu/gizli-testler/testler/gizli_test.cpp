#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <future>
#include <memory>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include "is_havuzu.hpp"
#include "test.h"

namespace {

constexpr int PLANLANAN = 9;

std::atomic<const char*> g_ad{""};
std::atomic<long long> g_bitis{0};
void (*g_fn)() = nullptr;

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

void korumali()
{
    try {
        g_fn();
    } catch (const std::exception& e) {
        std::printf("  hata: beklenmeyen istisna: %s\n", e.what());
        TEST_KONTROL(false);
    } catch (...) {
        std::printf("  hata: beklenmeyen istisna\n");
        TEST_KONTROL(false);
    }
}

void calistir(const char* ad, void (*fn)(), int saniye)
{
    g_ad = ad;
    g_fn = fn;
    g_bitis = simdi_ms() + saniye * 1000LL;
    test__calistir(ad, korumali);
    g_bitis = 0;
}

template <class T>
bool havuz_kapali_firlatir(std::future<T>& f)
{
    try {
        f.get();
    } catch (const HavuzKapali&) {
        return true;
    } catch (...) {
        return false;
    }
    return false;
}

void sonuclar()
{
    IsHavuzu h(4, 8);
    std::vector<std::future<long long>> f;
    for (long long i = 0; i < 100; ++i) {
        f.push_back(h.gonder([i] { return i * i; }));
    }
    long long toplam = 0;
    for (auto& x : f) {
        toplam += x.get();
    }
    TEST_ESIT(328350, toplam);
    auto s = h.gonder([] { return std::string("tamam"); });
    const std::string metin = s.get();
    TEST_METIN("tamam", metin.c_str());
    std::atomic<int> v{0};
    auto bos = h.gonder([&] { v = 5; });
    bos.get();
    TEST_ESIT(5, v.load());
}

void istisna_iletimi()
{
    IsHavuzu h(2, 4);
    auto f = h.gonder([]() -> int { throw std::runtime_error("sensor yok"); });
    bool yakalandi = false;
    try {
        (void)f.get();
    } catch (const std::runtime_error& e) {
        yakalandi = std::string(e.what()) == "sensor yok";
    }
    TEST_KONTROL(yakalandi);
    auto g = h.gonder([] { return 7; });
    TEST_ESIT(7, g.get()); // havuz istisnadan sonra da çalışır
}

void sinirli_kuyruk()
{
    IsHavuzu h(1, 2);
    std::promise<void> kapi;
    std::shared_future<void> kapi_f = kapi.get_future().share();
    std::atomic<bool> basladi{false};
    auto ilk = h.gonder([&] {
        basladi = true;
        kapi_f.wait();
        return 1;
    });
    while (!basladi.load()) {
        std::this_thread::yield();
    }
    auto a = h.gonder([] { return 2; });
    auto b = h.gonder([] { return 3; });
    TEST_ESIT(2, h.bekleyen());
    TEST_KONTROL(!h.dene_gonder([] { return 4; }).has_value());
    std::atomic<bool> gonderildi{false};
    std::future<int> c;
    std::thread uretici([&] {
        c = h.gonder([] { return 5; });
        gonderildi = true;
    });
    std::this_thread::sleep_for(std::chrono::milliseconds(150));
    TEST_KONTROL(!gonderildi.load()); // kuyruk dolu: gonder beklemeli
    kapi.set_value();
    uretici.join();
    TEST_KONTROL(gonderildi.load());
    TEST_ESIT(1, ilk.get());
    TEST_ESIT(2, a.get());
    TEST_ESIT(3, b.get());
    TEST_ESIT(5, c.get());
    auto d = h.dene_gonder([] { return 6; });
    TEST_KONTROL(d.has_value());
    if (d) {
        TEST_ESIT(6, d->get());
    }
}

void kapat_bekler()
{
    std::atomic<int> sayac{0};
    IsHavuzu h(3, 64);
    for (int i = 0; i < 50; ++i) {
        h.gonder([&] {
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
            sayac.fetch_add(1);
        });
    }
    h.kapat();
    TEST_ESIT(50, sayac.load());
    TEST_ESIT(0, h.bekleyen());
    bool firlatti = false;
    try {
        h.gonder([] { return 0; });
    } catch (const HavuzKapali&) {
        firlatti = true;
    }
    TEST_KONTROL(firlatti);
    TEST_KONTROL(!h.dene_gonder([] { return 0; }).has_value());
    h.kapat(); // ikinci kez çağrılabilir
}

void iptal()
{
    std::atomic<int> calisan{0};
    IsHavuzu h(1, 8);
    std::promise<void> kapi;
    std::shared_future<void> kapi_f = kapi.get_future().share();
    std::atomic<bool> basladi{false};
    auto ilk = h.gonder([&] {
        basladi = true;
        kapi_f.wait();
        calisan.fetch_add(1);
        return 1;
    });
    while (!basladi.load()) {
        std::this_thread::yield();
    }
    std::vector<std::future<int>> bekleyenler;
    for (int i = 0; i < 5; ++i) {
        bekleyenler.push_back(h.gonder([&] {
            calisan.fetch_add(1);
            return 2;
        }));
    }
    std::thread iptalci([&] { h.iptal_et(); });
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    kapi.set_value();
    iptalci.join();
    TEST_ESIT(1, ilk.get()); // çalışan iş tamamlanır
    int kapali = 0;
    for (auto& f : bekleyenler) {
        kapali += havuz_kapali_firlatir(f) ? 1 : 0;
    }
    TEST_ESIT(5, kapali);
    TEST_ESIT(1, calisan.load());
    TEST_ESIT(0, h.bekleyen());
}

void yikici_isleri_bitirir()
{
    std::atomic<int> sayac{0};
    {
        IsHavuzu h(2, 100);
        for (int i = 0; i < 40; ++i) {
            h.gonder([&] {
                std::this_thread::sleep_for(std::chrono::milliseconds(1));
                sayac.fetch_add(1);
            });
        }
    }
    TEST_ESIT(40, sayac.load());
}

void bekleyen_uretici_kapanista_uyanir()
{
    IsHavuzu h(1, 1);
    std::promise<void> kapi;
    std::shared_future<void> kapi_f = kapi.get_future().share();
    std::atomic<bool> basladi{false};
    auto ilk = h.gonder([&] {
        basladi = true;
        kapi_f.wait();
    });
    while (!basladi.load()) {
        std::this_thread::yield();
    }
    auto ikinci = h.gonder([] {});
    std::atomic<int> sonuc{0}; // 1: HavuzKapali, 2: kabul edildi
    std::thread uretici([&] {
        try {
            h.gonder([] {});
            sonuc = 2;
        } catch (const HavuzKapali&) {
            sonuc = 1;
        }
    });
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
    std::thread kapatici([&] { h.kapat(); });
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
    kapi.set_value();
    uretici.join();
    kapatici.join();
    TEST_ESIT(1, sonuc.load());
    ilk.get();
    ikinci.get();
}

void stres()
{
    std::atomic<long long> toplam{0};
    IsHavuzu h(8, 16);
    std::vector<std::thread> ureticiler;
    for (int u = 0; u < 4; ++u) {
        ureticiler.emplace_back([&, u] {
            for (int i = 0; i < 5000; ++i) {
                const long long d = static_cast<long long>(u) * 5000 + i;
                h.gonder([&toplam, d] { toplam.fetch_add(d); });
            }
        });
    }
    for (auto& t : ureticiler) {
        t.join();
    }
    h.kapat();
    TEST_ESIT(19999LL * 20000LL / 2LL, toplam.load());
}

void tasinabilir_sonuc()
{
    IsHavuzu h(2, 4);
    auto f = h.gonder([] { return std::make_unique<int>(42); });
    const std::unique_ptr<int> p = f.get();
    TEST_KONTROL(p != nullptr);
    if (p) {
        TEST_ESIT(42, *p);
    }
}

} // namespace

int main()
{
    std::thread(bekci).detach();
    calistir("sonuclar", sonuclar, 10);
    calistir("istisna_iletimi", istisna_iletimi, 10);
    calistir("tasinabilir_sonuc", tasinabilir_sonuc, 10);
    calistir("kapat_bekler", kapat_bekler, 15);
    calistir("yikici_isleri_bitirir", yikici_isleri_bitirir, 15);
    calistir("sinirli_kuyruk", sinirli_kuyruk, 15);
    calistir("iptal", iptal, 15);
    calistir("bekleyen_uretici_kapanista_uyanir", bekleyen_uretici_kapanista_uyanir, 15);
    calistir("stres", stres, 30);
    return TEST_SONUC();
}
